import { OpenLoopError } from "../domain/errors.js";
import { requestFingerprint } from "../domain/fingerprint.js";
import { makeId } from "../domain/ids.js";
import { makeReadableKey } from "../domain/key.js";
import { assertReason } from "../domain/lifecycle.js";
import type { WorkbenchMeta } from "../domain/response.js";
import {
  itemRelationKindSchema,
  itemRelationStatusSchema,
  type ItemRelationKind,
  type ItemRelationProjection,
  type ItemRelationStatus,
} from "../domain/schemas/item_relation.js";
import { stableKeySchema } from "../domain/schemas/support_record.js";
import type { EvidenceProjection } from "../domain/schemas/evidence.js";
import type { ItemProjection } from "../domain/schemas/item.js";
import type { RootInputs } from "../storage/discovery.js";
import { resolveAnchorForCommand } from "../storage/discovery.js";
import { resolveEvidence } from "../storage/evidence_store.js";
import type { LoopEvent } from "../storage/event_log.js";
import {
  itemRelationPath,
  readItemRelations,
  readItemRelationsForItem,
  resolveItemRelation,
  type ItemRelationDirection,
} from "../storage/item_relation_store.js";
import { readItems, resolveItem } from "../storage/item_store.js";
import { runMutation } from "../storage/mutation_runner.js";
import { loadWorkbench, toWorkbenchMeta } from "../storage/workbench.js";

export type RelationItemSummary = {
  key: string;
  id: string;
  name: string;
  summary: string;
  stage: ItemProjection["stage"];
  status: ItemProjection["status"];
};

export type ItemRelationSummary = {
  key: string;
  id: string;
  kind: ItemRelationKind;
  status: ItemRelationStatus;
  source_item: RelationItemSummary;
  target_item: RelationItemSummary;
  reason: string;
  status_reason?: string;
  evidence_ids: string[];
  created_at: string;
  updated_at: string;
  suggested_commands: string[];
};

export type ItemRelationListData = {
  item: RelationItemSummary;
  direction: ItemRelationDirection;
  status: ItemRelationStatus | "all";
  relations: ItemRelationSummary[];
  suggested_commands: string[];
};

export type ItemRelationMutationData = {
  relation: ItemRelationSummary;
  previous?: {
    status: ItemRelationStatus;
  };
  reason: string;
  evidence?: {
    key: string;
    id: string;
    item_key: string;
    summary: string;
  };
  suggested_commands: string[];
};

export type ItemRelationCommandResult<T> = {
  data: T;
  workbench: WorkbenchMeta;
  eventId?: string;
  idempotencyKey?: string;
  idempotentReplay?: boolean;
};

