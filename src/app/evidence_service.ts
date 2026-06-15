import { resolve } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import { requestFingerprint } from "../domain/fingerprint.js";
import { makeId } from "../domain/ids.js";
import { assertCanAttachToItem } from "../domain/lifecycle.js";
import { makeReadableKey } from "../domain/key.js";
import type { WorkbenchMeta } from "../domain/response.js";
import {
  evidenceKindSchema,
  evidenceInputSchema,
  evidenceStatusSchema,
  type EvidenceInput,
  type EvidenceProjection,
} from "../domain/schemas/evidence.js";
import type { ItemProjection } from "../domain/schemas/item.js";
import { readJsonFile } from "../io/json_file.js";
import {
  resolveAnchorForCommand,
  type RootInputs,
} from "../storage/discovery.js";
import {
  evidencePath,
  readEvidence,
  readEvidenceForItem,
  resolveEvidence,
} from "../storage/evidence_store.js";
import type { LoopEvent } from "../storage/event_log.js";
import { resolveItem } from "../storage/item_store.js";
import { runMutation } from "../storage/mutation_runner.js";
import { loadWorkbench, toWorkbenchMeta } from "../storage/workbench.js";

export type EvidenceSummary = {
  key: string;
  id: string;
  item_id: string;
  item_key: string;
  kind: EvidenceProjection["kind"];
  summary: string;
  status: EvidenceProjection["status"];
  ref: EvidenceProjection["ref"];
  created_at: string;
  updated_at: string;
  suggested_commands: string[];
};

export type EvidenceDetail = EvidenceSummary & {
  producer: EvidenceProjection["producer"];
  checksum: EvidenceProjection["checksum"];
  metadata: Record<string, unknown>;
  extensions: Record<string, unknown>;
};

export type EvidenceAddData = {
  evidence: EvidenceDetail;
  item: EvidenceItemSummary;
  suggested_commands: string[];
};

export type EvidenceListData = {
  item: EvidenceItemSummary;
  evidence: EvidenceSummary[];
  suggested_commands: string[];
};

export type EvidenceShowData = {
  evidence: EvidenceDetail;
  item: EvidenceItemSummary;
  suggested_commands: string[];
};

export type EvidenceItemSummary = {
  key: string;
  id: string;
  name: string;
  summary: string;
  stage: ItemProjection["stage"];
  status: ItemProjection["status"];
};

export type EvidenceCommandResult<T> = {
  data: T;
  workbench: WorkbenchMeta;
  eventId?: string;
  idempotencyKey?: string;
  idempotentReplay?: boolean;
};

