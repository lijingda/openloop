import { constants } from "node:fs";
import { access, readdir, stat } from "node:fs/promises";
import { join } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import { artifactProjectionSchema } from "../domain/schemas/artifact.js";
import { evidenceProjectionSchema } from "../domain/schemas/evidence.js";
import { itemRelationProjectionSchema } from "../domain/schemas/item_relation.js";
import { itemProjectionSchema } from "../domain/schemas/item.js";
import { signalProjectionSchema } from "../domain/schemas/signal.js";
import { stageResultProjectionSchema } from "../domain/schemas/stage_result.js";
import {
  configSchema,
  type BackendType,
  type OpenLoopConfig,
  type OpenLoopProject,
  projectSchema,
} from "../domain/schemas/workbench.js";
import { readJsonFile } from "../io/json_file.js";
import {
  isImplementedBackend,
  unsupportedBackend,
  type BackendMetadata,
} from "../storage/backend.js";
import {
  resolveAnchorForCommand,
  type RootInputs,
} from "../storage/discovery.js";
import { readEvents } from "../storage/event_log.js";
import { withWorkbenchLock } from "../storage/lock.js";
import { workbenchPaths } from "../storage/paths.js";
import type { WorkbenchContext } from "../storage/workbench.js";
import { toWorkbenchMeta, loadWorkbench } from "../storage/workbench.js";

export const VALIDATION_CHECKS = [
  "structure",
  "backend",
  "schema",
  "references",
  "lifecycle",
  "consistency",
] as const;

export type ValidationCheck = (typeof VALIDATION_CHECKS)[number];

export type ValidationIssue = {
  severity: "error" | "warning";
  code: string;
  path?: string;
  object_id?: string;
  message: string;
  suggestion?: string;
  suggested_commands?: string[];
};

export type ValidationData = {
  check?: string;
  backend?: (BackendMetadata & { validated: boolean }) | undefined;
  valid: boolean;
  blocking_issue_count?: number;
  checks: ValidationCheck[];
  issues: ValidationIssue[];
  suggested_commands?: string[];
};

export type ValidateWorkbenchResult = {
  data: ValidationData;
  workbench?: ReturnType<typeof toWorkbenchMeta>;
};

export async function validateWorkbench(input: {
  roots: RootInputs;
  check?: string;
  skipBackendLockCheck?: boolean;
}): Promise<ValidateWorkbenchResult> {
  const checks = normalizeChecks(input.check);
  const resolution = await resolveAnchorForCommand(input.roots);
  const anchorPaths = workbenchPaths(resolution.anchor);
  const issues: ValidationIssue[] = [];

  let project: OpenLoopProject | undefined;
  let config: OpenLoopConfig | undefined;
  let context: WorkbenchContext | undefined;

  if (includesAny(checks, ["structure", "schema"])) {
    await addFileIssueIfMissing(
      anchorPaths.projectFile,
      issues,
      "missing_project_json",
    );
    await addFileIssueIfMissing(
      anchorPaths.configFile,
      issues,
      "missing_config_json",
    );
  }

  if (
    includesAny(checks, [
      "structure",
      "backend",
      "schema",
      "references",
      "lifecycle",
      "consistency",
    ])
  ) {
    project = await parseProject(anchorPaths.projectFile, issues);
    config = await parseConfig(anchorPaths.configFile, issues);
    if (project && config && isImplementedBackend(config.backend.type)) {
      context = await loadWorkbench(resolution);
    }
  }

  const paths = context?.paths ?? anchorPaths;

  if (checks.includes("structure")) {
    await addFileIssueIfMissing(
      paths.eventsFile,
      issues,
      "missing_events_jsonl",
    );
    for (const directory of paths.stateDirectories) {
      await addDirectoryIssueIfMissing(
        directory,
        issues,
        "missing_state_directory",
      );
    }
  }

  if (checks.includes("schema")) {
    await validateSignalProjections(paths.stateRoot, issues);
    await validateItemProjections(paths.stateRoot, issues);
    await validateRelationProjections(paths.stateRoot, issues);
    await validateStageResultProjections(paths.stateRoot, issues);
    await validateEvidenceProjections(paths.stateRoot, issues);
    await validateArtifactProjections(paths.stateRoot, issues);
  }

  if (checks.includes("references")) {
    await validateSignalItemReferences(paths.stateRoot, issues);
  }

  if (checks.includes("lifecycle")) {
    await validateItemLifecycle(paths.stateRoot, issues);
  }

  if (checks.includes("backend")) {
    await validateBackend({
      config,
      context,
      configPath: anchorPaths.configFile,
      skipLockCheck: Boolean(input.skipBackendLockCheck),
      issues,
    });
  }

  if (checks.includes("consistency")) {
    const pending = await listPendingTransactions(paths.transactionsDir);
    for (const transaction of pending) {
      issues.push({
        severity: "error",
        code: "pending_transaction",
        path: transaction,
        message: "A pending transaction file exists.",
        suggestion: "Inspect the transaction before continuing mutations.",
        suggested_commands: ["openloop validate --check all --json"],
      });
    }
    await validateProjectionEventReferences(paths.stateRoot, issues);
  }

  const hasBlockingIssues = issues.some((issue) => issue.severity === "error");
  const backend = context
    ? {
        ...context.backendMetadata,
        validated: !issues.some((issue) => issue.code.startsWith("backend_")),
      }
    : undefined;
  const result: ValidateWorkbenchResult = {
    data: {
      ...(input.check ? { check: input.check } : {}),
      ...(backend ? { backend } : {}),
      valid: !hasBlockingIssues,
      blocking_issue_count: issues.filter((issue) => issue.severity === "error")
        .length,
      checks,
      issues,
      suggested_commands: [
        "openloop status --json",
        "openloop validate --check all --json",
      ],
    },
  };

  if (context && !hasBlockingIssues) {
    result.workbench = toWorkbenchMeta(context);
  }

  return result;
}

