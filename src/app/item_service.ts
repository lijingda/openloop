import { resolve } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import { requestFingerprint } from "../domain/fingerprint.js";
import { makeId } from "../domain/ids.js";
import { makeReadableKey } from "../domain/key.js";
import {
  assertCanBlock,
  assertCanClose,
  assertCanReopen,
  assertCanTransitionStage,
  assertReason,
  parseCloseDisposition,
  parseItemStage,
} from "../domain/lifecycle.js";
import {
  commandToNextAction,
  withNextActions,
  type NextAction,
} from "../domain/next_action.js";
import type { WorkbenchMeta } from "../domain/response.js";
import {
  allowedTransitionsFrom,
  normalizeWorkflowProfile,
  stageClassForStage,
  workflowGuidanceSummary,
  type StageTransitionDefinition,
  type WorkflowGuidanceSummary,
} from "../domain/stage.js";
import {
  itemStageSchema,
  itemInputSchema,
  type CloseDisposition,
  type ItemInput,
  type ItemProjection,
  type ItemStage,
  type ItemStatus,
} from "../domain/schemas/item.js";
import type {
  StageClass,
  WorkflowProfile,
} from "../domain/schemas/workflow.js";
import {
  DEFAULT_WORKFLOW_PROFILE,
  workflowProfileSchema,
} from "../domain/schemas/workflow.js";
import type { SignalProjection } from "../domain/schemas/signal.js";
import { readJsonFile } from "../io/json_file.js";
import {
  resolveAnchorForCommand,
  type RootInputs,
} from "../storage/discovery.js";
import type { LoopEvent } from "../storage/event_log.js";
import { itemPath, readItems, resolveItem } from "../storage/item_store.js";
import { runMutation } from "../storage/mutation_runner.js";
import {
  readSignals,
  resolveSignal,
  signalPath,
} from "../storage/signal_store.js";
import {
  latestStageResultForItem,
  readLatestStageResult,
  readStageResults,
} from "../storage/stage_result_store.js";
import {
  readActiveDependsOnRelationsForItem,
  readItemRelationsForItem,
} from "../storage/item_relation_store.js";
import { loadWorkbench, toWorkbenchMeta } from "../storage/workbench.js";
import { readArtifactsForItem } from "../storage/artifact_store.js";
import { readEvidenceForItem } from "../storage/evidence_store.js";
import { toArtifactSummary, type ArtifactSummary } from "./artifact_service.js";
import { toEvidenceSummary, type EvidenceSummary } from "./evidence_service.js";
import {
  toItemRelationSummary,
  type ItemRelationSummary,
} from "./item_relation_service.js";
import {
  toStageResultSummary,
  type StageResultSummary,
} from "./stage_result_service.js";

export type ItemSummary = {
  key: string;
  id: string;
  name: string;
  summary: string;
  tags: string[];
  stage: ItemStage;
  stage_class: StageClass;
  workflow_profile: WorkflowProfile;
  workflow_guidance: WorkflowGuidanceSummary;
  status: ItemStatus;
  linked_signal_count: number;
  blocker_count: number;
  latest_stage_result: StageResultSummary | null;
  updated_at: string;
  suggested_commands: string[];
  next_actions: NextAction[];
};

export type ItemCreateData = {
  item: ItemSummary;
  linked_signals: Array<{
    key: string;
    id: string;
    summary: string;
    disposition: string;
  }>;
  suggested_commands: string[];
  next_actions: NextAction[];
};

export type ItemListData = {
  items: ItemSummary[];
};

export type ItemSearchData = {
  query: string;
  items: ItemSummary[];
  suggested_commands: string[];
  next_actions: NextAction[];
};

export type CurrentStageWork = {
  stage: ItemStage;
  stage_class: StageClass;
  has_current_stage_result: boolean;
  latest_current_stage_result_id: string | null;
  expected_result_contract: "stage-result";
  suggested_commands: string[];
  next_actions: NextAction[];
};