export async function addItemRelation(input: {
  roots: RootInputs;
  sourceSelector: string;
  targetSelector?: string;
  kind?: string;
  key?: string;
  reason?: string;
  idempotencyKey?: string;
}): Promise<ItemRelationCommandResult<ItemRelationMutationData>> {
  const kind = parseRelationKind(input.kind);
  const reason = assertReason(input.reason, "item relation add");
  const key = input.key ? parseRelationKey(input.key) : undefined;
  const targetSelector = parseTargetSelector(input.targetSelector);
  const fingerprint = requestFingerprint({
    command: "item.relation.add",
    source_selector: input.sourceSelector,
    target_selector: targetSelector,
    kind,
    key: key ?? null,
    reason,
  });
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);

  const mutation = await runMutation(
    context,
    "item.relation.add",
    async () => {
      const source = await resolveItem(context.stateRoot, input.sourceSelector);
      const target = await resolveItem(context.stateRoot, targetSelector);
      assertCanCreateRelation(source, target);

      const existingRelations = await readItemRelations(context.stateRoot);
      const relationKey = chooseRelationKey({
        ...(key ? { key } : {}),
        kind,
        source,
        target,
        existing: existingRelations,
      });

      if (existingRelations.some((relation) => relation.key === relationKey)) {
        throw new OpenLoopError({
          code: "status_conflict",
          message: "Item relation key already exists.",
          details: { key: relationKey },
          suggestedCommands: [
            `openloop item relation list ${source.key} --direction all --json`,
            "openloop item relation add <source-item> --kind <kind> --target <target-item> --reason <reason> --json",
          ],
          validValues: {
            key_format: "lowercase letters, numbers, and hyphens",
          },
        });
      }

      const duplicateActive = existingRelations.find(
        (relation) =>
          relation.status === "active" &&
          relation.kind === kind &&
          relation.source_item_id === source.id &&
          relation.target_item_id === target.id,
      );
      if (duplicateActive) {
        throw new OpenLoopError({
          code: "status_conflict",
          message: "An active item relation of this kind already exists.",
          details: {
            relation_key: duplicateActive.key,
            kind,
            source_item_key: source.key,
            target_item_key: target.key,
          },
          candidates: [toRelationCandidate(duplicateActive)],
          suggestedCommands: [
            `openloop item relation list ${source.key} --direction outgoing --status active --json`,
            `openloop item relation satisfy ${duplicateActive.key} --reason <reason> --json`,
          ],
        });
      }

      const now = new Date().toISOString();
      const eventId = makeId("evt");
      const relation: ItemRelationProjection = {
        schema_version: 1,
        id: makeId("rel"),
        key: relationKey,
        kind,
        source_item_id: source.id,
        source_item_key: source.key,
        target_item_id: target.id,
        target_item_key: target.key,
        status: "active",
        reason,
        evidence_ids: [],
        created_at: now,
        updated_at: now,
        last_event_id: eventId,
        revision: 1,
      };
      const event: LoopEvent = {
        id: eventId,
        kind: "item.relation.add",
        created_at: now,
        object_type: "item_relation",
        object_id: relation.id,
        object_key: relation.key,
        summary: `Added ${kind} relation ${relation.key} from ${source.key} to ${target.key}.`,
        before: null,
        after: relation,
        idempotency_key: input.idempotencyKey ?? null,
        request_fingerprint: fingerprint,
      };

      return {
        data: {
          relation: toItemRelationSummary(relation, [source, target]),
          reason,
          suggested_commands: relationMutationSuggestedCommands(relation),
        },
        event,
        projections: [
          {
            path: itemRelationPath(context.stateRoot, relation.id),
            value: relation,
          },
        ],
      };
    },
    {
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      requestFingerprint: fingerprint,
    },
  );

  return {
    data: mutation.data,
    workbench: toWorkbenchMeta(context),
    ...(mutation.eventId ? { eventId: mutation.eventId } : {}),
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    idempotentReplay: mutation.idempotentReplay,
  };
}

export async function listItemRelations(input: {
  roots: RootInputs;
  selector: string;
  direction?: string;
  status?: string;
}): Promise<ItemRelationCommandResult<ItemRelationListData>> {
  const direction = parseRelationDirection(input.direction);
  const status = parseRelationStatusFilter(input.status);
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const item = await resolveItem(context.stateRoot, input.selector);
  const items = await readItemsForRelationSummaries(context.stateRoot);
  const relations = await readItemRelationsForItem(context.stateRoot, item.id, {
    direction,
    status,
  });

  return {
    data: {
      item: toRelationItemSummary(item),
      direction,
      status,
      relations: relations.map((relation) =>
        toItemRelationSummary(relation, items),
      ),
      suggested_commands: [
        `openloop item show ${item.key} --json`,
        `openloop item relation add ${item.key} --kind depends_on --target <target-item> --reason <reason> --json`,
      ],
    },
    workbench: toWorkbenchMeta(context),
  };
}

