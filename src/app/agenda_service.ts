import { createHash } from "node:crypto";

import { OpenLoopError } from "../domain/errors.js";
import { withNextActions, type NextAction } from "../domain/next_action.js";
import { agendaKindSchema, type AgendaKind } from "../domain/schemas/agenda.js";
import type { ArtifactProjection } from "../domain/schemas/artifact.js";
import type { EvidenceProjection } from "../domain/schemas/evidence.js";
import type { ItemRelationProjection } from "../domain/schemas/item_relation.js";
import {
  allowedTransitionsFrom,
  normalizeWorkflowProfile,
  stageClassForStage,
  workflowGuidanceSummary,
  type WorkflowGuidanceSummary,
} from "../domain/stage.js";
import {
  itemStageSchema,
  type ItemProjection,
  type ItemStage,
} from "../domain/schemas/item.js";
import type { SignalProjection } from "../domain/schemas/signal.js";
import type {
  StageClass,
  WorkflowProfile,
} from "../domain/schemas/workflow.js";
import type {
  StageResultProjection,
  StageResultRecommendation,
} from "../domain/schemas/stage_result.js";
import type { WorkbenchMeta } from "../domain/response.js";
import type { RootInputs } from "../storage/discovery.js";
import { readArtifacts } from "../storage/artifact_store.js";
import { readEvidence } from "../storage/evidence_store.js";
import { readItemRelations } from "../storage/item_relation_store.js";
import { readItems } from "../storage/item_store.js";
import { readSignals } from "../storage/signal_store.js";
import {
  latestStageResultForItem,
  readStageResults,
} from "../storage/stage_result_store.js";
import { loadWorkbench, toWorkbenchMeta } from "../storage/workbench.js";
import { resolveAnchorForCommand } from "../storage/discovery.js";
import type { WorkbenchContext } from "../storage/workbench.js";
import { toArtifactSummary, type ArtifactSummary } from "./artifact_service.js";
import { toEvidenceSummary, type EvidenceSummary } from "./evidence_service.js";
import {
  toStageResultSummary,
  type StageResultSummary,
} from "./stage_result_service.js";
import {
  currentStageWorkForItem,
  transitionReadinessForItem,
  type CurrentStageWork,
  type TransitionReadiness,
} from "./item_service.js";
import {
  toItemRelationSummary,
  type ItemRelationSummary,
} from "./item_relation_service.js";
import {
  validateWorkbench,
  type ValidationData,
  type ValidationIssue,
} from "./validate_workbench.js";

const STALE_ITEM_AFTER_DAYS = 7;
const STALE_ITEM_AFTER_MS = STALE_ITEM_AFTER_DAYS * 24 * 60 * 60 * 1000;

export type AgendaEntry = {
  id: string;
  kind: AgendaKind;
  actionable: boolean;
  reason_code: string;
  object_type: "workbench" | "signal" | "item";
  object_key: string | null;
  object_id: string | null;
  summary: string;
  stage: ItemStage | null;
  stage_class: StageClass | null;
  workflow_profile: WorkflowProfile | null;
  status: string | null;
  updated_at: string | null;
  suggested_commands: string[];
  next_actions: NextAction[];
};

type AgendaEntryWithoutNextActions = Omit<AgendaEntry, "next_actions">;

export type AgendaListData = {
  entries: AgendaEntry[];
  included_background: boolean;
  ordering: ["kind_rank", "updated_at_desc", "id_asc"];
};

export type AgendaObjectSummary =
  | {
      type: "workbench";
      status: "invalid";
      issue_code: string;
      path: string | null;
      object_id: string | null;
      summary: string;
    }
  | {
      type: "signal";
      key: string;
      id: string;
      summary: string;
      disposition: SignalProjection["disposition"];
      linked_item_count: number;
      created_at: string;
      updated_at: string;
    }
  | {
      type: "item";
      key: string;
      id: string;
      name: string;
      summary: string;
      tags: string[];
      stage: ItemProjection["stage"];
      stage_class: StageClass;
      workflow_profile: WorkflowProfile;
      workflow_guidance: WorkflowGuidanceSummary;
      status: ItemProjection["status"];
      linked_signal_count: number;
      blocker_count: number;
      active_dependency_count: number;
      evidence_count: number;
      artifact_count: number;
      latest_stage_result_id: string | null;
      allowed_next_transitions: Array<{
        to: ItemStage;
        stage_class: StageClass;
        ready?: boolean;
        reason_code?: string;
        required_evidence: string[];
        summary: string;
        suggested_command: string;
      }>;
      updated_at: string;
    };

