import { resolve } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import type { WorkbenchMeta } from "../domain/response.js";
import {
  allowedTransitionsFrom,
  normalizeWorkflowProfile,
  parseStageOption,
  stageClassForStage,
  stageGuidance,
  workflowGuidanceSummary,
  workflowProfileDefinition,
} from "../domain/stage.js";
import type { ArtifactProjection } from "../domain/schemas/artifact.js";
import type { EvidenceProjection } from "../domain/schemas/evidence.js";
import type { ItemRelationProjection } from "../domain/schemas/item_relation.js";
import type { ItemProjection, ItemStage } from "../domain/schemas/item.js";
import type { SignalProjection } from "../domain/schemas/signal.js";
import type { StageResultProjection } from "../domain/schemas/stage_result.js";
import type {
  StageClass,
  WorkflowProfile,
} from "../domain/schemas/workflow.js";
import { writeTextAtomic } from "../io/text_file.js";
import { readArtifactsForItem } from "../storage/artifact_store.js";
import {
  resolveAnchorForCommand,
  type RootInputs,
} from "../storage/discovery.js";
import { readEvidenceForItem } from "../storage/evidence_store.js";
import { readEvents, type LoopEvent } from "../storage/event_log.js";
import { readItemRelationsForItem } from "../storage/item_relation_store.js";
import { resolveItem } from "../storage/item_store.js";
import { readSignals } from "../storage/signal_store.js";
import { readLatestStageResult } from "../storage/stage_result_store.js";
import { loadWorkbench, toWorkbenchMeta } from "../storage/workbench.js";

export type StagePrepareData = {
  context_pack: {
    context_pack_version: 1;
    path: string;
    generated_at: string;
    item_id: string;
    item_key: string;
    stage: ItemStage;
    stage_class: StageClass;
    workflow_profile: WorkflowProfile;
  };
  item: {
    key: string;
    id: string;
    name: string;
    summary: string;
    current_stage: ItemStage;
    current_stage_class: StageClass;
    workflow_profile: WorkflowProfile;
    status: string;
  };
  linked_signal_count: number;
  relation_count: number;
  evidence_count: number;
  artifact_count: number;
  recent_event_count: number;
  suggested_commands: string[];
};

export type StageCommandResult<T> = {
  data: T;
  workbench: WorkbenchMeta;
};

export async function prepareStage(input: {
  roots: RootInputs;
  selector: string;
  stage?: string;
  out?: string;
}): Promise<StageCommandResult<StagePrepareData>> {
  const stage = parseStageOption(input.stage);
  const out = parseOutPath(input.out);
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const item = await resolveItem(context.stateRoot, input.selector);
  const signals = await readSignals(context.stateRoot);
  const linkedSignals = signals.filter((signal) =>
    item.linked_signal_ids.includes(signal.id),
  );
  const relations = await readItemRelationsForItem(context.stateRoot, item.id);
  const recentEvents = (await readEvents(context.stateRoot))
    .filter(
      (event) =>
        event.object_id === item.id ||
        linkedSignals.some((signal) => signal.id === event.object_id) ||
        relations.some((relation) => relation.id === event.object_id),
    )
    .sort(
      (a, b) =>
        b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id),
    )
    .slice(0, 8);
  const latestStageResult = await readLatestStageResult(
    context.stateRoot,
    item.id,
  );
  const evidence = await readEvidenceForItem(context.stateRoot, item.id);
  const artifacts = await readArtifactsForItem(context.stateRoot, item.id);
  const outPath = resolve(input.roots.cwd, out);
  const generatedAt = new Date().toISOString();
  const workflowProfile = normalizeWorkflowProfile(item.workflow_profile);
  const content = renderContextPack({
    generatedAt,
    item,
    linkedSignals,
    evidence,
    artifacts,
    relations,
    recentEvents,
    latestStageResult,
    stage,
    workflowProfile,
  });

  await writeTextAtomic(outPath, content);

  return {
    data: {
      context_pack: {
        context_pack_version: 1,
        path: outPath,
        generated_at: generatedAt,
        item_id: item.id,
        item_key: item.key,
        stage,
        stage_class: stageClassForStage(stage),
        workflow_profile: workflowProfile,
      },
      item: {
        key: item.key,
        id: item.id,
        name: item.name,
        summary: item.summary,
        current_stage: item.stage,
        current_stage_class: stageClassForStage(item.stage),
        workflow_profile: workflowProfile,
        status: item.status,
      },
      linked_signal_count: linkedSignals.length,
      relation_count: relations.length,
      evidence_count: evidence.length,
      artifact_count: artifacts.length,
      recent_event_count: recentEvents.length,
      suggested_commands: [
        `openloop item show ${item.key} --json`,
        `openloop stage result submit ${item.key} --file stage-result.json`,
        `openloop stage result submit ${item.key} --data-json '{"stage":"${item.stage}","outcome":"completed","summary":"..."}'`,
        "openloop validate --check all --json",
      ],
    },
    workbench: toWorkbenchMeta(context),
  };
}