export async function satisfyItemRelation(input: {
  roots: RootInputs;
  selector: string;
  reason?: string;
  evidence?: string;
  idempotencyKey?: string;
}): Promise<ItemRelationCommandResult<ItemRelationMutationData>> {
  return mutateRelationStatus({
    ...input,
    command: "item.relation.satisfy",
    status: "satisfied",
  });
}

export async function waiveItemRelation(input: {
  roots: RootInputs;
  selector: string;
  reason?: string;
  evidence?: string;
  idempotencyKey?: string;
}): Promise<ItemRelationCommandResult<ItemRelationMutationData>> {
  return mutateRelationStatus({
    ...input,
    command: "item.relation.waive",
    status: "waived",
  });
}

export async function removeItemRelation(input: {
  roots: RootInputs;
  selector: string;
  reason?: string;
  idempotencyKey?: string;
}): Promise<ItemRelationCommandResult<ItemRelationMutationData>> {
  return mutateRelationStatus({
    roots: input.roots,
    selector: input.selector,
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    ...(input.reason ? { reason: input.reason } : {}),
    command: "item.relation.remove",
    status: "removed",
  });
}

export function toItemRelationSummary(
  relation: ItemRelationProjection,
  items: ItemProjection[],
): ItemRelationSummary {
  const source = items.find((item) => item.id === relation.source_item_id);
  const target = items.find((item) => item.id === relation.target_item_id);

  return {
    key: relation.key,
    id: relation.id,
    kind: relation.kind,
    status: relation.status,
    source_item: source
      ? toRelationItemSummary(source)
      : missingItemSummary(relation.source_item_id, relation.source_item_key),
    target_item: target
      ? toRelationItemSummary(target)
      : missingItemSummary(relation.target_item_id, relation.target_item_key),
    reason: relation.reason,
    ...(relation.status_reason
      ? { status_reason: relation.status_reason }
      : {}),
    evidence_ids: relation.evidence_ids,
    created_at: relation.created_at,
    updated_at: relation.updated_at,
    suggested_commands: relationMutationSuggestedCommands(relation),
  };
}

export function toRelationItemSummary(
  item: ItemProjection,
): RelationItemSummary {
  return {
    key: item.key,
    id: item.id,
    name: item.name,
    summary: item.summary,
    stage: item.stage,
    status: item.status,
  };
}

