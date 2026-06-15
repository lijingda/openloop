import { OpenLoopError } from "./errors.js";
import { itemStageSchema, type ItemStage } from "./schemas/item.js";
import {
  DEFAULT_WORKFLOW_PROFILE,
  type StageClass,
  type WorkflowProfile,
  workflowProfileSchema,
} from "./schemas/workflow.js";

export type StageGuidance = {
  stage: ItemStage;
  stage_class: StageClass;
  neutral_label: string;
  objective: string;
  optional_result_guidance: {
    summary: string;
    evidence_examples: string[];
    artifact_examples: string[];
    extension_hints: string[];
    recommendation_examples: Array<Record<string, unknown>>;
  };
};

export type StageTransitionDefinition = {
  from: ItemStage;
  to: ItemStage;
  required_evidence: string[];
  summary: string;
};

export type WorkflowProfileDefinition = {
  profile: WorkflowProfile;
  name: string;
  purpose: string;
  recommended_path: ItemStage[];
};

export type WorkflowGuidanceSummary = {
  profile: WorkflowProfile;
  role: "advisory";
  legality_source: "global_stage_graph";
  transition_effect: "ranks_recommendations_only";
  summary: string;
  recommended_path: ItemStage[];
};

const STAGE_CLASS_BY_STAGE: Record<ItemStage, StageClass> = {
  triaging: "intake",
  diagnosing: "understanding",
  shaping: "shaping",
  fixing_or_codifying: "changing",
  verifying: "validating",
  institutionalizing: "operationalizing",
  monitoring: "observing",
};

const STAGE_GUIDANCE: Record<ItemStage, StageGuidance> = {
  triaging: {
    stage: "triaging",
    stage_class: "intake",
    neutral_label: "intake",
    objective:
      "Decide whether this signal, need, or engineering concern should be tracked, and whether it belongs to an existing loop item.",
    optional_result_guidance: {
      summary:
        "State the intake decision, the signal or concern considered, and why it should continue, be ignored, or link to existing work.",
      evidence_examples: ["source signal", "scope note", "related item"],
      artifact_examples: ["intake note", "supporting report"],
      extension_hints: ["decision_basis", "related_candidates"],
      recommendation_examples: [{ kind: "transition", to: "diagnosing" }],
    },
  },
  diagnosing: {
    stage: "diagnosing",
    stage_class: "understanding",
    neutral_label: "understanding",
    objective:
      "Understand the cause, goal, constraints, success criteria, and evidence needed before changing or validating.",
    optional_result_guidance: {
      summary:
        "Summarize the current understanding, remaining unknowns, and the next safe lifecycle move.",
      evidence_examples: [
        "trace sample",
        "requirements note",
        "design constraint",
        "acceptance criteria",
      ],
      artifact_examples: [
        "analysis note",
        "design sketch",
        "investigation log",
      ],
      extension_hints: ["hypotheses", "constraints", "success_criteria"],
      recommendation_examples: [
        { kind: "transition", to: "shaping" },
        { kind: "transition", to: "fixing_or_codifying" },
        { kind: "transition", to: "verifying" },
      ],
    },
  },
  shaping: {
    stage: "shaping",
    stage_class: "shaping",
    neutral_label: "shaping",
    objective:
      "Record the design boundary, non-goals, acceptance criteria, migration or compatibility constraints, and validation approach before external implementation work.",
    optional_result_guidance: {
      summary:
        "Summarize the chosen shape of the change, explicit non-goals, success criteria, and the evidence that should validate the next lifecycle decision.",
      evidence_examples: [
        "acceptance criteria",
        "design review note",
        "migration constraint",
        "risk note",
      ],
      artifact_examples: ["design sketch", "RFC", "compatibility note"],
      extension_hints: ["non_goals", "acceptance_criteria", "risk_notes"],
      recommendation_examples: [
        { kind: "transition", to: "fixing_or_codifying" },
        { kind: "transition", to: "verifying" },
      ],
    },
  },
  fixing_or_codifying: {
    stage: "fixing_or_codifying",
    stage_class: "changing",
    neutral_label: "changing",
    objective:
      "Make the external change or record the immediate change artifact outside the CLI.",
    optional_result_guidance: {
      summary:
        "Describe what changed, where the change lives, and what evidence should be used for validation.",
      evidence_examples: ["implementation note", "review note"],
      artifact_examples: [
        "patch",
        "commit",
        "pull request",
        "updated document",
      ],
      extension_hints: ["changed_surfaces", "risk_notes"],
      recommendation_examples: [{ kind: "transition", to: "verifying" }],
    },
  },
  verifying: {
    stage: "verifying",
    stage_class: "validating",
    neutral_label: "validating",
    objective:
      "Record validation evidence or acceptance that supports the next lifecycle decision.",
    optional_result_guidance: {
      summary:
        "Summarize the validation or acceptance record and what it supports; teams may use tests, review acceptance, smoke checks, metrics, or simple sign-off.",
      evidence_examples: [
        "test output",
        "review acceptance",
        "smoke check",
        "metric sample",
      ],
      artifact_examples: ["verification report", "screenshot", "CI run"],
      extension_hints: ["validation_method", "known_limits"],
      recommendation_examples: [
        { kind: "transition", to: "institutionalizing" },
        { kind: "transition", to: "monitoring" },
        { kind: "transition", to: "fixing_or_codifying" },
        { kind: "close", disposition: "resolved" },
      ],
    },
  },
  institutionalizing: {
    stage: "institutionalizing",
    stage_class: "operationalizing",
    neutral_label: "operationalizing",
    objective:
      "Record durable knowledge, guardrails, release/process follow-up, or monitoring setup that should outlive the immediate change.",
    optional_result_guidance: {
      summary:
        "Describe the durable guard, knowledge, documentation, release note, or process update that was recorded.",
      evidence_examples: ["guard check", "runbook review", "release note"],
      artifact_examples: [
        "documentation",
        "regression guard",
        "monitor config",
      ],
      extension_hints: ["durable_guard", "owner_or_system"],
      recommendation_examples: [
        { kind: "transition", to: "monitoring" },
        { kind: "transition", to: "verifying" },
      ],
    },
  },
  monitoring: {
    stage: "monitoring",
    stage_class: "observing",
    neutral_label: "monitoring",
    objective:
      "Observe recurrence, adoption, drift, or feedback after validation or institutionalization.",
    optional_result_guidance: {
      summary:
        "Summarize what was observed, whether recurrence or drift appeared, and whether to keep watching, validate, diagnose, or close.",
      evidence_examples: [
        "metric sample",
        "recurrence signal",
        "feedback note",
      ],
      artifact_examples: ["monitoring report", "dashboard link"],
      extension_hints: ["observation_window", "recurrence_indicator"],
      recommendation_examples: [
        { kind: "transition", to: "diagnosing" },
        { kind: "transition", to: "verifying" },
        { kind: "close", disposition: "resolved" },
      ],
    },
  },
};