export type ItemShowData = {
  item: {
    key: string;
    id: string;
    name: string;
    summary: string;
    tags: string[];
    stage: ItemStage;
    stage_class: StageClass;
    workflow_profile: WorkflowProfile;
    workflow_guidance: WorkflowGuidanceSummary;
    status: ItemStatus;
    created_at: string;
    updated_at: string;
    close?: {
      disposition: CloseDisposition;
      reason: string;
      closed_at: string;
    };
  };
  linked_signals: Array<{
    key: string;
    id: string;
    summary: string;
    disposition: string;
  }>;
  blockers: unknown[];
  relations: {
    incoming: ItemRelationSummary[];
    outgoing: ItemRelationSummary[];
  };
  evidence: EvidenceSummary[];
  artifacts: ArtifactSummary[];
  latest_stage_result: StageResultSummary | null;
  current_stage_work: CurrentStageWork;
  recent_events: unknown[];
  allowed_next_transitions: TransitionReadiness[];
  suggested_commands: string[];
  next_actions: NextAction[];
};

export type ItemMutationData = {
  item: ItemSummary;
  previous: {
    stage: ItemStage;
    status: ItemStatus;
  };
  reason: string;
  disposition?: CloseDisposition;
  allowed_next_transitions: TransitionReadiness[];
  suggested_commands: string[];
  next_actions: NextAction[];
};

export type TransitionReadiness = {
  to: ItemStage;
  stage_class: StageClass;
  ready: boolean;
  reason_code: "ready" | "missing_structural_evidence" | "status_not_open";
  required_evidence: string[];
  summary: string;
  suggested_command: string;
  next_action: NextAction;
};

export type ItemCommandResult<T> = {
  data: T;
  workbench: WorkbenchMeta;
  eventId?: string;
  idempotencyKey?: string;
  idempotentReplay?: boolean;
};

