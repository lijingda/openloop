import { describe, expect, test } from "vitest";
import {
  OpenLoopError,
  type OpenLoopErrorCode,
} from "../../../src/domain/errors.js";
import {
  assertCanBlock,
  assertCanClose,
  assertCanReopen,
  assertCanTransitionStage,
  assertReason,
  parseCloseDisposition,
  parseItemStage,
} from "../../../src/domain/lifecycle.js";
import type { ItemProjection } from "../../../src/domain/schemas/item.js";

describe("domain lifecycle rules", () => {
  test("parses known stages and close dispositions", () => {
    expect(parseItemStage("diagnosing")).toBe("diagnosing");
    expect(parseCloseDisposition("resolved")).toBe("resolved");
  });

  test("reports deterministic input errors for missing or unknown lifecycle options", () => {
    expectOpenLoopError(() => parseItemStage(undefined), "invalid_input", {
      required_option: "--to",
    });
    expectOpenLoopError(() => parseItemStage("unknown"), "invalid_input", {
      stage: "unknown",
    });
    expectOpenLoopError(
      () => parseCloseDisposition(undefined),
      "invalid_input",
      {
        required_option: "--disposition",
      },
    );
    expectOpenLoopError(() => parseCloseDisposition("done"), "invalid_input", {
      disposition: "done",
    });
  });

  test("requires non-empty mutation reasons and returns the trimmed reason", () => {
    expect(assertReason("  diagnosis recorded  ", "item transition")).toBe(
      "diagnosis recorded",
    );
    expectOpenLoopError(
      () => assertReason("  ", "item transition"),
      "invalid_input",
      {
        required_option: "--reason",
      },
    );
  });

  test("allows only graph-approved stage transitions for open items", () => {
    expect(() =>
      assertCanTransitionStage(item({ stage: "triaging" }), "diagnosing"),
    ).not.toThrow();
    expect(() =>
      assertCanTransitionStage(item({ stage: "diagnosing" }), "verifying"),
    ).not.toThrow();
    expect(() =>
      assertCanTransitionStage(item({ stage: "diagnosing" }), "shaping"),
    ).not.toThrow();
    expect(() =>
      assertCanTransitionStage(
        item({ stage: "shaping" }),
        "fixing_or_codifying",
      ),
    ).not.toThrow();
    expect(() =>
      assertCanTransitionStage(item({ stage: "monitoring" }), "diagnosing"),
    ).not.toThrow();

    const invalid = expectOpenLoopError(
      () => assertCanTransitionStage(item({ stage: "triaging" }), "verifying"),
      "invalid_transition",
    );
    expect(invalid.details).toMatchObject({
      item_key: "loop-test",
      from: "triaging",
      to: "verifying",
    });
  });

  test("rejects stage transitions for blocked or closed items", () => {
    expectOpenLoopError(
      () =>
        assertCanTransitionStage(
          item({ stage: "triaging", status: "blocked" }),
          "diagnosing",
        ),
      "status_conflict",
      { status: "blocked" },
    );
    expectOpenLoopError(
      () =>
        assertCanTransitionStage(
          item({ stage: "triaging", status: "closed" }),
          "diagnosing",
        ),
      "status_conflict",
      { status: "closed" },
    );
  });

  test("enforces status guards for block, reopen, and close", () => {
    expect(() => assertCanBlock(item({ status: "open" }))).not.toThrow();
    expectOpenLoopError(
      () => assertCanBlock(item({ status: "blocked" })),
      "status_conflict",
      {
        status: "blocked",
      },
    );

    expect(() => assertCanReopen(item({ status: "blocked" }))).not.toThrow();
    expect(() => assertCanReopen(item({ status: "closed" }))).not.toThrow();
    expectOpenLoopError(
      () => assertCanReopen(item({ status: "open" })),
      "status_conflict",
      {
        status: "open",
      },
    );

    expect(() => assertCanClose(item({ status: "open" }))).not.toThrow();
    expect(() => assertCanClose(item({ status: "blocked" }))).not.toThrow();
    expectOpenLoopError(
      () => assertCanClose(item({ status: "closed" })),
      "status_conflict",
      {
        status: "closed",
      },
    );
  });
});

function item(overrides: Partial<ItemProjection> = {}): ItemProjection {
  return {
    schema_version: 1,
    id: "item_test",
    key: "loop-test",
    name: "Loop test",
    summary: "A loop item for lifecycle unit tests.",
    tags: [],
    stage: "triaging",
    status: "open",
    blockers: [],
    linked_signal_ids: [],
    created_at: "2026-06-15T00:00:00.000Z",
    updated_at: "2026-06-15T00:00:00.000Z",
    last_event_id: "evt_test",
    revision: 1,
    ...overrides,
  };
}

function expectOpenLoopError(
  action: () => unknown,
  code: OpenLoopErrorCode,
  details?: Record<string, unknown>,
): OpenLoopError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(OpenLoopError);
    const openLoopError = error as OpenLoopError;
    expect(openLoopError.code).toBe(code);
    if (details) {
      expect(openLoopError.details).toMatchObject(details);
    }
    return openLoopError;
  }

  throw new Error(`Expected OpenLoopError with code ${code}.`);
}
