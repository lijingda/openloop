import { resolve } from "node:path";
import type { ZodIssue, ZodType } from "zod";

import { withNextActions, type NextAction } from "../domain/next_action.js";
import { artifactInputSchema } from "../domain/schemas/artifact.js";
import { evidenceInputSchema } from "../domain/schemas/evidence.js";
import {
  itemInputSchema,
  type ItemProjection,
} from "../domain/schemas/item.js";
import { signalInputSchema } from "../domain/schemas/signal.js";
import {
  stageResultInputSchema,
  type StageResultInput,
} from "../domain/schemas/stage_result.js";
import { readJsonFile } from "../io/json_file.js";
import {
  resolveAnchorForCommand,
  type RootInputs,
} from "../storage/discovery.js";
import {
  readArtifacts,
  readArtifactsForItem,
} from "../storage/artifact_store.js";
import {
  readEvidence,
  readEvidenceForItem,
} from "../storage/evidence_store.js";
import { readItems, resolveItem } from "../storage/item_store.js";
import { readSignals } from "../storage/signal_store.js";
import { loadWorkbench, toWorkbenchMeta } from "../storage/workbench.js";
import type { WorkbenchMeta } from "../domain/response.js";
import {
  contractForKind,
  parseContractKind,
  suggestedCommandsForContract,
  type ContractKind,
} from "./contract_service.js";

export type InputCheckIssue = {
  code: string;
  severity: "error" | "warning";
  path: Array<string | number>;
  message: string;
  details?: Record<string, unknown>;
  suggested_commands?: string[];
};

export type InputCheckData = {
  kind: ContractKind;
  file: string;
  item?: {
    key: string;
    id: string;
    stage: string;
    status: string;
  };
  schema_valid: boolean;
  contextual_valid: boolean;
  valid: boolean;
  would_be_accepted: boolean;
  issues: InputCheckIssue[];
  accepted_contract: ReturnType<typeof contractForKind>;
  suggested_commands: string[];
  next_actions: NextAction[];
};

export type InputCheckCommandResult<T> = {
  data: T;
  workbench: WorkbenchMeta;
};

export async function checkInput(input: {
  roots: RootInputs;
  kind: string;
  file: string;
  selector?: string;
}): Promise<InputCheckCommandResult<InputCheckData>> {
  const kind = parseContractKind(input.kind);
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const filePath = resolve(input.roots.cwd, input.file);
  const readResult = await readInputCandidate(filePath);
  const schemaResult = readResult.readable
    ? schemaForKind(kind).safeParse(readResult.value)
    : null;
  const schemaIssues = readResult.issues.concat(
    schemaResult && !schemaResult.success
      ? schemaResult.error.issues.map(toSchemaIssue)
      : [],
  );
  const item = await resolveContextItem({
    kind,
    stateRoot: context.stateRoot,
    ...(input.selector ? { selector: input.selector } : {}),
  });
  const contextualIssues =
    schemaResult?.success === true
      ? await contextualIssuesForInput({
          kind,
          stateRoot: context.stateRoot,
          input: schemaResult.data,
          item,
        })
      : [];
  const issues = [...schemaIssues, ...contextualIssues];
  const hasErrors = issues.some((issue) => issue.severity === "error");
  const suggestedCommands = suggestedCommandsForCheck(kind, item);

  return {
    data: {
      kind,
      file: input.file,
      ...(item ? { item: toItemContext(item) } : {}),
      schema_valid: schemaIssues.every((issue) => issue.severity !== "error"),
      contextual_valid: contextualIssues.every(
        (issue) => issue.severity !== "error",
      ),
      valid: !hasErrors,
      would_be_accepted: !hasErrors,
      issues,
      accepted_contract: contractForKind(kind, item?.stage ?? null),
      ...withNextActions(suggestedCommands),
    },
    workbench: toWorkbenchMeta(context),
  };
}

async function readInputCandidate(path: string): Promise<{
  readable: boolean;
  value?: unknown;
  issues: InputCheckIssue[];
}> {
  try {
    return { readable: true, value: await readJsonFile(path), issues: [] };
  } catch (error) {
    return {
      readable: false,
      issues: [
        {
          code: "file_unreadable",
          severity: "error",
          path: [],
          message: "Input file could not be read as JSON.",
          details: {
            path,
            reason: error instanceof Error ? error.message : String(error),
          },
        },
      ],
    };
  }
}

