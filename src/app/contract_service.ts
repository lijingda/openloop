import { OpenLoopError } from "../domain/errors.js";
import { withNextActions, type NextAction } from "../domain/next_action.js";
import { artifactKindSchema } from "../domain/schemas/artifact.js";
import {
  closeDispositionSchema,
  itemStageSchema,
  type ItemStage,
} from "../domain/schemas/item.js";
import {
  evidenceKindSchema,
  evidenceStatusSchema,
} from "../domain/schemas/evidence.js";
import { signalDispositionSchema } from "../domain/schemas/signal.js";
import {
  stageResultOutcomeSchema,
  stageResultRecommendationKindSchema,
} from "../domain/schemas/stage_result.js";
import { refTypeSchema } from "../domain/schemas/support_record.js";
import { workflowProfileSchema } from "../domain/schemas/workflow.js";

export const contractKinds = [
  "signal",
  "item",
  "stage-result",
  "evidence",
  "artifact",
] as const;

export type ContractKind = (typeof contractKinds)[number];

export type InputContract = {
  kind: ContractKind;
  schema_version: 1;
  stage: ItemStage | null;
  purpose: string;
  required_fields: string[];
  optional_fields: string[];
  minimal_accepted_object: Record<string, unknown>;
  valid_values: Record<string, unknown>;
  notes: string[];
};

export type ContractShowData = {
  contract: InputContract;
  suggested_commands: string[];
  next_actions: NextAction[];
};

export async function showContract(input: {
  kind: string;
  stage?: string;
}): Promise<{ data: ContractShowData }> {
  const kind = parseContractKind(input.kind);
  const stage = parseOptionalStage(input.stage);
  const contract = contractForKind(kind, stage);
  const suggestedCommands = suggestedCommandsForContract(kind, stage);

  return {
    data: {
      contract,
      ...withNextActions(suggestedCommands),
    },
  };
}

export function parseContractKind(kind: string): ContractKind {
  if ((contractKinds as readonly string[]).includes(kind)) {
    return kind as ContractKind;
  }

  throw new OpenLoopError({
    code: "invalid_input",
    message:
      "Unknown input contract. Use signal, item, stage-result, evidence, or artifact.",
    details: { kind, valid_contracts: contractKinds },
    suggestedCommands: ["openloop contract show stage-result --json"],
    validValues: { contracts: contractKinds },
  });
}