export async function createItem(input: {
  roots: RootInputs;
  file: string;
  fromSignal?: string;
  idempotencyKey?: string;
}): Promise<ItemCommandResult<ItemCreateData>> {
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const filePath = resolve(input.roots.cwd, input.file);
  const itemInput = await readItemInput(filePath);
  const fingerprint = requestFingerprint({
    command: "item.create",
    item: itemInput,
    from_signal: input.fromSignal ?? null,
  });

  const mutation = await runMutation(
    context,
    "item.create",
    async () => {
      const existingItems = await readItems(context.stateRoot);
      const key = chooseItemKey(itemInput, existingItems);
      const workflowProfile =
        itemInput.workflow_profile ??
        context.config.workflow_profile ??
        DEFAULT_WORKFLOW_PROFILE;

      if (existingItems.some((item) => item.key === key)) {
        throw new OpenLoopError({
          code: "status_conflict",
          message: "Item key already exists.",
          details: { key },
          suggestedCommands: [
            `openloop item show ${key} --json`,
            "openloop item search <query> --json",
          ],
          validValues: {
            key_format: "lowercase letters, numbers, and hyphens",
          },
        });
      }

      const linkedSignal = input.fromSignal
        ? await resolveSignal(context.stateRoot, input.fromSignal)
        : undefined;
      const now = new Date().toISOString();
      const eventId = makeId("evt");
      const item: ItemProjection = {
        schema_version: 1,
        id: makeId("item"),
        key,
        name: itemInput.name,
        summary: itemInput.summary,
        tags: itemInput.tags ?? [],
        workflow_profile: workflowProfile,
        stage: "triaging",
        status: "open",
        linked_signal_ids: linkedSignal ? [linkedSignal.id] : [],
        created_at: now,
        updated_at: now,
        last_event_id: eventId,
        revision: 1,
        ...(itemInput.metadata ? { metadata: itemInput.metadata } : {}),
      };
      const updatedSignal = linkedSignal
        ? linkSignalToItem(linkedSignal, item.id, eventId, now)
        : undefined;
      const event: LoopEvent = {
        id: eventId,
        kind: "item.create",
        created_at: now,
        object_type: "item",
        object_id: item.id,
        object_key: item.key,
        summary: linkedSignal
          ? `Created item ${item.key} from signal ${linkedSignal.key}.`
          : `Created item ${item.key}.`,
        before: linkedSignal ? { linked_signal: linkedSignal } : null,
        after: {
          item,
          ...(updatedSignal ? { linked_signal: updatedSignal } : {}),
        },
        idempotency_key: input.idempotencyKey ?? null,
        request_fingerprint: fingerprint,
      };
      const linkedSignals = updatedSignal ? [updatedSignal] : [];

      return {
        data: {
          item: toItemSummary(item),
          linked_signals: linkedSignals.map(toLinkedSignalSummary),
          ...withNextActions([
            `openloop item show ${item.key} --json`,
            `openloop stage prepare ${item.key} --stage triaging --out context-pack.md`,
          ]),
        },
        event,
        projections: [
          {
            path: itemPath(context.stateRoot, item.id),
            value: item,
          },
          ...(updatedSignal
            ? [
                {
                  path: signalPath(context.stateRoot, updatedSignal.id),
                  value: updatedSignal,
                },
              ]
            : []),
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

export async function listItems(input: {
  roots: RootInputs;
  open?: boolean;
}): Promise<ItemCommandResult<ItemListData>> {
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const items = await readItems(context.stateRoot);
  const stageResults = await readStageResults(context.stateRoot);
  const filtered = input.open
    ? items.filter((item) => item.status === "open")
    : items;

  return {
    data: {
      items: filtered
        .sort(
          (a, b) =>
            b.updated_at.localeCompare(a.updated_at) ||
            a.id.localeCompare(b.id),
        )
        .map((item) => {
          const latestStageResult = latestStageResultForItem(
            stageResults,
            item.id,
          );
          return toItemSummary(
            item,
            latestStageResult ? toStageResultSummary(latestStageResult) : null,
          );
        }),
    },
    workbench: toWorkbenchMeta(context),
  };
}

export async function searchItems(input: {
  roots: RootInputs;
  query: string;
}): Promise<ItemCommandResult<ItemSearchData>> {
  const query = normalizeSearchQuery(input.query, "item search");
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const items = await readItems(context.stateRoot);
  const stageResults = await readStageResults(context.stateRoot);
  const matches = items.filter((item) => itemMatchesQuery(item, query));

  return {
    data: {
      query,
      items: matches
        .sort(
          (a, b) =>
            b.updated_at.localeCompare(a.updated_at) ||
            a.id.localeCompare(b.id),
        )
        .map((item) => {
          const latestStageResult = latestStageResultForItem(
            stageResults,
            item.id,
          );
          return toItemSummary(
            item,
            latestStageResult ? toStageResultSummary(latestStageResult) : null,
          );
        }),
      ...withNextActions([
        "openloop agenda list --json",
        "openloop item show <id-or-key> --json",
      ]),
    },
    workbench: toWorkbenchMeta(context),
  };
}

export async function showItem(input: {
  roots: RootInputs;
  selector: string;
}): Promise<ItemCommandResult<ItemShowData>> {
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const item = await resolveItem(context.stateRoot, input.selector);
  const linkedSignals = (await readSignals(context.stateRoot)).filter(
    (signal) => item.linked_signal_ids.includes(signal.id),
  );
  const latestStageResult = await readLatestStageResult(
    context.stateRoot,
    item.id,
  );
  const evidence = await readEvidenceForItem(context.stateRoot, item.id);
  const artifacts = await readArtifactsForItem(context.stateRoot, item.id);
  const allItems = await readItems(context.stateRoot);
  const incomingRelations = await readItemRelationsForItem(
    context.stateRoot,
    item.id,
    { direction: "incoming" },
  );
  const outgoingRelations = await readItemRelationsForItem(
    context.stateRoot,
    item.id,
    { direction: "outgoing" },
  );

  return {
    data: {
      item: {
        key: item.key,
        id: item.id,
        name: item.name,
        summary: item.summary,
        tags: item.tags,
        stage: item.stage,
        stage_class: stageClassForStage(item.stage),
        workflow_profile: normalizeWorkflowProfile(item.workflow_profile),
        workflow_guidance: workflowGuidanceSummary(item.workflow_profile),
        status: item.status,
        created_at: item.created_at,
        updated_at: item.updated_at,
        ...(item.close
          ? {
              close: {
                disposition: item.close.disposition,
                reason: item.close.reason,
                closed_at: item.close.closed_at,
              },
            }
          : {}),
      },
      linked_signals: linkedSignals.map(toLinkedSignalSummary),
      blockers: item.blockers ?? [],
      relations: {
        incoming: incomingRelations.map((relation) =>
          toItemRelationSummary(relation, allItems),
        ),
        outgoing: outgoingRelations.map((relation) =>
          toItemRelationSummary(relation, allItems),
        ),
      },
      evidence: evidence.map(toEvidenceSummary),
      artifacts: artifacts.map(toArtifactSummary),
      latest_stage_result: latestStageResult
        ? toStageResultSummary(latestStageResult)
        : null,
      current_stage_work: currentStageWorkForItem(item, latestStageResult),
      recent_events: [],
      allowed_next_transitions: await transitionReadinessForItem(
        context.stateRoot,
        item,
      ),
      ...withNextActions([
        `openloop stage prepare ${item.key} --stage ${item.stage} --out context-pack.md`,
        `openloop item relation list ${item.key} --direction all --json`,
        `openloop stage result show ${item.key} --latest --json`,
        `openloop contract show stage-result --stage ${item.stage} --json`,
        `openloop check input stage-result ${item.key} --file stage-result.json --json`,
      ]),
    },
    workbench: toWorkbenchMeta(context),
  };
}

export async function transitionItem(input: {
  roots: RootInputs;
  selector: string;
  to?: string;
  reason?: string;
  idempotencyKey?: string;
}): Promise<ItemCommandResult<ItemMutationData>> {
  const targetStage = parseItemStage(input.to);
  const reason = assertReason(input.reason, "item transition");

  return mutateItem({
    roots: input.roots,
    selector: input.selector,
    command: "item.transition",
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    fingerprintInput: {
      selector: input.selector,
      to: targetStage,
      reason,
    },
    precondition: async (context, item) => {
      assertCanTransitionStage(item, targetStage);
      await assertTransitionStructuralRequirements(
        context.stateRoot,
        item,
        targetStage,
      );
    },
    build: (item, eventId, now) => {
      const updated: ItemProjection = {
        ...item,
        stage: targetStage,
        updated_at: now,
        last_event_id: eventId,
        revision: item.revision + 1,
      };

      return {
        updated,
        reason,
        summary: `Transitioned item ${item.key} from ${item.stage} to ${targetStage}.`,
      };
    },
  });
}

export async function blockItem(input: {
  roots: RootInputs;
  selector: string;
  reason?: string;
  idempotencyKey?: string;
}): Promise<ItemCommandResult<ItemMutationData>> {
  const reason = assertReason(input.reason, "item block");

  return mutateItem({
    roots: input.roots,
    selector: input.selector,
    command: "item.block",
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    fingerprintInput: {
      selector: input.selector,
      reason,
    },
    build: (item, eventId, now) => {
      assertCanBlock(item);

      const updated: ItemProjection = {
        ...item,
        status: "blocked",
        blockers: [
          ...(item.blockers ?? []),
          {
            reason,
            created_at: now,
            event_id: eventId,
          },
        ],
        updated_at: now,
        last_event_id: eventId,
        revision: item.revision + 1,
      };

      return {
        updated,
        reason,
        summary: `Blocked item ${item.key}.`,
      };
    },
  });
}

export async function reopenItem(input: {
  roots: RootInputs;
  selector: string;
  reason?: string;
  idempotencyKey?: string;
}): Promise<ItemCommandResult<ItemMutationData>> {
  const reason = assertReason(input.reason, "item reopen");

  return mutateItem({
    roots: input.roots,
    selector: input.selector,
    command: "item.reopen",
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    fingerprintInput: {
      selector: input.selector,
      reason,
    },
    build: (item, eventId, now) => {
      assertCanReopen(item);

      const itemWithoutClose = { ...item };
      delete itemWithoutClose.close;
      const updated: ItemProjection = {
        ...itemWithoutClose,
        status: "open",
        blockers: [],
        updated_at: now,
        last_event_id: eventId,
        revision: item.revision + 1,
      };

      return {
        updated,
        reason,
        summary: `Reopened item ${item.key}.`,
      };
    },
  });
}

export async function closeItem(input: {
  roots: RootInputs;
  selector: string;
  disposition?: string;
  reason?: string;
  idempotencyKey?: string;
}): Promise<ItemCommandResult<ItemMutationData>> {
  const reason = assertReason(input.reason, "item close");
  const disposition = parseCloseDisposition(input.disposition);

  return mutateItem({
    roots: input.roots,
    selector: input.selector,
    command: "item.close",
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    fingerprintInput: {
      selector: input.selector,
      disposition,
      reason,
    },
    precondition: async (context, item) => {
      if (disposition === "resolved") {
        await assertNoActiveDependsOnRelations(context.stateRoot, item);
      }
    },
    build: (item, eventId, now) => {
      assertCanClose(item);

      const updated: ItemProjection = {
        ...item,
        status: "closed",
        blockers: [],
        close: {
          disposition,
          reason,
          closed_at: now,
          event_id: eventId,
        },
        updated_at: now,
        last_event_id: eventId,
        revision: item.revision + 1,
      };

      return {
        updated,
        reason,
        disposition,
        summary: `Closed item ${item.key} as ${disposition}.`,
      };
    },
  });
}

async function assertNoActiveDependsOnRelations(
  stateRoot: string,
  item: ItemProjection,
): Promise<void> {
  const activeDependencies = await readActiveDependsOnRelationsForItem(
    stateRoot,
    item.id,
  );

  if (activeDependencies.length === 0) {
    return;
  }

  throw new OpenLoopError({
    code: "status_conflict",
    message:
      "Resolved close requires active depends_on relations to be satisfied or waived first.",
    details: {
      item_key: item.key,
      active_dependency_count: activeDependencies.length,
      dependencies: activeDependencies.map((relation) => ({
        key: relation.key,
        id: relation.id,
        target_item_key: relation.target_item_key,
        reason: relation.reason,
      })),
    },
    candidates: activeDependencies.map((relation) => ({
      key: relation.key,
      id: relation.id,
      kind: relation.kind,
      status: relation.status,
      source_item_key: relation.source_item_key,
      target_item_key: relation.target_item_key,
    })),
    suggestedCommands: [
      `openloop item relation list ${item.key} --direction outgoing --status active --json`,
      "openloop item relation satisfy <relation-id-or-key> --reason <reason> --json",
      "openloop item relation waive <relation-id-or-key> --reason <reason> --json",
    ],
    validValues: {
      relation_statuses: ["satisfied", "waived"],
    },
  });
}

async function readItemInput(path: string): Promise<ItemInput> {
  const parsed = itemInputSchema.safeParse(await readJsonFile(path));
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "schema_invalid",
      message: "Item input file is invalid.",
      details: {
        path,
        issues: parsed.error.issues,
        accepted_contract: {
          name: "<item name>",
          summary: "<one or two sentence recovery summary>",
          tags: [],
          workflow_profile: DEFAULT_WORKFLOW_PROFILE,
        },
      },
      suggestedCommands: [
        "openloop item create --file item.json --json",
        "openloop status --json",
      ],
      validValues: {
        stages: itemStageSchema.options,
        workflow_profiles: workflowProfileSchema.options,
        key_format: "lowercase letters, numbers, and hyphens",
      },
    });
  }

  return parsed.data;
}

function chooseItemKey(
  itemInput: ItemInput,
  existing: ItemProjection[],
): string {
  if (itemInput.key) {
    return itemInput.key;
  }

  const base = makeReadableKey("loop", itemInput.name);
  if (!existing.some((item) => item.key === base)) {
    return base;
  }

  return `${base}-${makeId("item").slice(-6).toLowerCase()}`;
}

function normalizeSearchQuery(query: string, command: string): string {
  const normalized = query.trim();
  if (!normalized) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: `${command} requires a non-empty query.`,
      details: { required_argument: "query" },
      suggestedCommands: [
        "openloop agenda list --json",
        "openloop item list --open --json",
      ],
    });
  }

  return normalized;
}