export type AgendaShowReferencedState =
  | {
      validation_issue: ValidationIssue;
      validation: {
        valid: boolean;
        checks: ValidationData["checks"];
        blocking_issue_count: number;
      };
    }
  | {
      signal: SignalRecoverySummary;
      linked_items: ItemRecoverySummary[];
      disposition_history: NonNullable<SignalProjection["disposition_history"]>;
    }
  | {
      item: ItemRecoverySummary;
      linked_signals: SignalRecoverySummary[];
      blockers: unknown[];
      relations: {
        incoming: ItemRelationSummary[];
        outgoing: ItemRelationSummary[];
        active_dependencies: ItemRelationSummary[];
      };
      latest_stage_result: StageResultSummary | null;
      current_stage_work: CurrentStageWork;
      allowed_next_transitions: TransitionReadiness[];
      transition_recommendation?: StageResultRecommendation;
      recurrence_signals?: SignalRecoverySummary[];
      stale_after_days?: number;
      evidence: EvidenceSummary[];
      artifacts: ArtifactSummary[];
      evidence_count: number;
      artifact_count: number;
    };

export type AgendaShowData = {
  entry: AgendaEntry;
  object_summary: AgendaObjectSummary;
  blocking_reasons: unknown[];
  referenced_state: AgendaShowReferencedState;
  suggested_commands: string[];
  next_actions: NextAction[];
};

export type AgendaCommandResult<T> = {
  data: T;
  workbench: WorkbenchMeta;
};

type SignalRecoverySummary = {
  key: string;
  id: string;
  summary: string;
  source?: NonNullable<SignalProjection["source"]>;
  dedupe_key?: string;
  disposition: SignalProjection["disposition"];
  linked_item_keys: string[];
  created_at: string;
  updated_at: string;
};

type ItemRecoverySummary = {
  key: string;
  id: string;
  name: string;
  summary: string;
  tags: string[];
  stage: ItemProjection["stage"];
  stage_class: StageClass;
  workflow_profile: WorkflowProfile;
  workflow_guidance: WorkflowGuidanceSummary;
  status: ItemProjection["status"];
  linked_signal_count: number;
  blocker_count: number;
  active_dependency_count: number;
  evidence_count: number;
  artifact_count: number;
  latest_stage_result_id: string | null;
  updated_at: string;
};

type AgendaState = {
  context: WorkbenchContext;
  validation: ValidationData;
  signals: SignalProjection[];
  items: ItemProjection[];
  stageResults: StageResultProjection[];
  evidence: EvidenceProjection[];
  artifacts: ArtifactProjection[];
  relations: ItemRelationProjection[];
  entries: AgendaEntry[];
};

export async function listAgenda(input: {
  roots: RootInputs;
  kind?: string;
  stage?: string;
  includeBackground?: boolean;
}): Promise<AgendaCommandResult<AgendaListData>> {
  const kind = parseAgendaKind(input.kind);
  const stage = parseAgendaStage(input.stage);
  const includeBackground = Boolean(input.includeBackground);
  const includeBackgroundForKind = includeBackground || kind === "open_item";
  const state = await buildAgendaState(input.roots, {
    ...(stage ? { stage } : {}),
    includeBackground: includeBackgroundForKind,
  });

  const filtered = state.entries
    .filter((entry) => (kind ? entry.kind === kind : true))
    .filter((entry) => (includeBackgroundForKind ? true : entry.actionable))
    .sort(compareAgendaEntries);

  return {
    data: {
      entries: filtered,
      included_background: includeBackgroundForKind,
      ordering: ["kind_rank", "updated_at_desc", "id_asc"],
    },
    workbench: toWorkbenchMeta(state.context),
  };
}

export async function showAgenda(input: {
  roots: RootInputs;
  selector: string;
}): Promise<AgendaCommandResult<AgendaShowData>> {
  const state = await buildAgendaState(input.roots, {
    includeBackground: true,
  });
  const entry = state.entries.find(
    (candidate) => candidate.id === input.selector,
  );

  if (!entry) {
    throw new OpenLoopError({
      code: "unknown_selector",
      message: "No current agenda entry matched selector.",
      details: {
        selector: input.selector,
        object_type: "agenda_entry",
      },
      candidates: [...state.entries]
        .sort(compareAgendaEntries)
        .map(toAgendaCandidate),
    });
  }

  return {
    data: await expandAgendaEntry(entry, state),
    workbench: toWorkbenchMeta(state.context),
  };
}