const GLOBAL_STAGE_TRANSITIONS: StageTransitionDefinition[] = [
  transition(
    "triaging",
    "diagnosing",
    ["linked signal", "item creation evidence"],
    "Move from intake to understanding once the loop has a concrete signal or creation record.",
  ),
  transition(
    "diagnosing",
    "shaping",
    ["diagnosing stage result"],
    "Record design boundaries, non-goals, and acceptance criteria before external change work.",
  ),
  transition(
    "diagnosing",
    "fixing_or_codifying",
    ["diagnosing stage result"],
    "Move directly from understanding to changing for straightforward bug, hotfix, or small coding work.",
  ),
  transition(
    "diagnosing",
    "verifying",
    [
      "diagnosing stage result recommending verification or no implementation change",
    ],
    "Validate a conclusion or no-change path without requiring an implementation stage.",
  ),
  transition(
    "shaping",
    "fixing_or_codifying",
    ["shaping stage result", "shaping evidence", "artifact reference"],
    "Move from shaped engineering boundaries to external change work.",
  ),
  transition(
    "shaping",
    "verifying",
    [
      "shaping stage result recommending verification or no implementation change",
    ],
    "Validate a design, spike conclusion, or no-code decision directly from shaping.",
  ),
  transition(
    "shaping",
    "diagnosing",
    [],
    "Return from shaping to understanding when goals, constraints, or evidence need more clarification.",
  ),
  transition(
    "fixing_or_codifying",
    "verifying",
    ["fixing_or_codifying stage result", "artifact reference"],
    "Validate an external change or codified artifact.",
  ),
  transition(
    "fixing_or_codifying",
    "diagnosing",
    [],
    "Return to understanding when change work reveals missing context or a wrong diagnosis.",
  ),
  transition(
    "verifying",
    "diagnosing",
    [],
    "Return to understanding when validation invalidates the current explanation or goal.",
  ),
  transition(
    "verifying",
    "fixing_or_codifying",
    ["verifying stage result"],
    "Move from validation back to changing when more implementation work is needed.",
  ),
  transition(
    "verifying",
    "institutionalizing",
    ["verifying stage result"],
    "Operationalize validated work through durable guards, docs, release notes, or process follow-up.",
  ),
  transition(
    "verifying",
    "monitoring",
    ["verifying stage result"],
    "Observe validated work directly when no separate operationalization record is needed.",
  ),
  transition(
    "institutionalizing",
    "monitoring",
    ["institutionalizing stage result", "artifact reference"],
    "Observe recurrence, drift, adoption, or feedback after operationalization.",
  ),
  transition(
    "institutionalizing",
    "verifying",
    [
      "institutionalizing stage result",
      "operationalizing evidence",
      "artifact reference",
    ],
    "Validate an operational guard, release note, documentation update, or process change.",
  ),
  transition(
    "monitoring",
    "diagnosing",
    ["new linked signal", "recurrence evidence"],
    "Restart understanding when observation surfaces recurrence, drift, or new feedback.",
  ),
  transition(
    "monitoring",
    "verifying",
    ["evidence reference"],
    "Validate monitoring evidence or adoption feedback without restarting implementation work.",
  ),
];

