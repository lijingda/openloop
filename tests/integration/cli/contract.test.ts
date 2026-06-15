import { describe, expect, test } from "vitest";

import {
  parseJsonEnvelope,
  runOpenLoop,
  tempDir,
  type JsonEnvelope,
} from "../../support/workbench.js";

describe("OpenLoop input contracts", () => {
  test("contract show returns a minimal stage result input contract", async () => {
    const cwd = await tempDir();
    const envelope = parseJsonEnvelope(
      await runOpenLoop(
        ["contract", "show", "stage-result", "--stage", "diagnosing", "--json"],
        { cwd },
      ),
    );
    const data = envelope.data as ContractShowData;

    expect(envelope.meta.command).toBe("contract.show");
    expect(data.contract.kind).toBe("stage-result");
    expect(data.contract.stage).toBe("diagnosing");
    expect(data.contract.required_fields).toEqual([
      "stage",
      "outcome",
      "summary",
    ]);
    expect(data.contract.minimal_accepted_object.stage).toBe("diagnosing");
    expect(data.contract.valid_values.outcomes).toContain("completed");
    expect(
      data.next_actions.some((action) => action.kind === "check_input"),
    ).toBe(true);
    expect(
      data.next_actions.some((action) =>
        action.missing_input.includes("id-or-key"),
      ),
    ).toBe(true);
  });

  test("contract show rejects unknown contract kinds with valid values", async () => {
    const cwd = await tempDir();
    const result = await runOpenLoop(
      ["contract", "show", "unknown", "--json"],
      { cwd },
    );
    const envelope = JSON.parse(result.stdout) as JsonEnvelope;

    expect(result.status).toBe(1);
    expect(envelope.ok).toBe(false);
    expect(envelope.error?.code).toBe("invalid_input");
    expect(envelope.error?.valid_values.contracts).toContain("stage-result");
    expect(envelope.error?.suggested_commands).toContain(
      "openloop contract show stage-result --json",
    );
  });
});

type NextAction = {
  kind: string;
  missing_input: string[];
};

type ContractShowData = {
  contract: {
    kind: string;
    stage: string | null;
    required_fields: string[];
    minimal_accepted_object: Record<string, unknown>;
    valid_values: Record<string, unknown[]>;
  };
  next_actions: NextAction[];
};
