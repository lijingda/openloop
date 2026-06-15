import { describe, expect, test } from "vitest";
import { OpenLoopError } from "../../../src/domain/errors.js";
import {
  failureEnvelope,
  JSON_SCHEMA_VERSION,
  successEnvelope,
  type WorkbenchMeta,
} from "../../../src/domain/response.js";

const workbench: WorkbenchMeta = {
  project_id: "proj_test",
  backend: "workspace",
  anchor: "/repo/.openloop",
  state_root: "/repo/.openloop/state",
};

describe("domain JSON response envelopes", () => {
  test("builds success envelopes with stable metadata and default warnings", () => {
    expect(
      successEnvelope({
        command: "signal.add",
        data: { signal: { key: "signal-test" } },
        workbench,
        eventId: "evt_test",
        idempotencyKey: "retry-001",
        idempotentReplay: false,
      }),
    ).toEqual({
      ok: true,
      data: { signal: { key: "signal-test" } },
      meta: {
        schema_version: JSON_SCHEMA_VERSION,
        command: "signal.add",
        workbench,
        event_id: "evt_test",
        idempotency_key: "retry-001",
        idempotent_replay: false,
      },
      warnings: [],
    });
  });

  test("omits optional success metadata when it is absent", () => {
    expect(
      successEnvelope({
        command: "status",
        data: { initialized: true },
      }),
    ).toEqual({
      ok: true,
      data: { initialized: true },
      meta: {
        schema_version: JSON_SCHEMA_VERSION,
        command: "status",
      },
      warnings: [],
    });
  });

  test("fills next actions beside suggested commands in success data", () => {
    const envelope = successEnvelope({
      command: "status",
      data: {
        suggested_commands: ["openloop agenda list --json"],
        nested: [
          {
            suggested_commands: ["openloop item show <id-or-key> --json"],
          },
        ],
      },
    });

    expect(envelope.data.next_actions).toEqual([
      {
        kind: "list",
        label: "List agenda entries",
        command: "openloop agenda list --json",
        safe: true,
        requires_decision: false,
        missing_input: [],
      },
    ]);
    expect(envelope.data.nested[0]?.next_actions).toEqual([
      {
        kind: "inspect",
        label: "Inspect loop item",
        command: "openloop item show <id-or-key> --json",
        safe: true,
        requires_decision: false,
        missing_input: ["id-or-key"],
      },
    ]);
  });

  test("builds failure envelopes from OpenLoopError details and candidates", () => {
    const error = new OpenLoopError({
      code: "ambiguous_selector",
      message: "Multiple items matched selector.",
      details: { selector: "reply drift" },
      candidates: [{ key: "loop-a" }, { key: "loop-b" }],
      suggestedCommands: [
        'openloop item search "reply drift" --json',
        "openloop item show <exact-id-or-key> --json",
      ],
      validValues: {
        selectors: ["id", "key"],
      },
    });

    expect(
      failureEnvelope({
        command: "item.show",
        error,
        workbench,
        warnings: [{ code: "partial_candidates" }],
      }),
    ).toEqual({
      ok: false,
      error: {
        code: "ambiguous_selector",
        message: "Multiple items matched selector.",
        details: { selector: "reply drift" },
        candidates: [{ key: "loop-a" }, { key: "loop-b" }],
        suggested_commands: [
          'openloop item search "reply drift" --json',
          "openloop item show <exact-id-or-key> --json",
        ],
        valid_values: {
          selectors: ["id", "key"],
        },
      },
      meta: {
        schema_version: JSON_SCHEMA_VERSION,
        command: "item.show",
        workbench,
      },
      warnings: [{ code: "partial_candidates" }],
    });
  });

  test("includes default empty recovery fields on failure envelopes", () => {
    const error = new OpenLoopError({
      code: "invalid_input",
      message: "Missing input.",
    });

    expect(
      failureEnvelope({
        command: "item.transition",
        error,
      }).error,
    ).toEqual({
      code: "invalid_input",
      message: "Missing input.",
      details: {},
      candidates: [],
      suggested_commands: [],
      valid_values: {},
    });
  });
});