function itemMatchesQuery(item: ItemProjection, query: string): boolean {
  const normalized = query.toLowerCase();
  const fields = [item.key, item.name, item.summary, ...item.tags];

  return fields.some((field) => field.toLowerCase().includes(normalized));
}

function linkSignalToItem(
  signal: SignalProjection,
  itemId: string,
  eventId: string,
  updatedAt: string,
): SignalProjection {
  return {
    ...signal,
    disposition: "linked",
    linked_item_ids: Array.from(new Set([...signal.linked_item_ids, itemId])),
    updated_at: updatedAt,
    last_event_id: eventId,
    revision: signal.revision + 1,
  };
}

function toItemSummary(
  item: ItemProjection,
  latestStageResult: StageResultSummary | null = null,
): ItemSummary {
  const workflowProfile = normalizeWorkflowProfile(item.workflow_profile);
  const suggestedCommands = [
    `openloop item show ${item.key} --json`,
    `openloop stage prepare ${item.key} --stage ${item.stage} --out context-pack.md`,
  ];

  return {
    key: item.key,
    id: item.id,
    name: item.name,
    summary: item.summary,
    tags: item.tags,
    stage: item.stage,
    stage_class: stageClassForStage(item.stage),
    workflow_profile: workflowProfile,
    workflow_guidance: workflowGuidanceSummary(workflowProfile),
    status: item.status,
    linked_signal_count: item.linked_signal_ids.length,
    blocker_count: item.blockers?.length ?? 0,
    latest_stage_result: latestStageResult,
    updated_at: item.updated_at,
    ...withNextActions(suggestedCommands),
  };
}