async function buildAgendaState(
  roots: RootInputs,
  options: {
    stage?: ItemStage;
    includeBackground?: boolean;
  } = {},
): Promise<AgendaState> {
  const resolution = await resolveAnchorForCommand(roots);
  const context = await loadWorkbench(resolution);
  const validation = (await validateWorkbench({ roots, check: "all" })).data;
  const canReadProjections = !validation.issues.some(
    (issue) => issue.severity === "error" && issue.code === "schema_invalid",
  );
  const signals = canReadProjections
    ? await readSignals(context.stateRoot)
    : [];
  const items = canReadProjections ? await readItems(context.stateRoot) : [];
  const stageResults = canReadProjections
    ? await readStageResults(context.stateRoot)
    : [];
  const evidence = canReadProjections
    ? await readEvidence(context.stateRoot)
    : [];
  const artifacts = canReadProjections
    ? await readArtifacts(context.stateRoot)
    : [];
  const relations = canReadProjections
    ? await readItemRelations(context.stateRoot)
    : [];

  return {
    context,
    validation,
    signals,
    items,
    stageResults,
    evidence,
    artifacts,
    relations,
    entries: buildAgendaEntries({
      validation,
      signals,
      items,
      stageResults,
      relations,
      ...(options.stage ? { stage: options.stage } : {}),
      includeBackground: Boolean(options.includeBackground),
    }),
  };
}