async function mutateRelationStatus(input: {
  roots: RootInputs;
  selector: string;
  reason?: string;
  evidence?: string;
  idempotencyKey?: string;
  command:
    | "item.relation.satisfy"
    | "item.relation.waive"
    | "item.relation.remove";
  status: Exclude<ItemRelationStatus, "active">;
}): Promise<ItemRelationCommandResult<ItemRelationMutationData>> {
  const reason = assertReason(input.reason, input.command);
  const fingerprint = requestFingerprint({
    command: input.command,
    selector: input.selector,
    reason,
    evidence: input.evidence ?? null,
  });
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);

  const mutation = await runMutation(
    context,
    input.command,
    async () => {
      const relation = await resolveItemRelation(
        context.stateRoot,
        input.selector,
      );
      if (relation.status === "removed") {
        throw new OpenLoopError({
          code: "status_conflict",
          message: "Removed item relations cannot be mutated.",
          details: {
            relation_key: relation.key,
            status: relation.status,
          },
          suggestedCommands: [
            `openloop item relation list ${relation.source_item_key} --direction all --json`,
            "openloop agenda list --json",
          ],
          validValues: {
            statuses: itemRelationStatusSchema.options,
          },
        });
      }
      if (relation.status !== "active" && input.status !== "removed") {
        throw new OpenLoopError({
          code: "status_conflict",
          message: "Only active item relations can be satisfied or waived.",
          details: {
            relation_key: relation.key,
            status: relation.status,
            attempted_status: input.status,
          },
          suggestedCommands: [
            `openloop item relation list ${relation.source_item_key} --direction all --json`,
          ],
          validValues: {
            statuses: ["active"],
          },
        });
      }

      const evidence = input.evidence
        ? await resolveEvidence(context.stateRoot, input.evidence)
        : undefined;
      if (evidence) {
        assertEvidenceBelongsToRelation(evidence, relation);
      }

      const now = new Date().toISOString();
      const eventId = makeId("evt");
      const updated: ItemRelationProjection = {
        ...relation,
        status: input.status,
        status_reason: reason,
        evidence_ids: Array.from(
          new Set([
            ...relation.evidence_ids,
            ...(evidence ? [evidence.id] : []),
          ]),
        ),
        updated_at: now,
        last_event_id: eventId,
        revision: relation.revision + 1,
      };
      const event: LoopEvent = {
        id: eventId,
        kind: input.command,
        created_at: now,
        object_type: "item_relation",
        object_id: relation.id,
        object_key: relation.key,
        summary: `Marked item relation ${relation.key} as ${input.status}.`,
        before: relation,
        after: updated,
        idempotency_key: input.idempotencyKey ?? null,
        request_fingerprint: fingerprint,
      };
      const items = await readItemsForRelationSummaries(context.stateRoot);

      return {
        data: {
          relation: toItemRelationSummary(updated, items),
          previous: {
            status: relation.status,
          },
          reason,
          ...(evidence
            ? { evidence: toRelationEvidenceSummary(evidence) }
            : {}),
          suggested_commands: relationMutationSuggestedCommands(updated),
        },
        event,
        projections: [
          {
            path: itemRelationPath(context.stateRoot, updated.id),
            value: updated,
          },
        ],
      };
    },
    {
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      requestFingerprint: fingerprint,
    },
  );

  return {
    data: mutation.data,
    workbench: toWorkbenchMeta(context),
    ...(mutation.eventId ? { eventId: mutation.eventId } : {}),
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    idempotentReplay: mutation.idempotentReplay,
  };
}

async function readItemsForRelationSummaries(
  stateRoot: string,
): Promise<ItemProjection[]> {
  return readItems(stateRoot);
}

function parseRelationKind(kind?: string): ItemRelationKind {
  const parsed = itemRelationKindSchema.safeParse(kind);
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "invalid_input",
      message:
        "Unknown item relation kind. Use depends_on, part_of, relates_to, or supersedes.",
      details: { kind },
      suggestedCommands: [
        "openloop item relation add <source-item> --kind depends_on --target <target-item> --reason <reason> --json",
      ],
      validValues: { relation_kinds: itemRelationKindSchema.options },
    });
  }

  return parsed.data;
}

function parseRelationDirection(direction?: string): ItemRelationDirection {
  const normalized = direction ?? "all";
  if (
    normalized === "incoming" ||
    normalized === "outgoing" ||
    normalized === "all"
  ) {
    return normalized;
  }

  throw new OpenLoopError({
    code: "invalid_input",
    message: "Unknown item relation direction.",
    details: { direction },
    suggestedCommands: ["openloop item relation list <item-id-or-key> --json"],
    validValues: { directions: ["incoming", "outgoing", "all"] },
  });
}

function parseRelationStatusFilter(
  status?: string,
): ItemRelationStatus | "all" {
  const normalized = status ?? "all";
  if (normalized === "all") {
    return "all";
  }

  const parsed = itemRelationStatusSchema.safeParse(normalized);
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "invalid_input",
      message:
        "Unknown item relation status. Use active, satisfied, waived, removed, or all.",
      details: { status },
      suggestedCommands: [
        "openloop item relation list <item-id-or-key> --json",
      ],
      validValues: {
        relation_statuses: [...itemRelationStatusSchema.options, "all"],
      },
    });
  }

  return parsed.data;
}

function parseRelationKey(key: string): string {
  const parsed = stableKeySchema.safeParse(key);
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "Item relation key is invalid.",
      details: { key, issues: parsed.error.issues },
      validValues: {
        key_format: "lowercase letters, numbers, and hyphens",
      },
    });
  }

  return parsed.data;
}