export function currentStageWorkForItem(
  item: ItemProjection,
  latestStageResult: { id: string; stage: ItemStage } | null,
): CurrentStageWork {
  const currentStageResult =
    latestStageResult?.stage === item.stage ? latestStageResult : null;
  const suggestedCommands = [
    `openloop stage prepare ${item.key} --stage ${item.stage} --out context-pack.md`,
    `openloop contract show stage-result --stage ${item.stage} --json`,
    `openloop check input stage-result ${item.key} --file stage-result.json --json`,
    `openloop stage result submit ${item.key} --file stage-result.json --json`,
    `openloop stage result submit ${item.key} --data-json '{"stage":"${item.stage}","outcome":"completed","summary":"..."}' --json`,
  ];

  return {
    stage: item.stage,
    stage_class: stageClassForStage(item.stage),
    has_current_stage_result: Boolean(currentStageResult),
    latest_current_stage_result_id: currentStageResult?.id ?? null,
    expected_result_contract: "stage-result",
    ...withNextActions(suggestedCommands),
  };
}

function toLinkedSignalSummary(signal: SignalProjection) {
  return {
    key: signal.key,
    id: signal.id,
    summary: signal.summary,
    disposition: signal.disposition,
  };
}

async function assertTransitionStructuralRequirements(
  stateRoot: string,
  item: ItemProjection,
  targetStage: ItemStage,
): Promise<void> {
  const readiness = await transitionRequirementStatus(
    stateRoot,
    item,
    targetStage,
  );

  if (readiness.ready) {
    return;
  }

  throwTransitionRequirementError(
    item,
    targetStage,
    readiness.required_evidence,
  );
}