function parseOutPath(out?: string): string {
  const normalized = out?.trim();
  if (!normalized) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "stage prepare requires an output path.",
      details: { required_option: "--out" },
      suggestedCommands: [
        "openloop stage prepare <id-or-key> --stage <stage> --out context-pack.md --json",
        "openloop item show <id-or-key> --json",
      ],
    });
  }

  return normalized;
}

function renderContextPack(input: {
  generatedAt: string;
  item: ItemProjection;
  linkedSignals: SignalProjection[];
  evidence: EvidenceProjection[];
  artifacts: ArtifactProjection[];
  relations: ItemRelationProjection[];
  recentEvents: LoopEvent[];
  latestStageResult: StageResultProjection | null;
  stage: ItemStage;
  workflowProfile: WorkflowProfile;
}): string {
  const metadata = {
    context_pack_version: 1,
    generated_at: input.generatedAt,
    item_id: input.item.id,
    item_key: input.item.key,
    stage: input.stage,
    stage_class: stageClassForStage(input.stage),
    workflow_profile: input.workflowProfile,
  };
  const guidance = stageGuidance(input.stage);
  const profileDefinition = workflowProfileDefinition(input.workflowProfile);
  const workflowGuidance = workflowGuidanceSummary(input.workflowProfile);
  const transitions = allowedTransitionsFrom(
    input.item.stage,
    input.workflowProfile,
  );

  return [
    "# OpenLoop Context Pack",
    "",
    "## Metadata",
    "",
    "```json",
    JSON.stringify(metadata, null, 2),
    "```",
    "",
    "## Loop Item",
    "",
    `- Key: ${input.item.key}`,
    `- ID: ${input.item.id}`,
    `- Name: ${input.item.name}`,
    `- Summary: ${input.item.summary}`,
    `- Tags: ${formatList(input.item.tags)}`,
    `- Workflow profile: ${input.workflowProfile}`,
    "",
    "## Current Lifecycle State",
    "",
    `- Stage: ${input.item.stage}`,
    `- Stage class: ${stageClassForStage(input.item.stage)}`,
    `- Status: ${input.item.status}`,
    `- Updated at: ${input.item.updated_at}`,
    `- Recommended path: ${profileDefinition.recommended_path.join(" -> ")}`,
    `- Profile role: ${workflowGuidance.role}; ${workflowGuidance.summary}`,
    `- Transition legality source: ${workflowGuidance.legality_source}`,
    "",
    "## Stage Objective",
    "",
    `- Requested stage: ${input.stage}`,
    `- Stage class: ${guidance.stage_class}`,
    `- Neutral label: ${guidance.neutral_label}`,
    `- Objective: ${guidance.objective}`,
    "- Guidance is advisory. The required stage-result schema remains generic.",
    "- Workflow profile guidance ranks suggestions only; it must not be treated as a restriction on globally allowed transitions.",
    "",
    "## Allowed Next Transitions",
    "",
    ...formatTransitions(input.item, transitions),
    "",
    "## Linked Signals",
    "",
    ...formatSignals(input.linkedSignals),
    "",
    "## Item Relations",
    "",
    ...formatRelations(input.relations, input.item),
    "",
    "## Evidence And Artifacts",
    "",
    "### Evidence",
    "",
    ...formatEvidence(input.evidence),
    "",
    "### Artifacts",
    "",
    ...formatArtifacts(input.artifacts),
    "",
    "## Recent Events",
    "",
    ...formatEvents(input.recentEvents),
    "",
    "## Latest Stage Result",
    "",
    ...formatLatestStageResult(input.latestStageResult),
    "",
    "## Open Blockers Or Questions",
    "",
    ...formatBlockers(input.item),
    "",
    "## Expected Stage Result Schema",
    "",
    "```json",
    JSON.stringify(expectedStageResultSchema(input.stage), null, 2),
    "```",
    "",
    "## Optional Stage Result Guidance",
    "",
    "```json",
    JSON.stringify(guidance.optional_result_guidance, null, 2),
    "```",
    "",
    "## Suggested Stable Selector Commands",
    "",
    `- openloop item show ${input.item.key} --json`,
    `- openloop stage result submit ${input.item.key} --file stage-result.json`,
    `- openloop stage result submit ${input.item.key} --data-json '{"stage":"${input.item.stage}","outcome":"completed","summary":"..."}'`,
    "- openloop validate --check all --json",
    "",
    "## Recovery Notes For Zero-Background Handoff",
    "",
    "- This pack is rendered from stored OpenLoop state.",
    "- The CLI has not made semantic conclusions about cause, fix, or sufficiency.",
    "- Use stable item and signal keys for follow-up commands.",
    "",
  ].join("\n");
}

