import { resolve } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import { requestFingerprint } from "../domain/fingerprint.js";
import { makeId } from "../domain/ids.js";
import { assertCanAttachToItem } from "../domain/lifecycle.js";
import { withNextActions, type NextAction } from "../domain/next_action.js";
import type { WorkbenchMeta } from "../domain/response.js";
import {
  normalizeWorkflowProfile,
  stageClassForStage,
} from "../domain/stage.js";
import {
  stageResultInputSchema,
  stageResultOutcomeSchema,
  stageResultRecommendationKindSchema,
  type StageResultInput,
  type StageResultProjection,
  type StageResultRecommendation,
} from "../domain/schemas/stage_result.js";
import { itemStageSchema } from "../domain/schemas/item.js";
import type {
  StageClass,
  WorkflowProfile,
} from "../domain/schemas/workflow.js";
import { readJsonFile } from "../io/json_file.js";
import {
  resolveAnchorForCommand,
  type RootInputs,
} from "../storage/discovery.js";
import type { LoopEvent } from "../storage/event_log.js";
import { resolveItem } from "../storage/item_store.js";
import { runMutation } from "../storage/mutation_runner.js";
import {
  readLatestStageResult,
  stageResultPath,
} from "../storage/stage_result_store.js";
import { loadWorkbench, toWorkbenchMeta } from "../storage/workbench.js";

export type StageResultSummary = {
  id: string;
  item_id: string;
  item_key: string;
  stage: StageResultProjection["stage"];
  stage_class: StageClass;
  outcome: StageResultProjection["outcome"];
  summary: string;
  recommendation_count: number;
  recommendations: StageResultRecommendation[];
  created_at: string;
};

export type StageResultSubmitData = {
  stage_result: StageResultSummary;
  item: {
    key: string;
    id: string;
    stage: string;
    stage_class: StageClass;
    workflow_profile: WorkflowProfile;
    status: string;
  };
  suggested_commands: string[];
  next_actions: NextAction[];
};

export type StageResultShowData = {
  stage_result: StageResultSummary | null;
  item: {
    key: string;
    id: string;
    stage: string;
    stage_class: StageClass;
    workflow_profile: WorkflowProfile;
    status: string;
  };
  suggested_commands: string[];
  next_actions: NextAction[];
};

export type StageResultCommandResult<T> = {
  data: T;
  workbench: WorkbenchMeta;
  eventId?: string;
  idempotencyKey?: string;
  idempotentReplay?: boolean;
};

export async function submitStageResult(input: {
  roots: RootInputs;
  selector: string;
  file?: string;
  dataJson?: string;
  idempotencyKey?: string;
}): Promise<StageResultCommandResult<StageResultSubmitData>> {
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const stageResultInput = await readStageResultInput({
    roots: input.roots,
    ...(input.file !== undefined ? { file: input.file } : {}),
    ...(input.dataJson !== undefined ? { dataJson: input.dataJson } : {}),
  });
  const fingerprint = requestFingerprint({
    command: "stage.result.submit",
    selector: input.selector,
    stage_result: stageResultInput,
  });

  const mutation = await runMutation(
    context,
    "stage.result.submit",
    async () => {
      const item = await resolveItem(context.stateRoot, input.selector);
      assertCanAttachToItem(item, "stage_result");

      if (item.stage !== stageResultInput.stage) {
        throw new OpenLoopError({
          code: "status_conflict",
          message: "Stage result stage must match the item's current stage.",
          details: {
            item_key: item.key,
            item_stage: item.stage,
            result_stage: stageResultInput.stage,
          },
          suggestedCommands: [
            `openloop item show ${item.key} --json`,
            `openloop stage prepare ${item.key} --stage ${item.stage} --out context-pack.md`,
          ],
          validValues: { stages: [item.stage] },
        });
      }

      const now = new Date().toISOString();
      const eventId = makeId("evt");
      const stageResult = toStageResultProjection({
        input: stageResultInput,
        itemId: item.id,
        itemKey: item.key,
        eventId,
        createdAt: now,
      });
      const event: LoopEvent = {
        id: eventId,
        kind: "stage.result.submit",
        created_at: now,
        object_type: "item",
        object_id: item.id,
        object_key: item.key,
        summary: `Submitted ${stageResult.stage} stage result for ${item.key}.`,
        before: null,
        after: stageResult,
        idempotency_key: input.idempotencyKey ?? null,
        request_fingerprint: fingerprint,
      };

      return {
        data: {
          stage_result: toStageResultSummary(stageResult),
          item: {
            key: item.key,
            id: item.id,
            stage: item.stage,
            stage_class: stageClassForStage(item.stage),
            workflow_profile: normalizeWorkflowProfile(item.workflow_profile),
            status: item.status,
          },
          ...withNextActions([
            `openloop stage result show ${item.key} --latest --json`,
            `openloop item show ${item.key} --json`,
            "openloop agenda list --json",
          ]),
        },
        event,
        projections: [
          {
            path: stageResultPath(context.stateRoot, stageResult.id),
            value: stageResult,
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

export async function showStageResult(input: {
  roots: RootInputs;
  selector: string;
  latest?: boolean;
}): Promise<StageResultCommandResult<StageResultShowData>> {
  if (!input.latest) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "stage result show requires --latest.",
      details: { required_option: "--latest" },
      suggestedCommands: [
        "openloop stage result show <id-or-key> --latest --json",
        "openloop item show <id-or-key> --json",
      ],
    });
  }

  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const item = await resolveItem(context.stateRoot, input.selector);
  const latest = await readLatestStageResult(context.stateRoot, item.id);

  return {
    data: {
      stage_result: latest ? toStageResultSummary(latest) : null,
      item: {
        key: item.key,
        id: item.id,
        stage: item.stage,
        stage_class: stageClassForStage(item.stage),
        workflow_profile: normalizeWorkflowProfile(item.workflow_profile),
        status: item.status,
      },
      ...withNextActions([
        `openloop item show ${item.key} --json`,
        `openloop stage prepare ${item.key} --stage ${item.stage} --out context-pack.md`,
        `openloop contract show stage-result --stage ${item.stage} --json`,
        `openloop check input stage-result ${item.key} --file stage-result.json --json`,
        `openloop stage result submit ${item.key} --file stage-result.json --json`,
        `openloop stage result submit ${item.key} --data-json '{"stage":"${item.stage}","outcome":"completed","summary":"..."}' --json`,
      ]),
    },
    workbench: toWorkbenchMeta(context),
  };
}

export function toStageResultSummary(
  stageResult: StageResultProjection,
): StageResultSummary {
  return {
    id: stageResult.id,
    item_id: stageResult.item_id,
    item_key: stageResult.item_key,
    stage: stageResult.stage,
    stage_class: stageClassForStage(stageResult.stage),
    outcome: stageResult.outcome,
    summary: stageResult.summary,
    recommendation_count: stageResult.recommendations.length,
    recommendations: stageResult.recommendations,
    created_at: stageResult.created_at,
  };
}

async function readStageResultInput(input: {
  roots: RootInputs;
  file?: string;
  dataJson?: string;
}): Promise<StageResultInput> {
  const hasFile = input.file !== undefined;
  const hasDataJson = input.dataJson !== undefined;

  if (hasFile === hasDataJson) {
    throw new OpenLoopError({
      code: "invalid_input",
      message:
        "stage result submit requires exactly one input source: --file or --data-json.",
      details: {
        provided_input_sources: [
          ...(hasFile ? ["--file"] : []),
          ...(hasDataJson ? ["--data-json"] : []),
        ],
      },
      suggestedCommands: [
        "openloop stage result submit <id-or-key> --file stage-result.json --json",
        'openloop stage result submit <id-or-key> --data-json \'{"stage":"diagnosing","outcome":"completed","summary":"..."}\' --json',
      ],
      validValues: { input_sources: ["--file", "--data-json"] },
    });
  }

  if (input.file !== undefined) {
    const path = resolve(input.roots.cwd, input.file);
    return parseStageResultInput(await readStageResultJsonFile(path), {
      source: "--file",
      path,
    });
  }

  return parseStageResultInput(parseStageResultDataJson(input.dataJson ?? ""), {
    source: "--data-json",
  });
}

async function readStageResultJsonFile(path: string): Promise<unknown> {
  try {
    return await readJsonFile(path);
  } catch (error) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "Stage result input file could not be read as JSON.",
      details: {
        source: "--file",
        path,
        error: error instanceof Error ? error.message : String(error),
      },
      suggestedCommands: [
        "openloop stage result submit <id-or-key> --file stage-result.json --json",
        "openloop contract show stage-result --stage <stage> --json",
      ],
    });
  }
}

