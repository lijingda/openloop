import {
  resolveAnchorForCommand,
  type RootInputs,
} from "../storage/discovery.js";
import {
  normalizeWorkflowProfile,
  workflowGuidanceSummary,
  workflowProfileDefinition,
  type WorkflowGuidanceSummary,
} from "../domain/stage.js";
import { withNextActions, type NextAction } from "../domain/next_action.js";
import { readLatestEvent } from "../storage/event_log.js";
import { readItemRelations } from "../storage/item_relation_store.js";
import { readItems } from "../storage/item_store.js";
import { readSignals } from "../storage/signal_store.js";
import { readStageResults } from "../storage/stage_result_store.js";
import { loadWorkbench, toWorkbenchMeta } from "../storage/workbench.js";
import { buildAgendaEntries } from "./agenda_service.js";
import {
  validateWorkbench,
  type ValidationData,
} from "./validate_workbench.js";
import type { BackendMetadata } from "../storage/backend.js";

export type StatusData = {
  initialized: boolean;
  project: {
    id: string;
    name: string;
  };
  backend: BackendMetadata & {
    validated: boolean;
  };
  workflow: {
    default_profile: string;
    recommended_path: string[];
    guidance: WorkflowGuidanceSummary;
  };
  counts: {
    open_items: number;
    unprocessed_signals: number;
    blocked_items: number;
    agenda_entries: number;
  };
  latest_event: {
    id: string;
    created_at: string;
  } | null;
  validation: {
    ok: boolean;
    blocking_issue_count: number;
  };
  suggested_commands: string[];
  next_actions: NextAction[];
};

export async function statusWorkbench(input: { roots: RootInputs }) {
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const validation = (
    await validateWorkbench({ roots: input.roots, check: "all" })
  ).data;
  const defaultProfile = normalizeWorkflowProfile(
    context.config.workflow_profile,
  );
  const profileDefinition = workflowProfileDefinition(defaultProfile);
  const counts = await readCounts(context.stateRoot, validation);

  const blockingIssueCount = validation.issues.filter(
    (issue) => issue.severity === "error",
  ).length;
  const suggestedCommands = [
    "openloop agenda list --json",
    "openloop item list --open --json",
    "openloop signal list --disposition unprocessed --json",
  ];

  return {
    data: {
      initialized: true,
      project: {
        id: context.project.id,
        name: context.project.name,
      },
      backend: {
        ...context.backendMetadata,
        validated: validation.valid,
      },
      workflow: {
        default_profile: defaultProfile,
        recommended_path: profileDefinition.recommended_path,
        guidance: workflowGuidanceSummary(defaultProfile),
      },
      counts,
      latest_event: await readLatestEvent(context.stateRoot),
      validation: {
        ok: validation.valid,
        blocking_issue_count: blockingIssueCount,
      },
      ...withNextActions(suggestedCommands),
    } satisfies StatusData,
    workbench: toWorkbenchMeta(context),
  };
}

async function readCounts(
  stateRoot: string,
  validation: ValidationData,
): Promise<StatusData["counts"]> {
  const canReadProjections = !validation.issues.some(
    (issue) => issue.severity === "error" && issue.code === "schema_invalid",
  );
  const items = canReadProjections ? await readItems(stateRoot) : [];
  const signals = canReadProjections ? await readSignals(stateRoot) : [];
  const stageResults = canReadProjections
    ? await readStageResults(stateRoot)
    : [];
  const relations = canReadProjections
    ? await readItemRelations(stateRoot)
    : [];
  const openItems = items.filter((item) => item.status === "open").length;
  const blockedItems = items.filter((item) => item.status === "blocked").length;
  const unprocessedSignals = signals.filter(
    (signal) => signal.disposition === "unprocessed",
  ).length;
  const agendaEntries = buildAgendaEntries({
    validation,
    signals,
    items,
    stageResults,
    relations,
  }).length;

  return {
    open_items: openItems,
    unprocessed_signals: unprocessedSignals,
    blocked_items: blockedItems,
    agenda_entries: agendaEntries,
  };
}