function formatList(values: string[]): string {
  return values.length > 0 ? values.join(", ") : "[]";
}

function formatSignals(signals: SignalProjection[]): string[] {
  if (signals.length === 0) {
    return ["- None linked."];
  }

  return signals.map(
    (signal) => `- ${signal.key} (${signal.disposition}): ${signal.summary}`,
  );
}

function formatRelations(
  relations: ItemRelationProjection[],
  item: ItemProjection,
): string[] {
  if (relations.length === 0) {
    return ["- None recorded."];
  }

  return relations.map((relation) => {
    const direction =
      relation.source_item_id === item.id ? "outgoing" : "incoming";
    const otherItemKey =
      direction === "outgoing"
        ? relation.target_item_key
        : relation.source_item_key;

    return `- ${relation.key} (${direction}, ${relation.kind}, ${relation.status}): ${otherItemKey}. ${relation.reason}`;
  });
}

function formatTransitions(
  item: ItemProjection,
  transitions: ReturnType<typeof allowedTransitionsFrom>,
): string[] {
  if (item.status !== "open") {
    return [
      `- Item status is ${item.status}; stage transitions require reopening first.`,
    ];
  }

  if (transitions.length === 0) {
    return ["- None from the current stage in the global stage graph."];
  }

  return transitions.map((transition) => {
    const evidence =
      transition.required_evidence.length > 0
        ? transition.required_evidence.join(", ")
        : "reason only";
    return `- ${transition.from} -> ${transition.to} (${stageClassForStage(
      transition.to,
    )}): ${evidence}. ${transition.summary}`;
  });
}

function formatEvidence(evidenceRecords: EvidenceProjection[]): string[] {
  if (evidenceRecords.length === 0) {
    return ["- None recorded."];
  }

  return evidenceRecords.map(
    (evidence) =>
      `- ${evidence.key} (${evidence.kind}, ${evidence.status}): ${evidence.summary}`,
  );
}

function formatArtifacts(artifacts: ArtifactProjection[]): string[] {
  if (artifacts.length === 0) {
    return ["- None recorded."];
  }

  return artifacts.map((artifact) => {
    const ref =
      artifact.ref.path ?? artifact.ref.uri ?? JSON.stringify(artifact.ref);
    return `- ${artifact.key} (${artifact.kind}): ${artifact.summary} [${ref}]`;
  });
}

function formatEvents(events: LoopEvent[]): string[] {
  if (events.length === 0) {
    return ["- None recorded."];
  }

  return events.map(
    (event) => `- ${event.created_at} ${event.kind}: ${event.summary}`,
  );
}

function formatBlockers(item: ItemProjection): string[] {
  if (!item.blockers || item.blockers.length === 0) {
    return ["- None recorded."];
  }

  return item.blockers.map(
    (blocker) => `- ${blocker.created_at}: ${blocker.reason}`,
  );
}

function formatLatestStageResult(
  stageResult: StageResultProjection | null,
): string[] {
  if (!stageResult) {
    return ["- None recorded."];
  }

  return [
    `- ID: ${stageResult.id}`,
    `- Stage: ${stageResult.stage}`,
    `- Outcome: ${stageResult.outcome}`,
    `- Summary: ${stageResult.summary}`,
    `- Recommendations: ${JSON.stringify(stageResult.recommendations)}`,
    `- Created at: ${stageResult.created_at}`,
  ];
}

function expectedStageResultSchema(stage: ItemStage) {
  return {
    schema_version: 1,
    stage,
    outcome: "completed",
    summary: "<what happened in this stage>",
    evidence: [],
    artifacts: [],
    recommendations: [{ kind: "none" }],
    extensions: {},
  };
}