export async function addEvidence(input: {
  roots: RootInputs;
  selector: string;
  file: string;
  idempotencyKey?: string;
}): Promise<EvidenceCommandResult<EvidenceAddData>> {
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const filePath = resolve(input.roots.cwd, input.file);
  const evidenceInput = await readEvidenceInput(filePath);
  const fingerprint = requestFingerprint({
    command: "evidence.add",
    selector: input.selector,
    evidence: evidenceInput,
  });

  const mutation = await runMutation(
    context,
    "evidence.add",
    async () => {
      const item = await resolveItem(context.stateRoot, input.selector);
      assertCanAttachToItem(item, "evidence");
      const existing = await readEvidence(context.stateRoot);
      const key = chooseEvidenceKey(evidenceInput, existing);

      if (existing.some((evidence) => evidence.key === key)) {
        throw new OpenLoopError({
          code: "status_conflict",
          message: "Evidence key already exists.",
          details: { key },
          suggestedCommands: [
            `openloop evidence show ${key} --json`,
            `openloop item show ${input.selector} --json`,
          ],
          validValues: {
            key_format: "lowercase letters, numbers, and hyphens",
          },
        });
      }

      const now = new Date().toISOString();
      const eventId = makeId("evt");
      const evidence: EvidenceProjection = {
        schema_version: 1,
        id: makeId("ev"),
        key,
        item_id: item.id,
        item_key: item.key,
        kind: evidenceInput.kind,
        summary: evidenceInput.summary,
        ref: evidenceInput.ref ?? null,
        status: evidenceInput.status ?? "unknown",
        producer: evidenceInput.producer ?? null,
        checksum: evidenceInput.checksum ?? null,
        metadata: evidenceInput.metadata ?? {},
        extensions: evidenceInput.extensions ?? {},
        created_at: evidenceInput.created_at ?? now,
        updated_at: now,
        last_event_id: eventId,
        revision: 1,
      };
      const event: LoopEvent = {
        id: eventId,
        kind: "evidence.add",
        created_at: now,
        object_type: "evidence",
        object_id: evidence.id,
        object_key: evidence.key,
        summary: `Added evidence ${evidence.key} to item ${item.key}.`,
        before: null,
        after: evidence,
        idempotency_key: input.idempotencyKey ?? null,
        request_fingerprint: fingerprint,
      };

      return {
        data: {
          evidence: toEvidenceDetail(evidence),
          item: toEvidenceItemSummary(item),
          suggested_commands: [
            `openloop evidence show ${evidence.key} --json`,
            `openloop item show ${item.key} --json`,
          ],
        },
        event,
        projections: [
          {
            path: evidencePath(context.stateRoot, evidence.id),
            value: evidence,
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

export async function listEvidence(input: {
  roots: RootInputs;
  selector: string;
}): Promise<EvidenceCommandResult<EvidenceListData>> {
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const item = await resolveItem(context.stateRoot, input.selector);
  const evidence = await readEvidenceForItem(context.stateRoot, item.id);

  return {
    data: {
      item: toEvidenceItemSummary(item),
      evidence: evidence.map(toEvidenceSummary),
      suggested_commands: [
        `openloop item show ${item.key} --json`,
        `openloop evidence add ${item.key} --file evidence.json`,
      ],
    },
    workbench: toWorkbenchMeta(context),
  };
}

export async function showEvidence(input: {
  roots: RootInputs;
  selector: string;
}): Promise<EvidenceCommandResult<EvidenceShowData>> {
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const evidence = await resolveEvidence(context.stateRoot, input.selector);
  const item = await resolveItem(context.stateRoot, evidence.item_id);

  return {
    data: {
      evidence: toEvidenceDetail(evidence),
      item: toEvidenceItemSummary(item),
      suggested_commands: [
        `openloop item show ${item.key} --json`,
        `openloop stage prepare ${item.key} --stage ${item.stage} --out context-pack.md`,
      ],
    },
    workbench: toWorkbenchMeta(context),
  };
}

export function toEvidenceSummary(
  evidence: EvidenceProjection,
): EvidenceSummary {
  return {
    key: evidence.key,
    id: evidence.id,
    item_id: evidence.item_id,
    item_key: evidence.item_key,
    kind: evidence.kind,
    summary: evidence.summary,
    status: evidence.status,
    ref: evidence.ref,
    created_at: evidence.created_at,
    updated_at: evidence.updated_at,
    suggested_commands: [
      `openloop evidence show ${evidence.key} --json`,
      `openloop item show ${evidence.item_key} --json`,
    ],
  };
}

export function toEvidenceDetail(evidence: EvidenceProjection): EvidenceDetail {
  return {
    ...toEvidenceSummary(evidence),
    producer: evidence.producer,
    checksum: evidence.checksum,
    metadata: evidence.metadata,
    extensions: evidence.extensions,
  };
}

async function readEvidenceInput(path: string): Promise<EvidenceInput> {
  const parsed = evidenceInputSchema.safeParse(await readJsonFile(path));
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "schema_invalid",
      message: "Evidence input file is invalid.",
      details: {
        path,
        issues: parsed.error.issues,
        accepted_contract: {
          kind: "note",
          summary: "<evidence summary>",
          status: "informational",
          ref: {
            type: "inline",
          },
        },
      },
      suggestedCommands: [
        "openloop evidence add <item-id-or-key> --file evidence.json --json",
        "openloop item show <item-id-or-key> --json",
      ],
      validValues: {
        evidence_kinds: evidenceKindSchema.options,
        evidence_statuses: evidenceStatusSchema.options,
        ref_types: ["inline", "path", "url", "external"],
      },
    });
  }

  return parsed.data;
}

function chooseEvidenceKey(
  evidenceInput: EvidenceInput,
  existing: EvidenceProjection[],
): string {
  if (evidenceInput.key) {
    return evidenceInput.key;
  }

  const base = makeReadableKey("evidence", evidenceInput.summary);
  if (!existing.some((evidence) => evidence.key === base)) {
    return base;
  }

  return `${base}-${makeId("ev").slice(-6).toLowerCase()}`;
}

function toEvidenceItemSummary(item: ItemProjection): EvidenceItemSummary {
  return {
    key: item.key,
    id: item.id,
    name: item.name,
    summary: item.summary,
    stage: item.stage,
    status: item.status,
  };
}
