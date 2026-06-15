import { resolve } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import { requestFingerprint } from "../domain/fingerprint.js";
import { makeId } from "../domain/ids.js";
import { assertCanAttachToItem } from "../domain/lifecycle.js";
import { makeReadableKey } from "../domain/key.js";
import type { WorkbenchMeta } from "../domain/response.js";
import {
  artifactKindSchema,
  artifactInputSchema,
  type ArtifactInput,
  type ArtifactProjection,
} from "../domain/schemas/artifact.js";
import type { ItemProjection } from "../domain/schemas/item.js";
import { readJsonFile } from "../io/json_file.js";
import {
  resolveAnchorForCommand,
  type RootInputs,
} from "../storage/discovery.js";
import {
  artifactPath,
  readArtifacts,
  readArtifactsForItem,
  resolveArtifact,
} from "../storage/artifact_store.js";
import type { LoopEvent } from "../storage/event_log.js";
import { resolveItem } from "../storage/item_store.js";
import { runMutation } from "../storage/mutation_runner.js";
import { loadWorkbench, toWorkbenchMeta } from "../storage/workbench.js";

export type ArtifactSummary = {
  key: string;
  id: string;
  item_id: string;
  item_key: string;
  kind: ArtifactProjection["kind"];
  summary: string;
  ref: ArtifactProjection["ref"];
  media_type: string | null;
  size_bytes: number | null;
  checksum: ArtifactProjection["checksum"];
  created_at: string;
  updated_at: string;
  suggested_commands: string[];
};

export type ArtifactDetail = ArtifactSummary & {
  metadata: Record<string, unknown>;
  extensions: Record<string, unknown>;
};

export type ArtifactAddData = {
  artifact: ArtifactDetail;
  item: ArtifactItemSummary;
  suggested_commands: string[];
};

export type ArtifactListData = {
  item: ArtifactItemSummary;
  artifacts: ArtifactSummary[];
  suggested_commands: string[];
};

export type ArtifactShowData = {
  artifact: ArtifactDetail;
  item: ArtifactItemSummary;
  suggested_commands: string[];
};

export type ArtifactItemSummary = {
  key: string;
  id: string;
  name: string;
  summary: string;
  stage: ItemProjection["stage"];
  status: ItemProjection["status"];
};

export type ArtifactCommandResult<T> = {
  data: T;
  workbench: WorkbenchMeta;
  eventId?: string;
  idempotencyKey?: string;
  idempotentReplay?: boolean;
};