export async function transitionReadinessForItem(
  stateRoot: string,
  item: ItemProjection,
): Promise<TransitionReadiness[]> {
  const workflowProfile = normalizeWorkflowProfile(item.workflow_profile);
  const transitions = allowedTransitionsFrom(item.stage, workflowProfile);
  const readiness: TransitionReadiness[] = [];

  for (const transitionDefinition of transitions) {
    readiness.push(
      await toTransitionReadiness(stateRoot, item, transitionDefinition),
    );
  }

  return readiness;
}

async function toTransitionReadiness(
  stateRoot: string,
  item: ItemProjection,
  transitionDefinition: StageTransitionDefinition,
): Promise<TransitionReadiness> {
  if (item.status !== "open") {
    return {
      to: transitionDefinition.to,
      stage_class: stageClassForStage(transitionDefinition.to),
      ready: false,
      reason_code: "status_not_open",
      required_evidence: transitionDefinition.required_evidence,
      summary: transitionDefinition.summary,
      suggested_command: `openloop item transition ${item.key} --to ${transitionDefinition.to} --reason <reason>`,
      next_action: commandToNextAction(
        `openloop item transition ${item.key} --to ${transitionDefinition.to} --reason <reason>`,
      ),
    };
  }

  const requirementStatus = await transitionRequirementStatus(
    stateRoot,
    item,
    transitionDefinition.to,
  );

  return {
    to: transitionDefinition.to,
    stage_class: stageClassForStage(transitionDefinition.to),
    ready: requirementStatus.ready,
    reason_code: requirementStatus.ready
      ? "ready"
      : "missing_structural_evidence",
    required_evidence: requirementStatus.required_evidence,
    summary: transitionDefinition.summary,
    suggested_command: `openloop item transition ${item.key} --to ${transitionDefinition.to} --reason <reason>`,
    next_action: commandToNextAction(
      `openloop item transition ${item.key} --to ${transitionDefinition.to} --reason <reason>`,
    ),
  };
}