export function contractForKind(
  kind: ContractKind,
  stage: ItemStage | null = null,
): InputContract {
  switch (kind) {
    case "signal":
      return {
        kind,
        schema_version: 1,
        stage: null,
        purpose: "Input accepted by openloop signal add --file.",
        required_fields: ["summary"],
        optional_fields: ["key", "source", "dedupe_key", "metadata"],
        minimal_accepted_object: {
          summary: "<signal summary>",
        },
        valid_values: {
          dispositions: signalDispositionSchema.options,
          key_format: "lowercase letters, numbers, and hyphens",
        },
        notes: [
          "key is optional; openloop can derive a stable readable key when omitted.",
          "source is optional and should identify where the signal came from when known.",
        ],
      };

    case "item":
      return {
        kind,
        schema_version: 1,
        stage: null,
        purpose: "Input accepted by openloop item create --file.",
        required_fields: ["name", "summary"],
        optional_fields: ["key", "tags", "workflow_profile", "metadata"],
        minimal_accepted_object: {
          name: "<item name>",
          summary: "<one or two sentence recovery summary>",
          tags: [],
        },
        valid_values: {
          stages: itemStageSchema.options,
          workflow_profiles: workflowProfileSchema.options,
          key_format: "lowercase letters, numbers, and hyphens",
        },
        notes: [
          "New items always start in triaging; stage is not accepted in item input.",
          "workflow_profile is optional and defaults to the workbench profile.",
        ],
      };

    case "stage-result":
      return {
        kind,
        schema_version: 1,
        stage,
        purpose:
          "Input accepted by openloop stage result submit --file or --data-json.",
        required_fields: ["stage", "outcome", "summary"],
        optional_fields: [
          "schema_version",
          "evidence",
          "artifacts",
          "blockers",
          "recommendations",
          "confidence",
          "extensions",
        ],
        minimal_accepted_object: {
          schema_version: 1,
          stage: stage ?? "<current item stage>",
          outcome: "completed",
          summary: "<what happened in this stage>",
          evidence: [],
          artifacts: [],
          recommendations: [{ kind: "none" }],
          extensions: {},
        },
        valid_values: {
          stages: itemStageSchema.options,
          outcomes: stageResultOutcomeSchema.options,
          recommendation_kinds: stageResultRecommendationKindSchema.options,
          close_dispositions: closeDispositionSchema.options,
        },
        notes: [
          "stage must match the item's current stage at submit time.",
          "recommendations describe explicit lifecycle follow-up; use kind none when no follow-up is proposed.",
        ],
      };

    case "evidence":
      return {
        kind,
        schema_version: 1,
        stage: null,
        purpose: "Input accepted by openloop evidence add --file.",
        required_fields: ["kind", "summary"],
        optional_fields: [
          "schema_version",
          "key",
          "ref",
          "status",
          "created_at",
          "producer",
          "checksum",
          "metadata",
          "extensions",
        ],
        minimal_accepted_object: {
          schema_version: 1,
          kind: "note",
          summary: "<evidence summary>",
        },
        valid_values: {
          evidence_kinds: evidenceKindSchema.options,
          evidence_statuses: evidenceStatusSchema.options,
          ref_types: refTypeSchema.options,
          key_format: "lowercase letters, numbers, and hyphens",
        },
        notes: [
          "Evidence attaches to an existing open or blocked item.",
          "ref is optional; use it only when there is a concrete path, URL, inline note, or external object.",
        ],
      };

    case "artifact":
      return {
        kind,
        schema_version: 1,
        stage: null,
        purpose: "Input accepted by openloop artifact add --file.",
        required_fields: ["kind", "summary", "ref"],
        optional_fields: [
          "schema_version",
          "key",
          "media_type",
          "size_bytes",
          "checksum",
          "created_at",
          "metadata",
          "extensions",
        ],
        minimal_accepted_object: {
          schema_version: 1,
          kind: "file",
          summary: "<artifact summary>",
          ref: {
            type: "path",
            path: "<artifact path>",
          },
        },
        valid_values: {
          artifact_kinds: artifactKindSchema.options,
          ref_types: refTypeSchema.options,
          key_format: "lowercase letters, numbers, and hyphens",
        },
        notes: [
          "Artifacts attach to an existing open or blocked item.",
          "ref is required so the artifact can be inspected or recovered later.",
        ],
      };
  }
}

export function suggestedCommandsForContract(
  kind: ContractKind,
  stage: ItemStage | null = null,
): string[] {
  switch (kind) {
    case "signal":
      return [
        "openloop check input signal --file signal.json --json",
        "openloop signal add --file signal.json --json",
      ];
    case "item":
      return [
        "openloop check input item --file item.json --json",
        "openloop item create --file item.json --json",
      ];
    case "stage-result":
      return [
        `openloop check input stage-result <id-or-key> --file stage-result.json --json`,
        `openloop stage prepare <id-or-key> --stage ${stage ?? "<stage>"} --out context-pack.md --json`,
        "openloop stage result submit <id-or-key> --file stage-result.json --json",
        `openloop stage result submit <id-or-key> --data-json '{"stage":"${stage ?? "<stage>"}","outcome":"completed","summary":"..."}' --json`,
      ];
    case "evidence":
      return [
        "openloop check input evidence <id-or-key> --file evidence.json --json",
        "openloop evidence add <id-or-key> --file evidence.json --json",
      ];
    case "artifact":
      return [
        "openloop check input artifact <id-or-key> --file artifact.json --json",
        "openloop artifact add <id-or-key> --file artifact.json --json",
      ];
  }
}

function parseOptionalStage(stage: string | undefined): ItemStage | null {
  if (!stage) {
    return null;
  }

  const parsed = itemStageSchema.safeParse(stage);
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "Unknown lifecycle stage.",
      details: { stage, valid_stages: itemStageSchema.options },
      suggestedCommands: [
        "openloop contract show stage-result --stage <stage> --json",
      ],
      validValues: { stages: itemStageSchema.options },
    });
  }

  return parsed.data;
}