function parseTargetSelector(selector?: string): string {
  const normalized = selector?.trim();
  if (!normalized) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "item relation add requires --target.",
      details: { required_option: "--target" },
      suggestedCommands: [
        "openloop item relation add <source-item> --kind depends_on --target <target-item> --reason <reason> --json",
      ],
    });
  }

  return normalized;
}

function assertCanCreateRelation(
  source: ItemProjection,
  target: ItemProjection,
): void {
  if (source.id === target.id) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "An item relation cannot point from an item to itself.",
      details: { item_key: source.key },
      suggestedCommands: [`openloop item show ${source.key} --json`],
    });
  }

  const closed = [source, target].filter((item) => item.status === "closed");
  if (closed.length > 0) {
    throw new OpenLoopError({
      code: "status_conflict",
      message: "Closed items cannot receive new item relations.",
      details: {
        closed_items: closed.map((item) => ({
          key: item.key,
          id: item.id,
          status: item.status,
        })),
      },
      suggestedCommands: [
        ...closed.map(
          (item) => `openloop item reopen ${item.key} --reason <reason> --json`,
        ),
        "openloop item relation add <source-item> --kind <kind> --target <target-item> --reason <reason> --json",
      ],
      validValues: { statuses: ["open", "blocked"] },
    });
  }
}

function chooseRelationKey(input: {
  key?: string;
  kind: ItemRelationKind;
  source: ItemProjection;
  target: ItemProjection;
  existing: ItemRelationProjection[];
}): string {
  if (input.key) {
    return input.key;
  }

  const base = makeReadableKey(
    "rel",
    `${input.source.key} ${input.kind} ${input.target.key}`,
  );
  if (!input.existing.some((relation) => relation.key === base)) {
    return base;
  }

  return `${base}-${makeId("rel").slice(-6).toLowerCase()}`;
}

function assertEvidenceBelongsToRelation(
  evidence: EvidenceProjection,
  relation: ItemRelationProjection,
): void {
  if (
    evidence.item_id === relation.source_item_id ||
    evidence.item_id === relation.target_item_id
  ) {
    return;
  }

  throw new OpenLoopError({
    code: "status_conflict",
    message: "Relation evidence must belong to the source item or target item.",
    details: {
      evidence_key: evidence.key,
      evidence_item_key: evidence.item_key,
      source_item_key: relation.source_item_key,
      target_item_key: relation.target_item_key,
    },
    suggestedCommands: [
      `openloop evidence list ${relation.source_item_key} --json`,
      `openloop evidence list ${relation.target_item_key} --json`,
    ],
  });
}

function toRelationEvidenceSummary(evidence: EvidenceProjection) {
  return {
    key: evidence.key,
    id: evidence.id,
    item_key: evidence.item_key,
    summary: evidence.summary,
  };
}

function relationMutationSuggestedCommands(
  relation: ItemRelationProjection,
): string[] {
  const commands = [
    `openloop item relation list ${relation.source_item_key} --direction outgoing --json`,
    `openloop item show ${relation.source_item_key} --json`,
    `openloop item show ${relation.target_item_key} --json`,
  ];

  if (relation.status === "active") {
    commands.push(
      `openloop item relation satisfy ${relation.key} --reason <reason> --json`,
      `openloop item relation waive ${relation.key} --reason <reason> --json`,
    );
  }

  return commands;
}

function missingItemSummary(id: string, key: string): RelationItemSummary {
  return {
    key,
    id,
    name: "<missing item>",
    summary: "Referenced item projection is missing.",
    stage: "triaging",
    status: "closed",
  };
}

function toRelationCandidate(relation: ItemRelationProjection) {
  return {
    key: relation.key,
    id: relation.id,
    kind: relation.kind,
    status: relation.status,
    source_item_key: relation.source_item_key,
    target_item_key: relation.target_item_key,
  };
}