export async function addArtifact(input: {
  roots: RootInputs;
  selector: string;
  file: string;
  idempotencyKey?: string;
}): Promise<ArtifactCommandResult<ArtifactAddData>> {
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const filePath = resolve(input.roots.cwd, input.file);
  const artifactInput = await readArtifactInput(filePath);
  const fingerprint = requestFingerprint({
    command: "artifact.add",
    selector: input.selector,
    artifact: artifactInput,
  });

  const mutation = await runMutation(
    context,
    "artifact.add",
    async () => {
      const item = await resolveItem(context.stateRoot, input.selector);
      assertCanAttachToItem(item, "artifact");
      const existing = await readArtifacts(context.stateRoot);
      const key = chooseArtifactKey(artifactInput, existing);

      if (existing.some((artifact) => artifact.key === key)) {
        throw new OpenLoopError({
          code: "status_conflict",
          message: "Artifact key already exists.",
          details: { key },
          suggestedCommands: [
            `openloop artifact show ${key} --json`,
            `openloop item show ${input.selector} --json`,
          ],
          validValues: {
            key_format: "lowercase letters, numbers, and hyphens",
          },
        });
      }

      const now = new Date().toISOString();
      const eventId = makeId("evt");
      const artifact: ArtifactProjection = {
        schema_version: 1,
        id: makeId("art"),
        key,
        item_id: item.id,
        item_key: item.key,
        kind: artifactInput.kind,
        summary: artifactInput.summary,
        ref: artifactInput.ref,
        media_type: artifactInput.media_type ?? null,
        size_bytes: artifactInput.size_bytes ?? null,
        checksum: artifactInput.checksum ?? null,
        metadata: artifactInput.metadata ?? {},
        extensions: artifactInput.extensions ?? {},
        created_at: artifactInput.created_at ?? now,
        updated_at: now,
        last_event_id: eventId,
        revision: 1,
      };
      const event: LoopEvent = {
        id: eventId,
        kind: "artifact.add",
        created_at: now,
        object_type: "artifact",
        object_id: artifact.id,
        object_key: artifact.key,
        summary: `Added artifact ${artifact.key} to item ${item.key}.`,
        before: null,
        after: artifact,
        idempotency_key: input.idempotencyKey ?? null,
        request_fingerprint: fingerprint,
      };

      return {
        data: {
          artifact: toArtifactDetail(artifact),
          item: toArtifactItemSummary(item),
          suggested_commands: [
            `openloop artifact show ${artifact.key} --json`,
            `openloop item show ${item.key} --json`,
          ],
        },
        event,
        projections: [
          {
            path: artifactPath(context.stateRoot, artifact.id),
            value: artifact,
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

export async function listArtifacts(input: {
  roots: RootInputs;
  selector: string;
}): Promise<ArtifactCommandResult<ArtifactListData>> {
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const item = await resolveItem(context.stateRoot, input.selector);
  const artifacts = await readArtifactsForItem(context.stateRoot, item.id);

  return {
    data: {
      item: toArtifactItemSummary(item),
      artifacts: artifacts.map(toArtifactSummary),
      suggested_commands: [
        `openloop item show ${item.key} --json`,
        `openloop artifact add ${item.key} --file artifact.json`,
      ],
    },
    workbench: toWorkbenchMeta(context),
  };
}

export async function showArtifact(input: {
  roots: RootInputs;
  selector: string;
}): Promise<ArtifactCommandResult<ArtifactShowData>> {
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const artifact = await resolveArtifact(context.stateRoot, input.selector);
  const item = await resolveItem(context.stateRoot, artifact.item_id);

  return {
    data: {
      artifact: toArtifactDetail(artifact),
      item: toArtifactItemSummary(item),
      suggested_commands: [
        `openloop item show ${item.key} --json`,
        `openloop stage prepare ${item.key} --stage ${item.stage} --out context-pack.md`,
      ],
    },
    workbench: toWorkbenchMeta(context),
  };
}

export function toArtifactSummary(
  artifact: ArtifactProjection,
): ArtifactSummary {
  return {
    key: artifact.key,
    id: artifact.id,
    item_id: artifact.item_id,
    item_key: artifact.item_key,
    kind: artifact.kind,
    summary: artifact.summary,
    ref: artifact.ref,
    media_type: artifact.media_type,
    size_bytes: artifact.size_bytes,
    checksum: artifact.checksum,
    created_at: artifact.created_at,
    updated_at: artifact.updated_at,
    suggested_commands: [
      `openloop artifact show ${artifact.key} --json`,
      `openloop item show ${artifact.item_key} --json`,
    ],
  };
}

export function toArtifactDetail(artifact: ArtifactProjection): ArtifactDetail {
  return {
    ...toArtifactSummary(artifact),
    metadata: artifact.metadata,
    extensions: artifact.extensions,
  };
}

async function readArtifactInput(path: string): Promise<ArtifactInput> {
  const parsed = artifactInputSchema.safeParse(await readJsonFile(path));
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "schema_invalid",
      message: "Artifact input file is invalid.",
      details: {
        path,
        issues: parsed.error.issues,
        accepted_contract: {
          kind: "file",
          summary: "<artifact summary>",
          ref: {
            type: "path",
            path: "<relative or absolute path>",
          },
        },
      },
      suggestedCommands: [
        "openloop artifact add <item-id-or-key> --file artifact.json --json",
        "openloop item show <item-id-or-key> --json",
      ],
      validValues: {
        artifact_kinds: artifactKindSchema.options,
        ref_types: ["inline", "path", "url", "external"],
      },
    });
  }

  return parsed.data;
}

function chooseArtifactKey(
  artifactInput: ArtifactInput,
  existing: ArtifactProjection[],
): string {
  if (artifactInput.key) {
    return artifactInput.key;
  }

  const base = makeReadableKey("artifact", artifactInput.summary);
  if (!existing.some((artifact) => artifact.key === base)) {
    return base;
  }

  return `${base}-${makeId("art").slice(-6).toLowerCase()}`;
}

function toArtifactItemSummary(item: ItemProjection): ArtifactItemSummary {
  return {
    key: item.key,
    id: item.id,
    name: item.name,
    summary: item.summary,
    stage: item.stage,
    status: item.status,
  };
}
