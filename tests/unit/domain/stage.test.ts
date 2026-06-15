import { describe, expect, test } from "vitest";
import {
  OpenLoopError,
  type OpenLoopErrorCode,
} from "../../../src/domain/errors.js";
import {
  allowedTransitionsFrom,
  isTransitionAllowed,
  parseStageOption,
  parseWorkflowProfile,
  stageGuidance,
  stageClassForStage,
  stageObjective,
  workflowProfileDefinition,
} from "../../../src/domain/stage.js";

describe("domain stage helpers", () => {
  test("parses known stage options", () => {
    expect(parseStageOption("verifying")).toBe("verifying");
    expect(parseStageOption("shaping")).toBe("shaping");
    expect(parseWorkflowProfile(undefined)).toBe("coding.standard");
    expect(parseWorkflowProfile("loop.standard")).toBe("loop.standard");
    expect(parseWorkflowProfile("coding.refactor")).toBe("coding.refactor");
  });

  test("reports deterministic input errors for missing or unknown stages", () => {
    expectOpenLoopError(() => parseStageOption(undefined), "invalid_input", {
      required_option: "--stage",
    });
    expectOpenLoopError(() => parseStageOption("shipping"), "invalid_input", {
      stage: "shipping",
    });
    expectOpenLoopError(
      () => parseWorkflowProfile("project.custom"),
      "invalid_input",
      {
        workflow_profile: "project.custom",
      },
    );
  });

  test("returns deterministic neutral guidance for stages", () => {
    expect(stageClassForStage("shaping")).toBe("shaping");
    expect(stageObjective("triaging")).toContain(
      "signal, need, or engineering concern",
    );
    expect(stageGuidance("fixing_or_codifying").neutral_label).toBe("changing");
    expect(
      stageGuidance("verifying").optional_result_guidance.evidence_examples,
    ).toContain("review acceptance");
    expect(
      stageGuidance("verifying").optional_result_guidance
        .recommendation_examples,
    ).toContainEqual({ kind: "transition", to: "institutionalizing" });
    expect(
      stageGuidance("shaping").optional_result_guidance.extension_hints,
    ).toContain("acceptance_criteria");
  });

  test("exposes default workflow profile paths and global graph transitions", () => {
    const defaultProfile = workflowProfileDefinition(undefined);
    expect(defaultProfile.profile).toBe("coding.standard");
    expect(defaultProfile.recommended_path).toEqual([
      "triaging",
      "diagnosing",
      "shaping",
      "fixing_or_codifying",
      "verifying",
      "institutionalizing",
      "monitoring",
    ]);

    const featureProfile = workflowProfileDefinition("coding.feature");
    expect(featureProfile.recommended_path).toEqual([
      "triaging",
      "diagnosing",
      "shaping",
      "fixing_or_codifying",
      "verifying",
      "institutionalizing",
      "monitoring",
    ]);
    expect(
      allowedTransitionsFrom("diagnosing", "coding.feature").map(
        (transition) => transition.to,
      ),
    ).toEqual(["shaping", "fixing_or_codifying", "verifying"]);
  });

  test("workflow profiles rank transitions without changing legality", () => {
    expect(
      allowedTransitionsFrom("diagnosing", "coding.bugfix").map(
        (transition) => transition.to,
      ),
    ).toEqual(["fixing_or_codifying", "verifying", "shaping"]);
    expect(isTransitionAllowed("diagnosing", "shaping", "coding.bugfix")).toBe(
      true,
    );
    expect(
      allowedTransitionsFrom("verifying", "coding.hotfix").map(
        (transition) => transition.to,
      ),
    ).toEqual([
      "monitoring",
      "institutionalizing",
      "diagnosing",
      "fixing_or_codifying",
    ]);
    expect(
      allowedTransitionsFrom("fixing_or_codifying", "coding.experiment").map(
        (transition) => transition.to,
      ),
    ).toEqual(["verifying", "diagnosing"]);
  });
});

function expectOpenLoopError(
  action: () => unknown,
  code: OpenLoopErrorCode,
  details?: Record<string, unknown>,
): void {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(OpenLoopError);
    const openLoopError = error as OpenLoopError;
    expect(openLoopError.code).toBe(code);
    if (details) {
      expect(openLoopError.details).toMatchObject(details);
    }
    return;
  }

  throw new Error(`Expected OpenLoopError with code ${code}.`);
}