function parseStageResultDataJson(dataJson: string): unknown {
  try {
    return JSON.parse(dataJson);
  } catch (error) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "Stage result --data-json value must be valid JSON.",
      details: {
        source: "--data-json",
        error: error instanceof Error ? error.message : String(error),
      },
      suggestedCommands: [
        'openloop stage result submit <id-or-key> --data-json \'{"stage":"diagnosing","outcome":"completed","summary":"..."}\' --json',
        "openloop contract show stage-result --stage <stage> --json",
      ],
    });
  }
}

function parseStageResultInput(
  candidate: unknown,
  source: { source: "--file" | "--data-json"; path?: string },
): StageResultInput {
  const parsed = stageResultInputSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "schema_invalid",
      message: "Stage result input is invalid.",
      details: {
        source: source.source,
        ...(source.path ? { path: source.path } : {}),
        issues: parsed.error.issues,
        accepted_contract: {
          schema_version: 1,
          stage: "<current item stage>",
          outcome: "completed",
          summary: "<what happened in this stage>",
          evidence: [],
          artifacts: [],
          recommendations: [{ kind: "none" }],
          extensions: {},
        },
      },
      suggestedCommands: [
        "openloop stage prepare <id-or-key> --stage <stage> --out context-pack.md --json",
        "openloop stage result submit <id-or-key> --file stage-result.json --json",
        'openloop stage result submit <id-or-key> --data-json \'{"stage":"diagnosing","outcome":"completed","summary":"..."}\' --json',
      ],
      validValues: {
        stages: itemStageSchema.options,
        outcomes: stageResultOutcomeSchema.options,
        recommendation_kinds: stageResultRecommendationKindSchema.options,
      },
    });
  }

  return parsed.data;
}

function toStageResultProjection(input: {
  input: StageResultInput;
  itemId: string;
  itemKey: string;
  eventId: string;
  createdAt: string;
}): StageResultProjection {
  return {
    schema_version: 1,
    id: makeId("sr"),
    item_id: input.itemId,
    item_key: input.itemKey,
    stage: input.input.stage,
    outcome: input.input.outcome,
    summary: input.input.summary,
    evidence: input.input.evidence ?? [],
    artifacts: input.input.artifacts ?? [],
    blockers: input.input.blockers ?? [],
    recommendations: input.input.recommendations ?? [],
    ...(input.input.confidence !== undefined
      ? { confidence: input.input.confidence }
      : {}),
    extensions: input.input.extensions ?? {},
    created_at: input.createdAt,
    last_event_id: input.eventId,
    revision: 1,
  };
}