export function buildAgendaEntries(input: {
  validation: ValidationData;
  signals: SignalProjection[];
  items: ItemProjection[];
  stageResults: StageResultProjection[];
  relations?: ItemRelationProjection[];
  stage?: ItemStage;
  includeBackground?: boolean;
  now?: Date;
}): AgendaEntry[] {
  const entries: AgendaEntryWithoutNextActions[] = [];
  const now = input.now ?? new Date();

  for (const issue of input.validation.issues.filter(
    (candidate) => candidate.severity === "error",
  )) {
    const id = agendaId(
      "validation_blocker",
      issue.code,
      issue.path ?? issue.message,
    );
    entries.push({
      id,
      kind: "validation_blocker",
      actionable: true,
      reason_code: issue.code,
      object_type: "workbench",
      object_key: null,
      object_id: issue.object_id ?? null,
      summary: issue.message,
      stage: null,
      stage_class: null,
      workflow_profile: null,
      status: "invalid",
      updated_at: null,
      suggested_commands: agendaSuggestedCommands(id, [
        "openloop validate --check all --json",
      ]),
    });
  }

  for (const signal of input.signals) {
    if (signal.disposition !== "unprocessed") {
      continue;
    }

    const id = agendaId("unprocessed_signal", signal.id);
    entries.push({
      id,
      kind: "unprocessed_signal",
      actionable: true,
      reason_code: "signal_unprocessed",
      object_type: "signal",
      object_key: signal.key,
      object_id: signal.id,
      summary: signal.summary,
      stage: null,
      stage_class: null,
      workflow_profile: null,
      status: signal.disposition,
      updated_at: signal.updated_at,
      suggested_commands: agendaSuggestedCommands(id, [
        `openloop signal show ${signal.key} --json`,
        `openloop item create --from-signal ${signal.key} --file item.json`,
      ]),
    });
  }

  for (const item of input.items) {
    if (input.stage && item.stage !== input.stage) {
      continue;
    }

    if (item.status === "blocked") {
      const id = agendaId("blocked_item", item.id);
      entries.push({
        id,
        kind: "blocked_item",
        actionable: true,
        reason_code: "item_blocked",
        object_type: "item",
        object_key: item.key,
        object_id: item.id,
        summary: item.summary,
        stage: item.stage,
        stage_class: stageClassForStage(item.stage),
        workflow_profile: normalizeWorkflowProfile(item.workflow_profile),
        status: item.status,
        updated_at: item.updated_at,
        suggested_commands: agendaSuggestedCommands(id, [
          `openloop item show ${item.key} --json`,
          `openloop item reopen ${item.key} --reason <reason>`,
        ]),
      });
      continue;
    }

    const activeDependencies = activeDependsOnRelationsForItem(
      input.relations ?? [],
      item.id,
    );

    if (item.status === "open") {
      const latestStageResult = latestStageResultForItem(
        input.stageResults,
        item.id,
      );
      const currentStageResult =
        latestStageResult?.stage === item.stage ? latestStageResult : null;
      const actionRecommendation = currentStageResult
        ? firstActionRecommendation(currentStageResult.recommendations)
        : null;
      const linkedSignals = input.signals.filter((signal) =>
        item.linked_signal_ids.includes(signal.id),
      );
      const recurrenceSignals = monitoringRecurrenceSignals({
        item,
        linkedSignals,
        currentStageResult,
      });
      const stale = isStaleItem(item, now);

      if (activeDependencies.length > 0) {
        const id = agendaId(
          "dependency_blocker",
          item.id,
          ...activeDependencies.map((relation) => relation.id),
        );
        entries.push({
          id,
          kind: "dependency_blocker",
          actionable: true,
          reason_code: "active_depends_on_relation",
          object_type: "item",
          object_key: item.key,
          object_id: item.id,
          summary: `Open item has ${activeDependencies.length} active depends_on relation(s).`,
          stage: item.stage,
          stage_class: stageClassForStage(item.stage),
          workflow_profile: normalizeWorkflowProfile(item.workflow_profile),
          status: item.status,
          updated_at: newestTimestamp(
            activeDependencies.map((relation) => relation.updated_at),
          ),
          suggested_commands: agendaSuggestedCommands(id, [
            `openloop item show ${item.key} --json`,
            `openloop item relation list ${item.key} --direction outgoing --status active --json`,
            `openloop item relation satisfy ${activeDependencies[0]?.key ?? "<relation-id-or-key>"} --reason <reason>`,
            `openloop item relation waive ${activeDependencies[0]?.key ?? "<relation-id-or-key>"} --reason <reason>`,
          ]),
        });
      }

      if (recurrenceSignals.length > 0) {
        const id = agendaId(
          "monitoring_recurrence",
          item.id,
          ...recurrenceSignals.map((signal) => signal.id),
        );
        entries.push({
          id,
          kind: "monitoring_recurrence",
          actionable: true,
          reason_code: "monitoring_signal_after_observation_baseline",
          object_type: "item",
          object_key: item.key,
          object_id: item.id,
          summary: `Monitoring item has ${recurrenceSignals.length} linked signal(s) after its latest observation baseline.`,
          stage: item.stage,
          stage_class: stageClassForStage(item.stage),
          workflow_profile: normalizeWorkflowProfile(item.workflow_profile),
          status: item.status,
          updated_at: newestTimestamp(
            recurrenceSignals.map((signal) => signal.updated_at),
          ),
          suggested_commands: agendaSuggestedCommands(id, [
            `openloop item show ${item.key} --json`,
            `openloop stage prepare ${item.key} --stage monitoring --out context-pack.md`,
            `openloop item transition ${item.key} --to diagnosing --reason <reason>`,
          ]),
        });
      } else if (currentStageResult && actionRecommendation) {
        const id = agendaId("stage_ready", item.id, currentStageResult.id);
        entries.push({
          id,
          kind: "stage_ready",
          actionable: true,
          reason_code: `stage_result_recommends_${actionRecommendation.kind}`,
          object_type: "item",
          object_key: item.key,
          object_id: item.id,
          summary: stageReadySummary(currentStageResult, actionRecommendation),
          stage: item.stage,
          stage_class: stageClassForStage(item.stage),
          workflow_profile: normalizeWorkflowProfile(item.workflow_profile),
          status: item.status,
          updated_at: currentStageResult.created_at,
          suggested_commands: agendaSuggestedCommands(
            id,
            stageReadySuggestedCommands(item, actionRecommendation),
          ),
        });
      } else if (stale) {
        const id = agendaId("stale_item", item.id, stale.days.toString());
        entries.push({
          id,
          kind: "stale_item",
          actionable: true,
          reason_code: "open_item_stale_activity",
          object_type: "item",
          object_key: item.key,
          object_id: item.id,
          summary: `Open item has had no item activity for ${stale.days} day(s).`,
          stage: item.stage,
          stage_class: stageClassForStage(item.stage),
          workflow_profile: normalizeWorkflowProfile(item.workflow_profile),
          status: item.status,
          updated_at: item.updated_at,
          suggested_commands: agendaSuggestedCommands(id, [
            `openloop item show ${item.key} --json`,
            `openloop stage prepare ${item.key} --stage ${item.stage} --out context-pack.md`,
            `openloop item block ${item.key} --reason <reason>`,
          ]),
        });
      } else if (!currentStageResult) {
        const id = agendaId("stage_work", item.id, item.stage);
        entries.push({
          id,
          kind: "stage_work",
          actionable: true,
          reason_code: "current_stage_missing_result",
          object_type: "item",
          object_key: item.key,
          object_id: item.id,
          summary: `Open ${item.stage} item has no current-stage result yet.`,
          stage: item.stage,
          stage_class: stageClassForStage(item.stage),
          workflow_profile: normalizeWorkflowProfile(item.workflow_profile),
          status: item.status,
          updated_at: item.updated_at,
          suggested_commands: agendaSuggestedCommands(id, [
            `openloop item show ${item.key} --json`,
            `openloop stage prepare ${item.key} --stage ${item.stage} --out context-pack.md`,
            `openloop stage result submit ${item.key} --file stage-result.json`,
            `openloop stage result submit ${item.key} --data-json '{"stage":"${item.stage}","outcome":"completed","summary":"..."}'`,
          ]),
        });
      }

      if (input.includeBackground) {
        const id = agendaId("open_item", item.id);
        entries.push({
          id,
          kind: "open_item",
          actionable: false,
          reason_code: "background_open_item",
          object_type: "item",
          object_key: item.key,
          object_id: item.id,
          summary: item.summary,
          stage: item.stage,
          stage_class: stageClassForStage(item.stage),
          workflow_profile: normalizeWorkflowProfile(item.workflow_profile),
          status: item.status,
          updated_at: item.updated_at,
          suggested_commands: agendaSuggestedCommands(id, [
            `openloop item show ${item.key} --json`,
            `openloop stage prepare ${item.key} --stage ${item.stage} --out context-pack.md`,
          ]),
        });
      }
    }
  }

  return entries.map(withAgendaEntryNextActions);
}