async function transitionRequirementStatus(
  stateRoot: string,
  item: ItemProjection,
  targetStage: ItemStage,
): Promise<{
  ready: boolean;
  required_evidence: string[];
}> {
  const edge = `${item.stage}->${targetStage}`;

  switch (edge) {
    case "triaging->diagnosing":
      return {
        ready:
          item.linked_signal_ids.length > 0 ||
          (await readEvidenceForItem(stateRoot, item.id)).length > 0,
        required_evidence: ["linked signal", "item creation evidence"],
      };

    case "diagnosing->shaping":
      return {
        ready: await hasStageResultForStage(stateRoot, item, "diagnosing"),
        required_evidence: ["diagnosing stage result"],
      };

    case "diagnosing->fixing_or_codifying":
      return {
        ready: await hasStageResultForStage(stateRoot, item, "diagnosing"),
        required_evidence: ["diagnosing stage result"],
      };

    case "diagnosing->verifying": {
      const result = await latestStageResultForCurrentStage(stateRoot, item);
      return {
        ready:
          result?.stage === "diagnosing" &&
          result.recommendations.some(
            (recommendation) =>
              (recommendation.kind === "transition" &&
                recommendation.to === "verifying") ||
              recommendation.kind === "none",
          ),
        required_evidence: [
          "diagnosing stage result recommending verification or no implementation change",
        ],
      };
    }

    case "shaping->fixing_or_codifying":
      return {
        ready:
          (await hasStageResultForStage(stateRoot, item, "shaping")) ||
          (await readEvidenceForItem(stateRoot, item.id)).length > 0 ||
          (await readArtifactsForItem(stateRoot, item.id)).length > 0,
        required_evidence: [
          "shaping stage result",
          "shaping evidence",
          "artifact reference",
        ],
      };

    case "shaping->verifying": {
      const result = await latestStageResultForCurrentStage(stateRoot, item);
      return {
        ready:
          result?.stage === "shaping" &&
          result.recommendations.some(
            (recommendation) =>
              (recommendation.kind === "transition" &&
                recommendation.to === "verifying") ||
              recommendation.kind === "none",
          ),
        required_evidence: [
          "shaping stage result recommending verification or no implementation change",
        ],
      };
    }

    case "shaping->diagnosing":
    case "fixing_or_codifying->diagnosing":
    case "verifying->diagnosing":
      return {
        ready: true,
        required_evidence: [],
      };

    case "fixing_or_codifying->verifying":
      return {
        ready:
          (await hasStageResultForStage(
            stateRoot,
            item,
            "fixing_or_codifying",
          )) || (await readArtifactsForItem(stateRoot, item.id)).length > 0,
        required_evidence: [
          "fixing_or_codifying stage result",
          "artifact reference",
        ],
      };

    case "verifying->fixing_or_codifying":
    case "verifying->institutionalizing":
    case "verifying->monitoring":
      return {
        ready: await hasStageResultForStage(stateRoot, item, "verifying"),
        required_evidence: ["verifying stage result"],
      };

    case "institutionalizing->monitoring":
      return {
        ready:
          (await hasStageResultForStage(
            stateRoot,
            item,
            "institutionalizing",
          )) || (await readArtifactsForItem(stateRoot, item.id)).length > 0,
        required_evidence: [
          "institutionalizing stage result",
          "artifact reference",
        ],
      };

    case "institutionalizing->verifying":
      return {
        ready:
          (await hasStageResultForStage(
            stateRoot,
            item,
            "institutionalizing",
          )) ||
          (await readEvidenceForItem(stateRoot, item.id)).length > 0 ||
          (await readArtifactsForItem(stateRoot, item.id)).length > 0,
        required_evidence: [
          "institutionalizing stage result",
          "operationalizing evidence",
          "artifact reference",
        ],
      };

    case "monitoring->diagnosing":
      return {
        ready:
          (await hasMonitoringRecurrenceSignal(stateRoot, item)) ||
          (await hasMonitoringEvidence(stateRoot, item)),
        required_evidence: ["new linked signal", "recurrence evidence"],
      };

    case "monitoring->verifying":
      return {
        ready: await hasMonitoringEvidence(stateRoot, item),
        required_evidence: ["evidence reference"],
      };

    default:
      return {
        ready: true,
        required_evidence: [],
      };
  }
}

async function hasStageResultForStage(
  stateRoot: string,
  item: ItemProjection,
  stage: ItemStage,
): Promise<boolean> {
  return (
    (await latestStageResultForCurrentStage(stateRoot, item))?.stage === stage
  );
}

async function currentStageBaseline(
  stateRoot: string,
  item: ItemProjection,
): Promise<string> {
  const latestStageResult = await latestStageResultForCurrentStage(
    stateRoot,
    item,
  );
  return latestStageResult?.stage === item.stage
    ? latestStageResult.created_at
    : item.updated_at;
}