const WORKFLOW_PROFILES: Record<WorkflowProfile, WorkflowProfileDefinition> = {
  "loop.standard": {
    profile: "loop.standard",
    name: "Standard Loop Guidance",
    purpose:
      "Neutral loop guidance for durable intake, understanding, change, validation, operationalization, and observation.",
    recommended_path: [
      "triaging",
      "diagnosing",
      "shaping",
      "fixing_or_codifying",
      "verifying",
      "institutionalizing",
      "monitoring",
    ],
  },
  "coding.standard": {
    profile: "coding.standard",
    name: "Standard Coding Loop",
    purpose:
      "General coding loop for bugs, features, refactors, validation, operationalization, and observation.",
    recommended_path: [
      "triaging",
      "diagnosing",
      "shaping",
      "fixing_or_codifying",
      "verifying",
      "institutionalizing",
      "monitoring",
    ],
  },
  "coding.bugfix": {
    profile: "coding.bugfix",
    name: "Bug Fix Loop",
    purpose:
      "Bug and regression work where understanding can often move directly to changing before validation.",
    recommended_path: [
      "triaging",
      "diagnosing",
      "fixing_or_codifying",
      "verifying",
      "institutionalizing",
      "monitoring",
    ],
  },
  "coding.feature": {
    profile: "coding.feature",
    name: "Feature Loop",
    purpose:
      "New feature work where shaping captures goals, non-goals, acceptance criteria, and design boundaries.",
    recommended_path: [
      "triaging",
      "diagnosing",
      "shaping",
      "fixing_or_codifying",
      "verifying",
      "institutionalizing",
      "monitoring",
    ],
  },
  "coding.refactor": {
    profile: "coding.refactor",
    name: "Refactor Loop",
    purpose:
      "Refactor work where shaping records behavioral invariants, migration boundaries, and validation strategy.",
    recommended_path: [
      "triaging",
      "diagnosing",
      "shaping",
      "fixing_or_codifying",
      "verifying",
      "institutionalizing",
      "monitoring",
    ],
  },
  "coding.hotfix": {
    profile: "coding.hotfix",
    name: "Hotfix Loop",
    purpose:
      "Compressed coding loop for urgent fixes while still preserving intake, understanding, validation, and follow-up state.",
    recommended_path: [
      "triaging",
      "diagnosing",
      "fixing_or_codifying",
      "verifying",
      "monitoring",
    ],
  },
  "coding.experiment": {
    profile: "coding.experiment",
    name: "Experiment Loop",
    purpose:
      "Spike, research, or experiment work that may validate a conclusion without requiring a durable implementation stage.",
    recommended_path: ["triaging", "diagnosing", "shaping", "verifying"],
  },
};

const VALID_WORKFLOW_PROFILE_MESSAGE =
  "Unknown workflow profile. Use loop.standard, coding.standard, coding.bugfix, coding.feature, coding.refactor, coding.hotfix, or coding.experiment.";

export function parseStageOption(stage: string | undefined): ItemStage {
  if (!stage) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "stage prepare requires a lifecycle stage.",
      details: {
        required_option: "--stage",
        valid_stages: itemStageSchema.options,
      },
      suggestedCommands: [
        "openloop item show <id-or-key> --json",
        "openloop agenda list --json",
      ],
      validValues: { stages: itemStageSchema.options },
    });
  }

  const parsed = itemStageSchema.safeParse(stage);
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "Unknown lifecycle stage.",
      details: { stage, valid_stages: itemStageSchema.options },
      suggestedCommands: [
        "openloop item show <id-or-key> --json",
        "openloop agenda list --json",
      ],
      validValues: { stages: itemStageSchema.options },
    });
  }

  return parsed.data;
}