async function expandAgendaEntry(
  entry: AgendaEntry,
  state: AgendaState,
): Promise<AgendaShowData> {
  switch (entry.kind) {
    case "validation_blocker":
      return expandValidationBlocker(entry, state);
    case "unprocessed_signal":
      return expandUnprocessedSignal(entry, state);
    case "monitoring_recurrence":
    case "blocked_item":
    case "dependency_blocker":
    case "stage_ready":
    case "stale_item":
    case "stage_work":
    case "open_item":
      return expandItemEntry(entry, state);
  }
}

function expandValidationBlocker(
  entry: AgendaEntry,
  state: AgendaState,
): AgendaShowData {
  const issue = findValidationIssue(entry, state);
  const blockingIssues = state.validation.issues.filter(
    (candidate) => candidate.severity === "error",
  );

  return {
    entry,
    object_summary: {
      type: "workbench",
      status: "invalid",
      issue_code: issue.code,
      path: issue.path ?? null,
      object_id: issue.object_id ?? null,
      summary: issue.message,
    },
    blocking_reasons: [issue],
    referenced_state: {
      validation_issue: issue,
      validation: {
        valid: state.validation.valid,
        checks: state.validation.checks,
        blocking_issue_count: blockingIssues.length,
      },
    },
    ...withNextActions(entry.suggested_commands),
  };
}

function expandUnprocessedSignal(
  entry: AgendaEntry,
  state: AgendaState,
): AgendaShowData {
  const signal = findSignal(entry, state);
  const linkedItems = state.items
    .filter((item) => signal.linked_item_ids.includes(item.id))
    .sort(compareItemsByKey);

  const suggestedCommands = uniqueCommands([
    ...entry.suggested_commands,
    `openloop signal link ${signal.key} --item <id-or-key> --reason <reason>`,
    `openloop signal ignore ${signal.key} --reason <reason>`,
  ]);

  return {
    entry,
    object_summary: toSignalObjectSummary(signal),
    blocking_reasons: [],
    referenced_state: {
      signal: toSignalRecoverySummary(signal, state.items),
      linked_items: linkedItems.map((item) =>
        toItemRecoverySummary(item, state),
      ),
      disposition_history: signal.disposition_history ?? [],
    },
    ...withNextActions(suggestedCommands),
  };
}

