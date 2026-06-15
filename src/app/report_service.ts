import type { WorkbenchMeta } from "../domain/response.js";
import type { ArtifactProjection } from "../domain/schemas/artifact.js";
import type { EvidenceProjection } from "../domain/schemas/evidence.js";
import type {
  ItemProjection,
  ItemStage,
  ItemStatus,
} from "../domain/schemas/item.js";
import {
  normalizeWorkflowProfile,
  stageClassForStage,
} from "../domain/stage.js";
import type {
  SignalDisposition,
  SignalProjection,
} from "../domain/schemas/signal.js";
import type {
  StageClass,
  WorkflowProfile,
} from "../domain/schemas/workflow.js";
import type { StageResultProjection } from "../domain/schemas/stage_result.js";
import {
  resolveAnchorForCommand,
  type RootInputs,
} from "../storage/discovery.js";
import { readArtifacts } from "../storage/artifact_store.js";
import { readEvidence } from "../storage/evidence_store.js";
import { readLatestEvent } from "../storage/event_log.js";
import { readItems } from "../storage/item_store.js";
import { readSignals } from "../storage/signal_store.js";
import {
  latestStageResultForItem,
  readStageResults,
} from "../storage/stage_result_store.js";
import { loadWorkbench, toWorkbenchMeta } from "../storage/workbench.js";
import {
  toStageResultSummary,
  type StageResultSummary,
} from "./stage_result_service.js";
import {
  validateWorkbench,
  type ValidationIssue,
} from "./validate_workbench.js";

export type ReportItemSummary = {
  key: string;
  id: string;
  name: string;
  summary: string;
  tags: string[];
  stage: ItemStage;
  status: ItemStatus;
  linked_signal_count: number;
  blocker_count: number;
  evidence_count: number;
  artifact_count: number;
  latest_stage_result: StageResultSummary | null;
  stage_class: StageClass;
  workflow_profile: WorkflowProfile;
  updated_at: string;
  suggested_commands: string[];
};

export type ReportSignalSummary = {
  key: string;
  id: string;
  summary: string;
  disposition: SignalDisposition;
  linked_item_count: number;
  updated_at: string;
  suggested_commands: string[];
};

export type OpenReportData = {
  generated_at: string;
  counts: {
    open_items: number;
    blocked_items: number;
    unprocessed_signals: number;
    evidence_records: number;
    artifact_records: number;
    validation_blockers: number;
  };
  validation: {
    ok: boolean;
    blocking_issue_count: number;
    issues: ValidationIssue[];
  };
  open_items: ReportItemSummary[];
  blocked_items: ReportItemSummary[];
  unprocessed_signals: ReportSignalSummary[];
  latest_event: {
    id: string;
    created_at: string;
  } | null;
  suggested_commands: string[];
};

export type ReportCommandResult<T> = {
  data: T;
  workbench: WorkbenchMeta;
};

export async function openReport(input: {
  roots: RootInputs;
}): Promise<ReportCommandResult<OpenReportData>> {
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const validation = (
    await validateWorkbench({ roots: input.roots, check: "all" })
  ).data;
  const canReadProjections = !validation.issues.some(
    (issue) => issue.severity === "error" && issue.code === "schema_invalid",
  );
  const items = canReadProjections ? await readItems(context.stateRoot) : [];
  const signals = canReadProjections
    ? await readSignals(context.stateRoot)
    : [];
  const stageResults = canReadProjections
    ? await readStageResults(context.stateRoot)
    : [];
  const evidence = canReadProjections
    ? await readEvidence(context.stateRoot)
    : [];
  const artifacts = canReadProjections
    ? await readArtifacts(context.stateRoot)
    : [];
  const blockingIssues = validation.issues.filter(
    (issue) => issue.severity === "error",
  );
  const openItems = items.filter((item) => item.status === "open");
  const blockedItems = items.filter((item) => item.status === "blocked");
  const unprocessedSignals = signals.filter(
    (signal) => signal.disposition === "unprocessed",
  );

  return {
    data: {
      generated_at: new Date().toISOString(),
      counts: {
        open_items: openItems.length,
        blocked_items: blockedItems.length,
        unprocessed_signals: unprocessedSignals.length,
        evidence_records: evidence.length,
        artifact_records: artifacts.length,
        validation_blockers: blockingIssues.length,
      },
      validation: {
        ok: validation.valid,
        blocking_issue_count: blockingIssues.length,
        issues: blockingIssues,
      },
      open_items: openItems
        .sort(compareUpdatedAtDesc)
        .map((item) =>
          toReportItemSummary(item, stageResults, evidence, artifacts),
        ),
      blocked_items: blockedItems
        .sort(compareUpdatedAtDesc)
        .map((item) =>
          toReportItemSummary(item, stageResults, evidence, artifacts),
        ),
      unprocessed_signals: unprocessedSignals
        .sort(compareSignalUpdatedAtDesc)
        .map(toReportSignalSummary),
      latest_event: await readLatestEvent(context.stateRoot),
      suggested_commands: [
        "openloop agenda list --json",
        "openloop validate --check all --json",
        "openloop item list --open --json",
        "openloop signal list --disposition unprocessed --json",
      ],
    },
    workbench: toWorkbenchMeta(context),
  };
}

function toReportItemSummary(
  item: ItemProjection,
  stageResults: StageResultProjection[],
  evidence: EvidenceProjection[],
  artifacts: ArtifactProjection[],
): ReportItemSummary {
  const latestStageResult = latestStageResultForItem(stageResults, item.id);
  const evidenceCount = evidence.filter(
    (record) => record.item_id === item.id,
  ).length;
  const artifactCount = artifacts.filter(
    (record) => record.item_id === item.id,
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
    status: item.status,
    linked_signal_count: item.linked_signal_ids.length,
    blocker_count: item.blockers?.length ?? 0,
    evidence_count: evidenceCount,
    artifact_count: artifactCount,
    latest_stage_result: latestStageResult
      ? toStageResultSummary(latestStageResult)
      : null,
    updated_at: item.updated_at,
    suggested_commands: [
      `openloop item show ${item.key} --json`,
      `openloop stage prepare ${item.key} --stage ${item.stage} --out context-pack.md`,
    ],
  };
}

function toReportSignalSummary(signal: SignalProjection): ReportSignalSummary {
  return {
    key: signal.key,
    id: signal.id,
    summary: signal.summary,
    disposition: signal.disposition,
    linked_item_count: signal.linked_item_ids.length,
    updated_at: signal.updated_at,
    suggested_commands: [
      `openloop signal show ${signal.key} --json`,
      `openloop item create --from-signal ${signal.key} --file item.json`,
    ],
  };
}

function compareUpdatedAtDesc(a: ItemProjection, b: ItemProjection): number {
  return b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id);
}

function compareSignalUpdatedAtDesc(
  a: SignalProjection,
  b: SignalProjection,
): number {
  return b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id);
}