function schemaForKind(kind: ContractKind): ZodType {
  switch (kind) {
    case "signal":
      return signalInputSchema;
    case "item":
      return itemInputSchema;
    case "stage-result":
      return stageResultInputSchema;
    case "evidence":
      return evidenceInputSchema;
    case "artifact":
      return artifactInputSchema;
  }
}

async function resolveContextItem(input: {
  kind: ContractKind;
  stateRoot: string;
  selector?: string;
}): Promise<ItemProjection | null> {
  if (
    input.kind !== "stage-result" &&
    input.kind !== "evidence" &&
    input.kind !== "artifact"
  ) {
    return null;
  }

  return resolveItem(input.stateRoot, input.selector ?? "");
}

async function contextualIssuesForInput(input: {
  kind: ContractKind;
  stateRoot: string;
  input: unknown;
  item: ItemProjection | null;
}): Promise<InputCheckIssue[]> {
  switch (input.kind) {
    case "signal":
      return signalContextIssues(input.stateRoot, input.input);
    case "item":
      return itemContextIssues(input.stateRoot, input.input);
    case "stage-result":
      return stageResultContextIssues(
        input.stateRoot,
        input.input as StageResultInput,
        input.item,
      );
    case "evidence":
      return supportRecordContextIssues({
        kind: "evidence",
        stateRoot: input.stateRoot,
        input: input.input,
        item: input.item,
      });
    case "artifact":
      return supportRecordContextIssues({
        kind: "artifact",
        stateRoot: input.stateRoot,
        input: input.input,
        item: input.item,
      });
  }
}

async function signalContextIssues(
  stateRoot: string,
  input: unknown,
): Promise<InputCheckIssue[]> {
  if (!hasKey(input)) {
    return [];
  }

  const existing = await readSignals(stateRoot);
  if (!existing.some((signal) => signal.key === input.key)) {
    return [];
  }

  return [
    {
      code: "duplicate_key",
      severity: "error",
      path: ["key"],
      message: "Signal key already exists.",
      details: { key: input.key },
      suggested_commands: [`openloop signal show ${input.key} --json`],
    },
  ];
}

async function itemContextIssues(
  stateRoot: string,
  input: unknown,
): Promise<InputCheckIssue[]> {
  if (!hasKey(input)) {
    return [];
  }

  const existing = await readItems(stateRoot);
  if (!existing.some((item) => item.key === input.key)) {
    return [];
  }

  return [
    {
      code: "duplicate_key",
      severity: "error",
      path: ["key"],
      message: "Item key already exists.",
      details: { key: input.key },
      suggested_commands: [`openloop item show ${input.key} --json`],
    },
  ];
}

async function stageResultContextIssues(
  stateRoot: string,
  input: StageResultInput,
  item: ItemProjection | null,
): Promise<InputCheckIssue[]> {
  const issues = attachableItemIssues(item, "stage result");
  if (!item) {
    return issues;
  }

  if (input.stage !== item.stage) {
    issues.push({
      code: "stage_mismatch",
      severity: "error",
      path: ["stage"],
      message: "Stage result stage must match the item's current stage.",
      details: {
        item_key: item.key,
        item_stage: item.stage,
        result_stage: input.stage,
      },
      suggested_commands: [
        `openloop stage prepare ${item.key} --stage ${item.stage} --out context-pack.md --json`,
        `openloop contract show stage-result --stage ${item.stage} --json`,
      ],
    });
  }

  issues.push(
    ...(await missingReferenceIssues({
      kind: "evidence",
      stateRoot,
      item,
      references: input.evidence ?? [],
    })),
    ...(await missingReferenceIssues({
      kind: "artifact",
      stateRoot,
      item,
      references: input.artifacts ?? [],
    })),
  );

  return issues;
}

async function supportRecordContextIssues(input: {
  kind: "evidence" | "artifact";
  stateRoot: string;
  input: unknown;
  item: ItemProjection | null;
}): Promise<InputCheckIssue[]> {
  const issues = attachableItemIssues(input.item, input.kind);
  if (!input.item || !hasKey(input.input)) {
    return issues;
  }
  const checkedInput = input.input;

  const existing =
    input.kind === "evidence"
      ? await readEvidence(input.stateRoot)
      : await readArtifacts(input.stateRoot);
  if (!existing.some((record) => record.key === checkedInput.key)) {
    return issues;
  }

  return [
    ...issues,
    {
      code: "duplicate_key",
      severity: "error",
      path: ["key"],
      message: `${capitalize(input.kind)} key already exists.`,
      details: { key: checkedInput.key },
      suggested_commands: [
        `openloop ${input.kind} show ${checkedInput.key} --json`,
      ],
    },
  ];
}