async function expandItemEntry(
  entry: AgendaEntry,
  state: AgendaState,
): Promise<AgendaShowData> {
  const item = findItem(entry, state);
  const linkedSignals = state.signals
    .filter((signal) => item.linked_signal_ids.includes(signal.id))
    .sort(compareSignalsByKey);
  const latestStageResult = latestStageResultForItem(
    state.stageResults,
    item.id,
  );
  const actionRecommendation =
    entry.kind === "stage_ready" && latestStageResult
      ? firstActionRecommendation(latestStageResult.recommendations)
      : null;
  const recurrenceSignals =
    entry.kind === "monitoring_recurrence"
      ? monitoringRecurrenceSignals({
          item,
          linkedSignals,
          currentStageResult:
            latestStageResult?.stage === item.stage ? latestStageResult : null,
        })
      : [];
  const evidence = state.evidence
    .filter((record) => record.item_id === item.id)
    .sort(compareSupportRecordsDesc)
    .map(toEvidenceSummary);
  const artifacts = state.artifacts
    .filter((record) => record.item_id === item.id)
    .sort(compareSupportRecordsDesc)
    .map(toArtifactSummary);
  const allowedNextTransitions = await transitionReadinessForItem(
    state.context.stateRoot,
    item,
  );
  const incomingRelations = state.relations.filter(
    (relation) => relation.target_item_id === item.id,
  );
  const outgoingRelations = state.relations.filter(
    (relation) => relation.source_item_id === item.id,
  );
  const activeDependencies = activeDependsOnRelationsForItem(
    state.relations,
    item.id,
  );
  const suggestedCommands = uniqueCommands([
    ...entry.suggested_commands,
    ...(entry.kind !== "stage_ready"
      ? [
          `openloop stage result show ${item.key} --latest --json`,
          `openloop stage prepare ${item.key} --stage ${item.stage} --out context-pack.md`,
          `openloop contract show stage-result --stage ${item.stage} --json`,
          `openloop check input stage-result ${item.key} --file stage-result.json --json`,
          `openloop stage result submit ${item.key} --data-json '{"stage":"${item.stage}","outcome":"completed","summary":"..."}' --json`,
          `openloop item relation list ${item.key} --direction all --json`,
        ]
      : [
          `openloop item show ${item.key} --json`,
          `openloop contract show stage-result --stage ${item.stage} --json`,
          `openloop item relation list ${item.key} --direction all --json`,
        ]),
  ]);

  return {
    entry,
    object_summary: toItemObjectSummary(
      item,
      evidence.length,
      artifacts.length,
      latestStageResult,
      activeDependencies.length,
    ),
    blocking_reasons:
      entry.kind === "dependency_blocker"
        ? activeDependencies.map((relation) =>
            toItemRelationSummary(relation, state.items),
          )
        : (item.blockers ?? []),
    referenced_state: {
      item: toItemRecoverySummary(item, state),
      linked_signals: linkedSignals.map((signal) =>
        toSignalRecoverySummary(signal, state.items),
      ),
      blockers: item.blockers ?? [],
      relations: {
        incoming: incomingRelations.map((relation) =>
          toItemRelationSummary(relation, state.items),
        ),
        outgoing: outgoingRelations.map((relation) =>
          toItemRelationSummary(relation, state.items),
        ),
        active_dependencies: activeDependencies.map((relation) =>
          toItemRelationSummary(relation, state.items),
        ),
      },
      latest_stage_result: latestStageResult
        ? toStageResultSummary(latestStageResult)
        : null,
      current_stage_work: currentStageWorkForItem(item, latestStageResult),
      allowed_next_transitions: allowedNextTransitions,
      ...(actionRecommendation?.kind === "transition"
        ? { transition_recommendation: actionRecommendation }
        : {}),
      ...(recurrenceSignals.length > 0
        ? {
            recurrence_signals: recurrenceSignals.map((signal) =>
              toSignalRecoverySummary(signal, state.items),
            ),
          }
        : {}),
      ...(entry.kind === "stale_item"
        ? { stale_after_days: STALE_ITEM_AFTER_DAYS }
        : {}),
      evidence,
      artifacts,
      evidence_count: evidence.length,
      artifact_count: artifacts.length,
    },
    ...withNextActions(suggestedCommands),
  };
}

function findValidationIssue(
  entry: AgendaEntry,
  state: AgendaState,
): ValidationIssue {
  const issue = state.validation.issues
    .filter((candidate) => candidate.severity === "error")
    .find(
      (candidate) =>
        agendaId(
          "validation_blocker",
          candidate.code,
          candidate.path ?? candidate.message,
        ) === entry.id,
    );

  if (!issue) {
    throw new OpenLoopError({
      code: "unknown_selector",
      message:
        "Agenda entry references a validation issue that is no longer current.",
      details: {
        selector: entry.id,
        object_type: "agenda_entry",
      },
    });
  }

  return issue;
}

function findSignal(entry: AgendaEntry, state: AgendaState): SignalProjection {
  const signal = state.signals.find(
    (candidate) => candidate.id === entry.object_id,
  );
  if (!signal) {
    throw new OpenLoopError({
      code: "unknown_selector",
      message: "Agenda entry references a signal that is no longer current.",
      details: {
        selector: entry.id,
        object_type: "agenda_entry",
        signal_id: entry.object_id,
      },
    });
  }

  return signal;
}

function findItem(entry: AgendaEntry, state: AgendaState): ItemProjection {
  const item = state.items.find(
    (candidate) => candidate.id === entry.object_id,
  );
  if (!item) {
    throw new OpenLoopError({
      code: "unknown_selector",
      message: "Agenda entry references an item that is no longer current.",
      details: {
        selector: entry.id,
        object_type: "agenda_entry",
        item_id: entry.object_id,
      },
    });
  }

  return item;
}

function toSignalObjectSummary(signal: SignalProjection): AgendaObjectSummary {
  return {
    type: "signal",
    key: signal.key,
    id: signal.id,
    summary: signal.summary,
    disposition: signal.disposition,
    linked_item_count: signal.linked_item_ids.length,
    created_at: signal.created_at,
    updated_at: signal.updated_at,
  };
}

function toItemObjectSummary(
  item: ItemProjection,
  evidenceCount: number,
  artifactCount: number,
  latestStageResult: StageResultProjection | null,
  activeDependencyCount: number,
): AgendaObjectSummary {
  return {
    type: "item",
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
    linked_signal_count: item.linked_signal_ids.length,
    blocker_count: item.blockers?.length ?? 0,
    active_dependency_count: activeDependencyCount,
    evidence_count: evidenceCount,
    artifact_count: artifactCount,
    latest_stage_result_id: latestStageResult?.id ?? null,
    allowed_next_transitions: toAllowedTransitionSummaries(item),
    updated_at: item.updated_at,
  };
}