async function hasMonitoringRecurrenceSignal(
  stateRoot: string,
  item: ItemProjection,
): Promise<boolean> {
  const baseline = await currentStageBaseline(stateRoot, item);
  return (await readSignals(stateRoot)).some(
    (signal) =>
      item.linked_signal_ids.includes(signal.id) &&
      signal.disposition === "linked" &&
      signal.updated_at >= baseline,
  );
}

async function hasMonitoringEvidence(
  stateRoot: string,
  item: ItemProjection,
): Promise<boolean> {
  const baseline = await currentStageBaseline(stateRoot, item);
  return (await readEvidenceForItem(stateRoot, item.id)).some(
    (evidence) => evidence.created_at >= baseline,
  );
}

async function latestStageResultForCurrentStage(
  stateRoot: string,
  item: ItemProjection,
) {
  return latestStageResultForItem(await readStageResults(stateRoot), item.id);
}

function throwTransitionRequirementError(
  item: ItemProjection,
  targetStage: ItemStage,
  requiredEvidence: string[],
): never {
  throw new OpenLoopError({
    code: "invalid_transition",
    message: "Lifecycle transition requires structural evidence.",
    details: {
      item_key: item.key,
      from: item.stage,
      to: targetStage,
      required_evidence: requiredEvidence,
    },
    suggestedCommands: transitionRequirementSuggestedCommands(
      item,
      targetStage,
      requiredEvidence,
    ),
    validValues: {
      required_evidence: requiredEvidence,
    },
  });
}

function transitionRequirementSuggestedCommands(
  item: ItemProjection,
  targetStage: ItemStage,
  requiredEvidence: string[],
): string[] {
  const commands = [
    `openloop item show ${item.key} --json`,
    `openloop stage result show ${item.key} --latest --json`,
  ];

  if (requiredEvidence.some((entry) => entry.includes("stage result"))) {
    commands.push(
      `openloop stage result submit ${item.key} --file stage-result.json --json`,
      `openloop stage result submit ${item.key} --data-json '{"stage":"${item.stage}","outcome":"completed","summary":"..."}' --json`,
    );
  }
  if (
    requiredEvidence.some(
      (entry) => entry.includes("evidence") || entry.includes("signal"),
    )
  ) {
    commands.push(
      `openloop evidence add ${item.key} --file evidence.json --json`,
    );
  }
  if (requiredEvidence.some((entry) => entry.includes("artifact"))) {
    commands.push(
      `openloop artifact add ${item.key} --file artifact.json --json`,
    );
  }

  commands.push(
    `openloop item transition ${item.key} --to ${targetStage} --reason <reason> --json`,
  );

  return commands;
}

async function mutateItem(input: {
  roots: RootInputs;
  selector: string;
  command: "item.transition" | "item.block" | "item.reopen" | "item.close";
  idempotencyKey?: string;
  fingerprintInput: Record<string, unknown>;
  precondition?: (
    context: Awaited<ReturnType<typeof loadWorkbench>>,
    item: ItemProjection,
  ) => Promise<void>;
  build: (
    item: ItemProjection,
    eventId: string,
    now: string,
  ) => {
    updated: ItemProjection;
    reason: string;
    disposition?: CloseDisposition;
    summary: string;
  };
}): Promise<ItemCommandResult<ItemMutationData>> {
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const fingerprint = requestFingerprint({
    command: input.command,
    ...input.fingerprintInput,
  });

  const mutation = await runMutation(
    context,
    input.command,
    async () => {
      const item = await resolveItem(context.stateRoot, input.selector);
      await input.precondition?.(context, item);
      const now = new Date().toISOString();
      const eventId = makeId("evt");
      const { updated, reason, disposition, summary } = input.build(
        item,
        eventId,
        now,
      );
      const event: LoopEvent = {
        id: eventId,
        kind: input.command,
        created_at: now,
        object_type: "item",
        object_id: item.id,
        object_key: item.key,
        summary,
        before: item,
        after: updated,
        idempotency_key: input.idempotencyKey ?? null,
        request_fingerprint: fingerprint,
      };

      return {
        data: {
          item: toItemSummary(updated),
          previous: {
            stage: item.stage,
            status: item.status,
          },
          reason,
          ...(disposition ? { disposition } : {}),
          allowed_next_transitions: await transitionReadinessForItem(
            context.stateRoot,
            updated,
          ),
          ...withNextActions([
            `openloop item show ${updated.key} --json`,
            `openloop validate --check all --json`,
          ]),
        },
        event,
        projections: [
          {
            path: itemPath(context.stateRoot, updated.id),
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