function attachableItemIssues(
  item: ItemProjection | null,
  recordName: string,
): InputCheckIssue[] {
  if (!item || item.status !== "closed") {
    return [];
  }

  return [
    {
      code: "item_closed",
      severity: "error",
      path: [],
      message: `Closed items cannot accept new ${recordName} records.`,
      details: { item_key: item.key, status: item.status },
      suggested_commands: [
        `openloop item show ${item.key} --json`,
        `openloop item reopen ${item.key} --reason <reason> --json`,
      ],
    },
  ];
}

async function missingReferenceIssues(input: {
  kind: "evidence" | "artifact";
  stateRoot: string;
  item: ItemProjection;
  references: unknown[];
}): Promise<InputCheckIssue[]> {
  const referenceKeys = referenceSelectors(input.references);
  if (referenceKeys.length === 0) {
    return [];
  }

  const existing =
    input.kind === "evidence"
      ? await readEvidenceForItem(input.stateRoot, input.item.id)
      : await readArtifactsForItem(input.stateRoot, input.item.id);
  const existingSelectors = new Set(
    existing.flatMap((record) => [record.id, record.key]),
  );

  return referenceKeys
    .filter((reference) => !existingSelectors.has(reference))
    .map((reference) => ({
      code: `missing_${input.kind}_reference`,
      severity: "warning" as const,
      path: [input.kind],
      message: `${capitalize(input.kind)} reference does not match an existing record on this item.`,
      details: {
        item_key: input.item.key,
        reference,
      },
      suggested_commands: [
        `openloop ${input.kind} list ${input.item.key} --json`,
        `openloop ${input.kind} add ${input.item.key} --file ${input.kind}.json --json`,
      ],
    }));
}

function referenceSelectors(references: unknown[]): string[] {
  return references
    .map((reference) => {
      if (typeof reference === "string") {
        return reference;
      }
      if (isRecord(reference)) {
        const id = typeof reference.id === "string" ? reference.id : null;
        const key = typeof reference.key === "string" ? reference.key : null;
        return id ?? key;
      }
      return null;
    })
    .filter((reference): reference is string => Boolean(reference));
}

function toSchemaIssue(issue: ZodIssue): InputCheckIssue {
  return {
    code: "schema_invalid",
    severity: "error",
    path: issue.path,
    message: issue.message,
    details: {
      zod_code: issue.code,
    },
  };
}

function suggestedCommandsForCheck(
  kind: ContractKind,
  item: ItemProjection | null,
): string[] {
  const contractCommands = suggestedCommandsForContract(
    kind,
    item?.stage ?? null,
  );

  if (!item) {
    return [`openloop contract show ${kind} --json`, ...contractCommands];
  }

  switch (kind) {
    case "stage-result":
      return [
        `openloop item show ${item.key} --json`,
        `openloop contract show stage-result --stage ${item.stage} --json`,
        `openloop stage prepare ${item.key} --stage ${item.stage} --out context-pack.md --json`,
        `openloop stage result submit ${item.key} --file stage-result.json --json`,
        `openloop stage result submit ${item.key} --data-json '{"stage":"${item.stage}","outcome":"completed","summary":"..."}' --json`,
      ];
    case "evidence":
      return [
        `openloop item show ${item.key} --json`,
        "openloop contract show evidence --json",
        `openloop evidence add ${item.key} --file evidence.json --json`,
      ];
    case "artifact":
      return [
        `openloop item show ${item.key} --json`,
        "openloop contract show artifact --json",
        `openloop artifact add ${item.key} --file artifact.json --json`,
      ];
    case "signal":
    case "item":
      return contractCommands;
  }
}

function toItemContext(item: ItemProjection) {
  return {
    key: item.key,
    id: item.id,
    stage: item.stage,
    status: item.status,
  };
}

function hasKey(value: unknown): value is { key: string } {
  return isRecord(value) && typeof value.key === "string";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