function toSignalRecoverySummary(
  signal: SignalProjection,
  items: ItemProjection[],
): SignalRecoverySummary {
  const itemsById = new Map(items.map((item) => [item.id, item]));

  return {
    key: signal.key,
    id: signal.id,
    summary: signal.summary,
    ...(signal.source ? { source: signal.source } : {}),
    ...(signal.dedupe_key ? { dedupe_key: signal.dedupe_key } : {}),
    disposition: signal.disposition,
    linked_item_keys: signal.linked_item_ids.map(
      (itemId) => itemsById.get(itemId)?.key ?? itemId,
    ),
    created_at: signal.created_at,
    updated_at: signal.updated_at,
  };
}

function toItemRecoverySummary(
  item: ItemProjection,
  state: AgendaState,
): ItemRecoverySummary {
  const latestStageResult = latestStageResultForItem(
    state.stageResults,
    item.id,
  );
  const evidenceCount = state.evidence.filter(
    (record) => record.item_id === item.id,
  ).length;
  const artifactCount = state.artifacts.filter(
    (record) => record.item_id === item.id,
  ).length;
  const activeDependencyCount = activeDependsOnRelationsForItem(
    state.relations,
    item.id,
  ).length;

  return {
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
    linked_signal_count: item.linked_signal_ids.length,
    blocker_count: item.blockers?.length ?? 0,
    active_dependency_count: activeDependencyCount,
    evidence_count: evidenceCount,
    artifact_count: artifactCount,
    latest_stage_result_id: latestStageResult?.id ?? null,
    updated_at: item.updated_at,
  };
}

function toAllowedTransitionSummaries(item: ItemProjection): Array<{
  to: ItemStage;
  stage_class: StageClass;
  required_evidence: string[];
  summary: string;
  suggested_command: string;
}> {
  if (item.status !== "open") {
    return [];
  }

  return allowedTransitionsFrom(
    item.stage,
    normalizeWorkflowProfile(item.workflow_profile),
  ).map((transition) => ({
    to: transition.to,
    stage_class: stageClassForStage(transition.to),
    required_evidence: transition.required_evidence,
    summary: transition.summary,
    suggested_command: `openloop item transition ${item.key} --to ${transition.to} --reason <reason>`,
  }));
}

function toAgendaCandidate(entry: AgendaEntry): AgendaEntry {
  return entry;
}

function agendaSuggestedCommands(id: string, commands: string[]): string[] {
  return [`openloop agenda show ${id} --json`, ...commands];
}

function withAgendaEntryNextActions(
  entry: AgendaEntryWithoutNextActions,
): AgendaEntry {
  return {
    ...entry,
    next_actions: withNextActions(entry.suggested_commands).next_actions,
  };
}

function uniqueCommands(commands: string[]): string[] {
  return Array.from(new Set(commands));
}

function compareItemsByKey(a: ItemProjection, b: ItemProjection): number {
  return a.key.localeCompare(b.key) || a.id.localeCompare(b.id);
}

function compareSignalsByKey(a: SignalProjection, b: SignalProjection): number {
  return a.key.localeCompare(b.key) || a.id.localeCompare(b.id);
}

function compareSupportRecordsDesc(
  a: EvidenceProjection | ArtifactProjection,
  b: EvidenceProjection | ArtifactProjection,
): number {
  return b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id);
}

function parseAgendaKind(kind?: string): AgendaKind | undefined {
  if (!kind) {
    return undefined;
  }

  const parsed = agendaKindSchema.safeParse(kind);
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "invalid_input",
      message:
        "Unknown agenda kind. Use validation_blocker, unprocessed_signal, monitoring_recurrence, blocked_item, dependency_blocker, stage_ready, stale_item, stage_work, or open_item.",
      details: { kind, valid_kinds: agendaKindSchema.options },
      suggestedCommands: [
        "openloop agenda list --json",
        "openloop status --json",
      ],
      validValues: { agenda_kinds: agendaKindSchema.options },
    });
  }

  return parsed.data;
}

function parseAgendaStage(stage?: string): ItemStage | undefined {
  if (!stage) {
    return undefined;
  }

  const parsed = itemStageSchema.safeParse(stage);
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "Unknown item stage.",
      details: { stage, valid_stages: itemStageSchema.options },
      suggestedCommands: [
        "openloop agenda list --json",
        "openloop status --json",
      ],
      validValues: { stages: itemStageSchema.options },
    });
  }

  return parsed.data;
}

function compareAgendaEntries(a: AgendaEntry, b: AgendaEntry): number {
  return (
    kindRank(a.kind) - kindRank(b.kind) ||
    compareUpdatedAtDesc(a.updated_at, b.updated_at) ||
    a.id.localeCompare(b.id)
  );
}