export async function validateResolvedWorkbench(
  context: WorkbenchContext,
): Promise<ValidationData> {
  const paths = context.paths;
  const issues: ValidationIssue[] = [];

  await addFileIssueIfMissing(
    paths.projectFile,
    issues,
    "missing_project_json",
  );
  await addFileIssueIfMissing(paths.configFile, issues, "missing_config_json");
  await addFileIssueIfMissing(paths.eventsFile, issues, "missing_events_jsonl");

  for (const directory of paths.stateDirectories) {
    await addDirectoryIssueIfMissing(
      directory,
      issues,
      "missing_state_directory",
    );
  }

  const pending = await listPendingTransactions(paths.transactionsDir);
  for (const transaction of pending) {
    issues.push({
      severity: "error",
      code: "pending_transaction",
      path: transaction,
      message: "A pending transaction file exists.",
      suggestion: "Inspect the transaction before continuing mutations.",
      suggested_commands: ["openloop validate --check all --json"],
    });
  }

  return {
    valid: !issues.some((issue) => issue.severity === "error"),
    checks: [...VALIDATION_CHECKS],
    issues,
  };
}

async function validateBackend(input: {
  config: OpenLoopConfig | undefined;
  context: WorkbenchContext | undefined;
  configPath: string;
  skipLockCheck: boolean;
  issues: ValidationIssue[];
}): Promise<void> {
  if (!input.config) {
    input.issues.push({
      severity: "error",
      code: "backend_config_missing",
      path: input.configPath,
      message: "Backend configuration is required.",
      suggestion:
        "Run openloop init --backend workspace or openloop init --backend user in a clean project root.",
      suggested_commands: [
        "openloop init --backend workspace",
        "openloop init --backend user",
      ],
    });
    return;
  }

  if (!isImplementedBackend(input.config.backend.type)) {
    const error = unsupportedBackend(input.config.backend.type as BackendType);
    input.issues.push({
      severity: "error",
      code: "backend_type_unsupported",
      path: input.configPath,
      message: error.message,
      suggestion:
        "Use workspace or user backend for Stage 9. git and custom are later scope.",
      suggested_commands: ["openloop validate --check backend --json"],
    });
    return;
  }

  if (!input.context) {
    input.issues.push({
      severity: "error",
      code: "backend_config_missing",
      path: input.configPath,
      message:
        "Backend could not be resolved because project/config is invalid.",
      suggestion: "Inspect project.json and config.json before continuing.",
      suggested_commands: ["openloop validate --check all --json"],
    });
    return;
  }

  const paths = input.context.paths;
  try {
    if (!(await stat(paths.stateRoot)).isDirectory()) {
      input.issues.push({
        severity: "error",
        code: "backend_state_root_missing",
        path: paths.stateRoot,
        message: "Resolved backend state root is not a directory.",
      });
      return;
    }
  } catch {
    input.issues.push({
      severity: "error",
      code: "backend_state_root_missing",
      path: paths.stateRoot,
      message: "Resolved backend state root is missing.",
    });
    return;
  }

  try {
    await access(paths.stateRoot, constants.R_OK | constants.W_OK);
  } catch (error) {
    input.issues.push({
      severity: "error",
      code: "backend_state_root_unwritable",
      path: paths.stateRoot,
      message: "Resolved backend state root is not readable and writable.",
      suggestion: error instanceof Error ? error.message : String(error),
    });
  }

  for (const directory of paths.stateDirectories) {
    try {
      if (!(await stat(directory)).isDirectory()) {
        pushIssueIfPathIsNew(input.issues, {
          severity: "error",
          code: "backend_structure_missing",
          path: directory,
          message: "Required backend state directory is missing.",
        });
      }
    } catch {
      pushIssueIfPathIsNew(input.issues, {
        severity: "error",
        code: "backend_structure_missing",
        path: directory,
        message: "Required backend state directory is missing.",
      });
    }
  }

  try {
    if (!(await stat(paths.eventsFile)).isFile()) {
      pushIssueIfPathIsNew(input.issues, {
        severity: "error",
        code: "backend_event_log_invalid",
        path: paths.eventsFile,
        message: "events.jsonl is not a file.",
      });
    }
  } catch {
    pushIssueIfPathIsNew(input.issues, {
      severity: "error",
      code: "backend_event_log_invalid",
      path: paths.eventsFile,
      message: "events.jsonl is missing.",
    });
  }

  try {
    await readEvents(paths.stateRoot);
  } catch (error) {
    pushIssueIfPathIsNew(input.issues, {
      severity: "error",
      code: "backend_event_log_invalid",
      path: paths.eventsFile,
      message:
        "events.jsonl could not be parsed as a valid OpenLoop event log.",
      suggestion: error instanceof Error ? error.message : String(error),
    });
  }

  if (!input.skipLockCheck) {
    try {
      await withWorkbenchLock(paths.lockFile, "validate.backend", async () => {
        return undefined;
      });
    } catch (error) {
      input.issues.push({
        severity: "error",
        code: "backend_lock_unavailable",
        path: paths.lockFile,
        message: "Workbench lock could not be acquired for backend validation.",
        suggestion: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

function pushIssueIfPathIsNew(
  issues: ValidationIssue[],
  issue: ValidationIssue,
): void {
  if (issue.path && issues.some((candidate) => candidate.path === issue.path)) {
    return;
  }

  issues.push(issue);
}

function normalizeChecks(check?: string): ValidationCheck[] {
  const selected = check ?? "all";
  if (selected === "all") {
    return [...VALIDATION_CHECKS];
  }

  if (VALIDATION_CHECKS.includes(selected as ValidationCheck)) {
    return [selected as ValidationCheck];
  }

  throw new OpenLoopError({
    code: "invalid_input",
    message:
      "Unknown validation check. Use one of structure, backend, schema, references, lifecycle, consistency, or all.",
    details: { check: selected, valid_checks: [...VALIDATION_CHECKS, "all"] },
    suggestedCommands: [
      "openloop validate --check all --json",
      "openloop status --json",
    ],
    validValues: { validation_checks: [...VALIDATION_CHECKS, "all"] },
  });
}

function includesAny(
  checks: ValidationCheck[],
  candidates: ValidationCheck[],
): boolean {
  return candidates.some((candidate) => checks.includes(candidate));
}

async function parseProject(
  path: string,
  issues: ValidationIssue[],
): Promise<OpenLoopProject | undefined> {
  try {
    const parsed = projectSchema.safeParse(await readJsonFile(path));
    if (parsed.success) {
      return parsed.data;
    }

    issues.push({
      severity: "error",
      code: "schema_invalid",
      path,
      message: "project.json does not match the OpenLoop project schema.",
      suggestion:
        "Inspect project.json or reinitialize the workbench in a clean root.",
    });
  } catch (error) {
    issues.push({
      severity: "error",
      code: "missing_project_json",
      path,
      message: "project.json could not be read.",
      suggestion: error instanceof Error ? error.message : String(error),
    });
  }

  return undefined;
}

async function parseConfig(
  path: string,
  issues: ValidationIssue[],
): Promise<OpenLoopConfig | undefined> {
  try {
    const parsed = configSchema.safeParse(await readJsonFile(path));
    if (parsed.success) {
      return parsed.data;
    }

    issues.push({
      severity: "error",
      code: "schema_invalid",
      path,
      message: "config.json does not match the OpenLoop config schema.",
      suggestion: "Backend configuration must be explicit.",
    });
  } catch (error) {
    issues.push({
      severity: "error",
      code: "missing_config_json",
      path,
      message: "config.json could not be read.",
      suggestion: error instanceof Error ? error.message : String(error),
    });
  }

  return undefined;
}

async function addFileIssueIfMissing(
  path: string,
  issues: ValidationIssue[],
  code: string,
): Promise<void> {
  try {
    if (!(await stat(path)).isFile()) {
      issues.push({
        severity: "error",
        code,
        path,
        message: "Expected file is missing.",
        suggested_commands: ["openloop validate --check all --json"],
      });
    }
  } catch {
    issues.push({
      severity: "error",
      code,
      path,
      message: "Expected file is missing.",
      suggested_commands: ["openloop validate --check all --json"],
    });
  }
}

async function addDirectoryIssueIfMissing(
  path: string,
  issues: ValidationIssue[],
  code: string,
): Promise<void> {
  try {
    if (!(await stat(path)).isDirectory()) {
      issues.push({
        severity: "error",
        code,
        path,
        message: "Expected directory is missing.",
        suggested_commands: ["openloop validate --check all --json"],
      });
    }
  } catch {
    issues.push({
      severity: "error",
      code,
      path,
      message: "Expected directory is missing.",
      suggested_commands: ["openloop validate --check all --json"],
    });
  }
}

async function listPendingTransactions(
  transactionsDir: string,
): Promise<string[]> {
  let entries: string[];

  try {
    entries = await readdir(transactionsDir);
  } catch {
    return [];
  }

  return entries
    .filter((entry) => entry.endsWith(".pending.json"))
    .map((entry) => `${transactionsDir}/${entry}`);
}

async function validateSignalProjections(
  stateRoot: string,
  issues: ValidationIssue[],
): Promise<void> {
  const signalsDir = join(stateRoot, "signals");
  let entries: string[];

  try {
    entries = await readdir(signalsDir);
  } catch {
    return;
  }

  for (const entry of entries) {
    if (!entry.endsWith(".json")) {
      continue;
    }

    const path = join(signalsDir, entry);
    try {
      const parsed = signalProjectionSchema.safeParse(await readJsonFile(path));
      if (!parsed.success) {
        issues.push({
          severity: "error",
          code: "schema_invalid",
          path,
          message:
            "Signal projection does not match the OpenLoop signal schema.",
          suggestion:
            "Inspect the signal projection or restore from the event log.",
        });
      }
    } catch (error) {
      issues.push({
        severity: "error",
        code: "schema_invalid",
        path,
        message: "Signal projection could not be read.",
        suggestion: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

async function validateItemProjections(
  stateRoot: string,
  issues: ValidationIssue[],
): Promise<void> {
  const itemsDir = join(stateRoot, "items");
  let entries: string[];

  try {
    entries = await readdir(itemsDir);
  } catch {
    return;
  }

  for (const entry of entries) {
    if (!entry.endsWith(".json")) {
      continue;
    }

    const path = join(itemsDir, entry);
    try {
      const parsed = itemProjectionSchema.safeParse(await readJsonFile(path));
      if (!parsed.success) {
        issues.push({
          severity: "error",
          code: "schema_invalid",
          path,
          message: "Item projection does not match the OpenLoop item schema.",
          suggestion:
            "Inspect the item projection or restore from the event log.",
        });
      }
    } catch (error) {
      issues.push({
        severity: "error",
        code: "schema_invalid",
        path,
        message: "Item projection could not be read.",
        suggestion: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

async function validateStageResultProjections(
  stateRoot: string,
  issues: ValidationIssue[],
): Promise<void> {
  const stageResultsDir = join(stateRoot, "stage-results");
  let entries: string[];

  try {
    entries = await readdir(stageResultsDir);
  } catch {
    return;
  }

  for (const entry of entries) {
    if (!entry.endsWith(".json")) {
      continue;
    }

    const path = join(stageResultsDir, entry);
    try {
      const parsed = stageResultProjectionSchema.safeParse(
        await readJsonFile(path),
      );
      if (!parsed.success) {
        issues.push({
          severity: "error",
          code: "schema_invalid",
          path,
          message:
            "Stage result projection does not match the OpenLoop stage result schema.",
          suggestion:
            "Inspect the stage result projection or restore from the event log.",
        });
      }
    } catch (error) {
      issues.push({
        severity: "error",
        code: "schema_invalid",
        path,
        message: "Stage result projection could not be read.",
        suggestion: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

async function validateEvidenceProjections(
  stateRoot: string,
  issues: ValidationIssue[],
): Promise<void> {
  const evidenceDir = join(stateRoot, "evidence");
  let entries: string[];

  try {
    entries = await readdir(evidenceDir);
  } catch {
    return;
  }

  for (const entry of entries) {
    if (!entry.endsWith(".json")) {
      continue;
    }

    const path = join(evidenceDir, entry);
    try {
      const parsed = evidenceProjectionSchema.safeParse(
        await readJsonFile(path),
      );
      if (!parsed.success) {
        issues.push({
          severity: "error",
          code: "schema_invalid",
          path,
          message:
            "Evidence projection does not match the OpenLoop evidence schema.",
          suggestion:
            "Inspect the evidence projection or restore from the event log.",
        });
      }
    } catch (error) {
      issues.push({
        severity: "error",
        code: "schema_invalid",
        path,
        message: "Evidence projection could not be read.",
        suggestion: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

async function validateArtifactProjections(
  stateRoot: string,
  issues: ValidationIssue[],
): Promise<void> {
  const artifactsDir = join(stateRoot, "artifacts");
  let entries: string[];

  try {
    entries = await readdir(artifactsDir);
  } catch {
    return;
  }

  for (const entry of entries) {
    if (!entry.endsWith(".json")) {
      continue;
    }

    const path = join(artifactsDir, entry);
    try {
      const parsed = artifactProjectionSchema.safeParse(
        await readJsonFile(path),
      );
      if (!parsed.success) {
        issues.push({
          severity: "error",
          code: "schema_invalid",
          path,
          message:
            "Artifact projection does not match the OpenLoop artifact schema.",
          suggestion:
            "Inspect the artifact projection or restore from the event log.",
        });
      }
    } catch (error) {
      issues.push({
        severity: "error",
        code: "schema_invalid",
        path,
        message: "Artifact projection could not be read.",
        suggestion: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

async function validateSignalItemReferences(
  stateRoot: string,
  issues: ValidationIssue[],
): Promise<void> {
  const signals = await readValidSignalProjections(stateRoot);
  const items = await readValidItemProjections(stateRoot);
  const stageResults = await readValidStageResultProjections(stateRoot);
  const relations = await readValidRelationProjections(stateRoot);
  const evidence = await readValidEvidenceProjections(stateRoot);
  const artifacts = await readValidArtifactProjections(stateRoot);
  const signalsById = new Map(signals.map((signal) => [signal.id, signal]));
  const itemsById = new Map(items.map((item) => [item.id, item]));
  const evidenceById = new Map(
    evidence.map((evidenceRecord) => [evidenceRecord.id, evidenceRecord]),
  );

  for (const item of items) {
    for (const signalId of item.linked_signal_ids) {
      const signal = signalsById.get(signalId);
      if (!signal) {
        issues.push({
          severity: "error",
          code: "missing_signal_reference",
          path: join(stateRoot, "items", `${item.id}.json`),
          object_id: item.id,
          message: "Item projection references a missing signal.",
          suggestion:
            "Inspect linked_signal_ids and restore or repair the referenced signal.",
        });
        continue;
      }

      if (!signal.linked_item_ids.includes(item.id)) {
        issues.push({
          severity: "error",
          code: "signal_item_link_mismatch",
          path: join(stateRoot, "items", `${item.id}.json`),
          object_id: item.id,
          message:
            "Item projection references a signal that does not reference the item.",
          suggestion:
            "Inspect linked_signal_ids, linked_item_ids, and the signal/item event history.",
        });
      }
    }
  }

  for (const signal of signals) {
    for (const itemId of signal.linked_item_ids) {
      const item = itemsById.get(itemId);
      if (!item) {
        issues.push({
          severity: "error",
          code: "missing_item_reference",
          path: join(stateRoot, "signals", `${signal.id}.json`),
          object_id: signal.id,
          message: "Signal projection references a missing item.",
          suggestion:
            "Inspect linked_item_ids and restore or repair the referenced item.",
        });
        continue;
      }

      if (!item.linked_signal_ids.includes(signal.id)) {
        issues.push({
          severity: "error",
          code: "signal_item_link_mismatch",
          path: join(stateRoot, "signals", `${signal.id}.json`),
          object_id: signal.id,
          message:
            "Signal projection references an item that does not reference the signal.",
          suggestion:
            "Inspect linked_item_ids, linked_signal_ids, and the signal/item event history.",
        });
      }
    }

    for (const disposition of signal.disposition_history ?? []) {
      const reference = disposition.reference;
      if (!reference) {
        continue;
      }

      if (reference.type === "signal") {
        const referencedSignal = signalsById.get(reference.id);
        if (!referencedSignal) {
          issues.push({
            severity: "error",
            code: "missing_signal_reference",
            path: join(stateRoot, "signals", `${signal.id}.json`),
            object_id: signal.id,
            message: "Signal disposition history references a missing signal.",
            suggestion:
              "Inspect disposition_history and restore or repair the referenced signal.",
          });
          continue;
        }

        if (referencedSignal.key !== reference.key) {
          issues.push({
            severity: "error",
            code: "signal_reference_key_mismatch",
            path: join(stateRoot, "signals", `${signal.id}.json`),
            object_id: signal.id,
            message:
              "Signal disposition history reference key does not match the referenced signal.",
            suggestion:
              "Inspect disposition_history and the referenced signal projection.",
          });
        }
      }

      if (reference.type === "item") {
        const referencedItem = itemsById.get(reference.id);
        if (!referencedItem) {
          issues.push({
            severity: "error",
            code: "missing_item_reference",
            path: join(stateRoot, "signals", `${signal.id}.json`),
            object_id: signal.id,
            message: "Signal disposition history references a missing item.",
            suggestion:
              "Inspect disposition_history and restore or repair the referenced item.",
          });
          continue;
        }

        if (referencedItem.key !== reference.key) {
          issues.push({
            severity: "error",
            code: "signal_reference_key_mismatch",
            path: join(stateRoot, "signals", `${signal.id}.json`),
            object_id: signal.id,
            message:
              "Signal disposition history reference key does not match the referenced item.",
            suggestion:
              "Inspect disposition_history and the referenced item projection.",
          });
        }
      }
    }
  }

  for (const stageResult of stageResults) {
    const item = itemsById.get(stageResult.item_id);
    if (!item) {
      issues.push({
        severity: "error",
        code: "missing_item_reference",
        path: join(stateRoot, "stage-results", `${stageResult.id}.json`),
        object_id: stageResult.id,
        message: "Stage result projection references a missing item.",
        suggestion:
          "Inspect item_id and restore or repair the referenced item.",
      });
      continue;
    }

    if (item.key !== stageResult.item_key) {
      issues.push({
        severity: "error",
        code: "stage_result_item_key_mismatch",
        path: join(stateRoot, "stage-results", `${stageResult.id}.json`),
        object_id: stageResult.id,
        message: "Stage result item_key does not match the referenced item.",
        suggestion: "Inspect the stage result projection and referenced item.",
      });
    }
  }

  for (const relation of relations) {
    const path = join(stateRoot, "relations", `${relation.id}.json`);
    const source = itemsById.get(relation.source_item_id);
    const target = itemsById.get(relation.target_item_id);

    if (relation.source_item_id === relation.target_item_id) {
      issues.push({
        severity: "error",
        code: "self_item_relation",
        path,
        object_id: relation.id,
        message: "Item relation source and target cannot be the same item.",
        suggestion: "Remove the relation or repair its source/target ids.",
      });
    }

    if (!source) {
      issues.push({
        severity: "error",
        code: "missing_item_reference",
        path,
        object_id: relation.id,
        message: "Item relation source_item_id references a missing item.",
        suggestion:
          "Inspect source_item_id and restore or repair the referenced item.",
      });
    } else if (source.key !== relation.source_item_key) {
      issues.push({
        severity: "error",
        code: "relation_source_item_key_mismatch",
        path,
        object_id: relation.id,
        message:
          "Item relation source_item_key does not match the referenced item.",
        suggestion: "Inspect the relation projection and source item.",
      });
    }

    if (!target) {
      issues.push({
        severity: "error",
        code: "missing_item_reference",
        path,
        object_id: relation.id,
        message: "Item relation target_item_id references a missing item.",
        suggestion:
          "Inspect target_item_id and restore or repair the referenced item.",
      });
    } else if (target.key !== relation.target_item_key) {
      issues.push({
        severity: "error",
        code: "relation_target_item_key_mismatch",
        path,
        object_id: relation.id,
        message:
          "Item relation target_item_key does not match the referenced item.",
        suggestion: "Inspect the relation projection and target item.",
      });
    }

    for (const evidenceId of relation.evidence_ids) {
      const evidenceRecord = evidenceById.get(evidenceId);
      if (!evidenceRecord) {
        issues.push({
          severity: "error",
          code: "missing_evidence_reference",
          path,
          object_id: relation.id,
          message: "Item relation references missing evidence.",
          suggestion:
            "Inspect evidence_ids and restore or repair the evidence record.",
        });
        continue;
      }

      if (
        evidenceRecord.item_id !== relation.source_item_id &&
        evidenceRecord.item_id !== relation.target_item_id
      ) {
        issues.push({
          severity: "error",
          code: "relation_evidence_item_mismatch",
          path,
          object_id: relation.id,
          message:
            "Item relation evidence must belong to the source or target item.",
          suggestion:
            "Inspect relation evidence_ids and the referenced evidence projection.",
        });
      }
    }
  }

  for (const evidenceRecord of evidence) {
    const item = itemsById.get(evidenceRecord.item_id);
    if (!item) {
      issues.push({
        severity: "error",
        code: "missing_item_reference",
        path: join(stateRoot, "evidence", `${evidenceRecord.id}.json`),
        object_id: evidenceRecord.id,
        message: "Evidence projection references a missing item.",
        suggestion:
          "Inspect item_id and restore or repair the referenced item.",
      });
      continue;
    }

    if (item.key !== evidenceRecord.item_key) {
      issues.push({
        severity: "error",
        code: "evidence_item_key_mismatch",
        path: join(stateRoot, "evidence", `${evidenceRecord.id}.json`),
        object_id: evidenceRecord.id,
        message: "Evidence item_key does not match the referenced item.",
        suggestion: "Inspect the evidence projection and referenced item.",
      });
    }
  }

  for (const artifact of artifacts) {
    const item = itemsById.get(artifact.item_id);
    if (!item) {
      issues.push({
        severity: "error",
        code: "missing_item_reference",
        path: join(stateRoot, "artifacts", `${artifact.id}.json`),
        object_id: artifact.id,
        message: "Artifact projection references a missing item.",
        suggestion:
          "Inspect item_id and restore or repair the referenced item.",
      });
      continue;
    }

    if (item.key !== artifact.item_key) {
      issues.push({
        severity: "error",
        code: "artifact_item_key_mismatch",
        path: join(stateRoot, "artifacts", `${artifact.id}.json`),
        object_id: artifact.id,
        message: "Artifact item_key does not match the referenced item.",
        suggestion: "Inspect the artifact projection and referenced item.",
      });
    }
  }
}

async function validateProjectionEventReferences(
  stateRoot: string,
  issues: ValidationIssue[],
): Promise<void> {
  let eventIds: Set<string>;

  try {
    eventIds = new Set((await readEvents(stateRoot)).map((event) => event.id));
  } catch (error) {
    issues.push({
      severity: "error",
      code: "event_log_invalid",
      path: join(stateRoot, "events.jsonl"),
      message:
        "events.jsonl could not be parsed for projection consistency validation.",
      suggestion: error instanceof Error ? error.message : String(error),
    });
    return;
  }

  const projections = [
    ...(await readValidSignalProjections(stateRoot)).map((projection) => ({
      collection: "signals",
      object_id: projection.id,
      last_event_id: projection.last_event_id,
    })),
    ...(await readValidItemProjections(stateRoot)).map((projection) => ({
      collection: "items",
      object_id: projection.id,
      last_event_id: projection.last_event_id,
    })),
    ...(await readValidRelationProjections(stateRoot)).map((projection) => ({
      collection: "relations",
      object_id: projection.id,
      last_event_id: projection.last_event_id,
    })),
    ...(await readValidStageResultProjections(stateRoot)).map((projection) => ({
      collection: "stage-results",
      object_id: projection.id,
      last_event_id: projection.last_event_id,
    })),
    ...(await readValidEvidenceProjections(stateRoot)).map((projection) => ({
      collection: "evidence",
      object_id: projection.id,
      last_event_id: projection.last_event_id,
    })),
    ...(await readValidArtifactProjections(stateRoot)).map((projection) => ({
      collection: "artifacts",
      object_id: projection.id,
      last_event_id: projection.last_event_id,
    })),
  ];

  for (const projection of projections) {
    if (eventIds.has(projection.last_event_id)) {
      continue;
    }

    issues.push({
      severity: "error",
      code: "missing_projection_event",
      path: join(
        stateRoot,
        projection.collection,
        `${projection.object_id}.json`,
      ),
      object_id: projection.object_id,
      message: "Projection references a missing last_event_id.",
      suggestion:
        "Inspect the projection and event log before continuing mutations.",
    });
  }
}

async function validateRelationProjections(
  stateRoot: string,
  issues: ValidationIssue[],
): Promise<void> {
  const relationsDir = join(stateRoot, "relations");
  let entries: string[];

  try {
    entries = await readdir(relationsDir);
  } catch {
    return;
  }

  for (const entry of entries) {
    if (!entry.endsWith(".json")) {
      continue;
    }

    const path = join(relationsDir, entry);
    try {
      const parsed = itemRelationProjectionSchema.safeParse(
        await readJsonFile(path),
      );
      if (!parsed.success) {
        issues.push({
          severity: "error",
          code: "schema_invalid",
          path,
          message:
            "Item relation projection does not match the OpenLoop item relation schema.",
          suggestion:
            "Inspect the item relation projection or restore from the event log.",
        });
      }
    } catch (error) {
      issues.push({
        severity: "error",
        code: "schema_invalid",
        path,
        message: "Item relation projection could not be read.",
        suggestion: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

async function readValidSignalProjections(stateRoot: string) {
  const signalsDir = join(stateRoot, "signals");
  let entries: string[];

  try {
    entries = await readdir(signalsDir);
  } catch {
    return [];
  }

  const signals = [];
  for (const entry of entries) {
    if (!entry.endsWith(".json")) {
      continue;
    }

    try {
      const parsed = signalProjectionSchema.safeParse(
        await readJsonFile(join(signalsDir, entry)),
      );
      if (parsed.success) {
        signals.push(parsed.data);
      }
    } catch {
      continue;
    }
  }

  return signals;
}

async function readValidItemProjections(stateRoot: string) {
  const itemsDir = join(stateRoot, "items");
  let entries: string[];

  try {
    entries = await readdir(itemsDir);
  } catch {
    return [];
  }

  const items = [];
  for (const entry of entries) {
    if (!entry.endsWith(".json")) {
      continue;
    }

    try {
      const parsed = itemProjectionSchema.safeParse(
        await readJsonFile(join(itemsDir, entry)),
      );
      if (parsed.success) {
        items.push(parsed.data);
      }
    } catch {
      continue;
    }
  }

  return items;
}

async function readValidStageResultProjections(stateRoot: string) {
  const stageResultsDir = join(stateRoot, "stage-results");
  let entries: string[];

  try {
    entries = await readdir(stageResultsDir);
  } catch {
    return [];
  }

  const stageResults = [];
  for (const entry of entries) {
    if (!entry.endsWith(".json")) {
      continue;
    }

    try {
      const parsed = stageResultProjectionSchema.safeParse(
        await readJsonFile(join(stageResultsDir, entry)),
      );
      if (parsed.success) {
        stageResults.push(parsed.data);
      }
    } catch {
      continue;
    }
  }

  return stageResults;
}

async function readValidRelationProjections(stateRoot: string) {
  const relationsDir = join(stateRoot, "relations");
  let entries: string[];

  try {
    entries = await readdir(relationsDir);
  } catch {
    return [];
  }

  const relations = [];
  for (const entry of entries) {
    if (!entry.endsWith(".json")) {
      continue;
    }

    try {
      const parsed = itemRelationProjectionSchema.safeParse(
        await readJsonFile(join(relationsDir, entry)),
      );
      if (parsed.success) {
        relations.push(parsed.data);
      }
    } catch {
      continue;
    }
  }

  return relations;
}

async function readValidEvidenceProjections(stateRoot: string) {
  const evidenceDir = join(stateRoot, "evidence");
  let entries: string[];

  try {
    entries = await readdir(evidenceDir);
  } catch {
    return [];
  }

  const evidence = [];
  for (const entry of entries) {
    if (!entry.endsWith(".json")) {
      continue;
    }

    try {
      const parsed = evidenceProjectionSchema.safeParse(
        await readJsonFile(join(evidenceDir, entry)),
      );
      if (parsed.success) {
        evidence.push(parsed.data);
      }
    } catch {
      continue;
    }
  }

  return evidence;
}

async function readValidArtifactProjections(stateRoot: string) {
  const artifactsDir = join(stateRoot, "artifacts");
  let entries: string[];

  try {
    entries = await readdir(artifactsDir);
  } catch {
    return [];
  }

  const artifacts = [];
  for (const entry of entries) {
    if (!entry.endsWith(".json")) {
      continue;
    }

    try {
      const parsed = artifactProjectionSchema.safeParse(
        await readJsonFile(join(artifactsDir, entry)),
      );
      if (parsed.success) {
        artifacts.push(parsed.data);
      }
    } catch {
      continue;
    }
  }

  return artifacts;
}

async function validateItemLifecycle(
  stateRoot: string,
  issues: ValidationIssue[],
): Promise<void> {
  const items = await readValidItemProjections(stateRoot);

  for (const item of items) {
    const path = join(stateRoot, "items", `${item.id}.json`);
    if (item.status === "closed" && !item.close) {
      issues.push({
        severity: "error",
        code: "missing_close_record",
        path,
        object_id: item.id,
        message: "Closed item projection is missing a close record.",
        suggestion: "Inspect the item projection and event log.",
      });
    }

    if (item.status !== "closed" && item.close) {
      issues.push({
        severity: "error",
        code: "stale_close_record",
        path,
        object_id: item.id,
        message: "Non-closed item projection still has a close record.",
        suggestion: "Inspect reopen handling and repair the projection.",
      });
    }

    if (
      item.status === "blocked" &&
      (!item.blockers || item.blockers.length === 0)
    ) {
      issues.push({
        severity: "error",
        code: "missing_blocker_record",
        path,
        object_id: item.id,
        message: "Blocked item projection is missing blocker details.",
        suggestion: "Inspect the item projection and event log.",
      });
    }
  }
}
