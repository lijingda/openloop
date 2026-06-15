import { describe, expect, test } from "vitest";

import {
  stageResultInputSchema,
  stageResultProjectionSchema,
} from "../../../../src/domain/schemas/stage_result.js";

describe("stage result schemas", () => {
  test("accepts generic inputs with project details under extension surfaces", () => {
    expect(
      stageResultInputSchema.parse({
        schema_version: 1,
        stage: "diagnosing",
        outcome: "completed",
        summary: "Diagnosis recorded without teaching the CLI code semantics.",
        evidence: [
          {
            key: "evidence-failing-test",
            kind: "command",
          },
        ],
        artifacts: [
          {
            key: "artifact-repro-case",
            kind: "file",
          },
        ],
        recommendations: [
          {
            kind: "transition",
            to: "fixing_or_codifying",
            source: "external-agent",
          },
        ],
        extensions: {
          repository: "example/service",
          failing_command: "npm test -- profile",
        },
      }),
    ).toMatchObject({
      stage: "diagnosing",
      recommendations: [
        {
          kind: "transition",
          to: "fixing_or_codifying",
          source: "external-agent",
        },
      ],
      extensions: {
        repository: "example/service",
      },
    });
  });

  test("rejects project-specific top-level input fields", () => {
    const result = stageResultInputSchema.safeParse({
      stage: "verifying",
      outcome: "completed",
      summary: "Verification passed.",
      test_command: "npm test",
    });

    expect(result.success).toBe(false);
    expect(result.success ? [] : result.error.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "unrecognized_keys",
          keys: ["test_command"],
        }),
      ]),
    );
  });

  test("requires transition recommendations to name a target stage", () => {
    const result = stageResultInputSchema.safeParse({
      stage: "diagnosing",
      outcome: "completed",
      summary: "Diagnosis completed.",
      recommendations: [
        {
          kind: "transition",
        },
      ],
    });

    expect(result.success).toBe(false);
    expect(result.success ? [] : result.error.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          message: "transition recommendations require a target stage.",
          path: ["recommendations", 0, "to"],
        }),
      ]),
    );
  });

  test("projection keeps generic required collections and stable item linkage", () => {
    expect(
      stageResultProjectionSchema.parse({
        schema_version: 1,
        id: "sr_01ARZ3NDEKTSV4RRFFQ69G5FAV",
        item_id: "item_01ARZ3NDEKTSV4RRFFQ69G5FAV",
        item_key: "loop-20260615-profile-regression",
        stage: "verifying",
        outcome: "completed",
        summary: "External verification evidence was recorded.",
        evidence: [],
        artifacts: [],
        blockers: [],
        recommendations: [],
        extensions: {},
        created_at: "2026-06-15T00:00:00.000Z",
        last_event_id: "evt_01ARZ3NDEKTSV4RRFFQ69G5FAV",
        revision: 1,
      }),
    ).toMatchObject({
      item_key: "loop-20260615-profile-regression",
      evidence: [],
      artifacts: [],
      recommendations: [],
    });
  });
});