function kindRank(kind: AgendaKind): number {
  switch (kind) {
    case "validation_blocker":
      return 0;
    case "unprocessed_signal":
      return 1;
    case "monitoring_recurrence":
      return 1;
    case "blocked_item":
      return 2;
    case "dependency_blocker":
      return 3;
    case "stage_ready":
      return 4;
    case "stale_item":
      return 5;
    case "stage_work":
      return 6;
    case "open_item":
      return 7;
  }
}

function compareUpdatedAtDesc(a: string | null, b: string | null): number {
  if (a === b) {
    return 0;
  }
  if (a === null) {
    return 1;
  }
  if (b === null) {
    return -1;
  }

  return b.localeCompare(a);
}

function agendaId(...parts: string[]): string {
  const digest = createHash("sha256")
    .update(parts.join("\0"))
    .digest("hex")
    .toUpperCase();
  return `agenda_${digest.slice(0, 26)}`;
}

function firstActionRecommendation(
  recommendations: StageResultRecommendation[],
): StageResultRecommendation | null {
  return (
    recommendations.find((recommendation) => recommendation.kind !== "none") ??
    null
  );
}

function monitoringRecurrenceSignals(input: {
  item: ItemProjection;
  linkedSignals: SignalProjection[];
  currentStageResult: StageResultProjection | null;
}): SignalProjection[] {
  if (input.item.stage !== "monitoring") {
    return [];
  }

  const baseline =
    input.currentStageResult?.created_at ?? input.item.updated_at;

  return input.linkedSignals
    .filter((signal) => signal.disposition === "linked")
    .filter((signal) => signal.updated_at >= baseline)
    .sort(compareSignalsByUpdatedAtDesc);
}

function isStaleItem(item: ItemProjection, now: Date): { days: number } | null {
  const updatedAtMs = Date.parse(item.updated_at);
  if (!Number.isFinite(updatedAtMs)) {
    return null;
  }

  const ageMs = now.getTime() - updatedAtMs;
  if (ageMs < STALE_ITEM_AFTER_MS) {
    return null;
  }

  return { days: Math.floor(ageMs / (24 * 60 * 60 * 1000)) };
}

function newestTimestamp(timestamps: string[]): string | null {
  return [...timestamps].sort((a, b) => b.localeCompare(a))[0] ?? null;
}

function compareSignalsByUpdatedAtDesc(
  a: SignalProjection,
  b: SignalProjection,
): number {
  return b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id);
}

function stageReadySummary(
  stageResult: StageResultProjection,
  recommendation: StageResultRecommendation,
): string {
  if (recommendation.kind === "transition" && recommendation.to) {
    return `Latest ${stageResult.stage} result recommends transition to ${recommendation.to}.`;
  }
  if (recommendation.kind === "close") {
    return `Latest ${stageResult.stage} result recommends closing the item.`;
  }
  if (recommendation.kind === "block") {
    return `Latest ${stageResult.stage} result recommends blocking the item.`;
  }
  if (recommendation.kind === "reopen") {
    return `Latest ${stageResult.stage} result recommends reopening related work.`;
  }
  if (recommendation.kind === "link_signal") {
    return `Latest ${stageResult.stage} result recommends linking a signal.`;
  }

  return `Latest ${stageResult.stage} result recommends a follow-up action.`;
}

function stageReadySuggestedCommands(
  item: ItemProjection,
  recommendation: StageResultRecommendation,
): string[] {
  const commands = [`openloop stage result show ${item.key} --latest --json`];

  if (recommendation.kind === "transition" && recommendation.to) {
    commands.push(
      `openloop item transition ${item.key} --to ${recommendation.to} --reason <reason>`,
    );
  } else if (recommendation.kind === "block") {
    commands.push(`openloop item block ${item.key} --reason <reason>`);
  } else if (recommendation.kind === "close") {
    commands.push(
      `openloop item close ${item.key} --disposition ${recommendation.disposition ?? "<disposition>"} --reason <reason>`,
    );
  } else if (recommendation.kind === "reopen") {
    commands.push(`openloop item reopen ${item.key} --reason <reason>`);
  } else if (recommendation.kind === "link_signal") {
    commands.push(
      `openloop signal link ${recommendation.signal ?? "<signal-id-or-key>"} --item ${item.key} --reason <reason>`,
    );
  }

  return commands;
}

function activeDependsOnRelationsForItem(
  relations: ItemRelationProjection[],
  itemId: string,
): ItemRelationProjection[] {
  return relations
    .filter(
      (relation) =>
        relation.source_item_id === itemId &&
        relation.kind === "depends_on" &&
        relation.status === "active",
    )
    .sort(
      (a, b) =>
        b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id),
    );
}