export function parseWorkflowProfile(
  profile: string | undefined,
): WorkflowProfile {
  if (!profile) {
    return DEFAULT_WORKFLOW_PROFILE;
  }

  const parsed = workflowProfileSchema.safeParse(profile);
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: VALID_WORKFLOW_PROFILE_MESSAGE,
      details: {
        workflow_profile: profile,
        valid_workflow_profiles: workflowProfileSchema.options,
      },
      suggestedCommands: [
        "openloop init --backend workspace --workflow-profile coding.standard",
        "openloop status --json",
      ],
      validValues: { workflow_profiles: workflowProfileSchema.options },
    });
  }

  return parsed.data;
}

export function normalizeWorkflowProfile(
  profile: WorkflowProfile | undefined,
): WorkflowProfile {
  return profile ?? DEFAULT_WORKFLOW_PROFILE;
}

export function stageClassForStage(stage: ItemStage): StageClass {
  return STAGE_CLASS_BY_STAGE[stage];
}

export function stageObjective(stage: ItemStage): string {
  return stageGuidance(stage).objective;
}

export function stageGuidance(stage: ItemStage): StageGuidance {
  return STAGE_GUIDANCE[stage];
}

export function workflowProfileDefinition(
  profile: WorkflowProfile | undefined,
): WorkflowProfileDefinition {
  return WORKFLOW_PROFILES[normalizeWorkflowProfile(profile)];
}

export function workflowGuidanceSummary(
  profile: WorkflowProfile | undefined,
): WorkflowGuidanceSummary {
  const definition = workflowProfileDefinition(profile);

  return {
    profile: definition.profile,
    role: "advisory",
    legality_source: "global_stage_graph",
    transition_effect: "ranks_recommendations_only",
    summary:
      "Workflow profiles rank recommendations and explain stage guidance only. Any transition allowed by the global stage graph remains available regardless of profile.",
    recommended_path: definition.recommended_path,
  };
}

export function allowedTransitionsFrom(
  stage: ItemStage,
  profile: WorkflowProfile | undefined,
): StageTransitionDefinition[] {
  const transitions = GLOBAL_STAGE_TRANSITIONS.filter(
    (transitionDefinition) => transitionDefinition.from === stage,
  );
  return rankTransitionsForProfile(stage, transitions, profile);
}

export function isTransitionAllowed(
  from: ItemStage,
  to: ItemStage,
  profile: WorkflowProfile | undefined,
): boolean {
  void profile;

  return GLOBAL_STAGE_TRANSITIONS.some(
    (transitionDefinition) =>
      transitionDefinition.from === from && transitionDefinition.to === to,
  );
}

export function transitionDefinitionFor(
  from: ItemStage,
  to: ItemStage,
  profile: WorkflowProfile | undefined,
): StageTransitionDefinition | undefined {
  return allowedTransitionsFrom(from, profile).find(
    (transitionDefinition) => transitionDefinition.to === to,
  );
}

function rankTransitionsForProfile(
  stage: ItemStage,
  transitions: StageTransitionDefinition[],
  profile: WorkflowProfile | undefined,
): StageTransitionDefinition[] {
  const recommendedPath = workflowProfileDefinition(profile).recommended_path;
  const currentIndex = recommendedPath.indexOf(stage);

  return [...transitions].sort((left, right) => {
    const leftRank = transitionGuidanceRank(
      currentIndex,
      recommendedPath.indexOf(left.to),
    );
    const rightRank = transitionGuidanceRank(
      currentIndex,
      recommendedPath.indexOf(right.to),
    );

    return leftRank - rightRank;
  });
}

function transitionGuidanceRank(
  currentIndex: number,
  targetIndex: number,
): number {
  if (currentIndex < 0) {
    return targetIndex >= 0 ? 0 : 1_000;
  }

  if (targetIndex > currentIndex) {
    return targetIndex - currentIndex;
  }

  if (targetIndex === -1) {
    return 1_000;
  }

  return 2_000 + Math.max(targetIndex, 0);
}

function transition(
  from: ItemStage,
  to: ItemStage,
  requiredEvidence: string[],
  summary: string,
): StageTransitionDefinition {
  return {
    from,
    to,
    required_evidence: requiredEvidence,
    summary,
  };
}
