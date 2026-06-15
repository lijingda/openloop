import { describe, expect, test } from "vitest";

import {
  expectSuccessful,
  parseJsonEnvelope,
  runOpenLoop,
  tempDir,
  writeEvidenceFixture,
  writeItemFixture,
  writeSignalFixture,
  writeStageResultFixture,
} from "../../support/workbench.js";

describe("OpenLoop input preflight checks", () => {
  test("check input validates stage result files before mutation", async () => {
    const cwd = await tempDir();
    const itemKey = "loop-20260612-check-input";

    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-check-input",
      summary: "Input checks should see the linked triaging signal.",
    });
    await expectSuccessful(
      runOpenLoop(["signal", "add", "--file", signalFile, "--json"], { cwd }),
    );
    const itemFile = await writeItemFixture(cwd, {
      key: itemKey,
      name: "Check input item",
      summary: "Input checks should validate candidate files before mutation.",
      tags: ["check-input"],
    });
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "create",
          "--from-signal",
          "signal-20260612-check-input",
          "--file",
          itemFile,
          "--json",
        ],
        { cwd },
      ),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "transition",
          itemKey,
          "--to",
          "diagnosing",
          "--reason",
          "ready to diagnose",
          "--json",
        ],
        { cwd },
      ),
    );

    const itemShow = parseJsonEnvelope(
      await runOpenLoop(["item", "show", itemKey, "--json"], { cwd }),
    );
    const itemShowData = itemShow.data as ItemShowData;
    expect(itemShowData.current_stage_work.stage).toBe("diagnosing");
    expect(itemShowData.current_stage_work.has_current_stage_result).toBe(
      false,
    );
    expect(
      itemShowData.next_actions.some((action) => action.kind === "check_input"),
    ).toBe(true);

    const agenda = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd }),
    );
    const stageWork = (agenda.data as AgendaListData).entries.find(
      (entry) => entry.kind === "stage_work" && entry.object_key === itemKey,
    );
    expect(stageWork?.next_actions[0]?.kind).toBe("inspect");

    const agendaShow = parseJsonEnvelope(
      await runOpenLoop(["agenda", "show", stageWork?.id ?? "", "--json"], {
        cwd,
      }),
    );
    const agendaShowData = agendaShow.data as AgendaShowData;
    expect(agendaShowData.referenced_state.current_stage_work.stage).toBe(
      "diagnosing",
    );
    expect(
      agendaShowData.referenced_state.allowed_next_transitions.some(
        (transition) => transition.to === "shaping",
      ),
    ).toBe(true);
    expect(
      agendaShowData.next_actions.some(
        (action) => action.kind === "show_contract",
      ),
    ).toBe(true);

    const mismatchFile = await writeStageResultFixture(cwd, {
      schema_version: 1,
      stage: "triaging",
      outcome: "completed",
      summary: "This result is for the wrong stage.",
      recommendations: [{ kind: "none" }],
    });
    const mismatch = parseJsonEnvelope(
      await runOpenLoop(
        [
          "check",
          "input",
          "stage-result",
          itemKey,
          "--file",
          mismatchFile,
          "--json",
        ],
        { cwd },
      ),
    );
    const mismatchData = mismatch.data as InputCheckData;
    expect(mismatchData.schema_valid).toBe(true);
    expect(mismatchData.contextual_valid).toBe(false);
    expect(mismatchData.would_be_accepted).toBe(false);
    expect(mismatchData.accepted_contract.minimal_accepted_object.stage).toBe(
      "diagnosing",
    );
    expect(mismatchData.issues.map((issue) => issue.code)).toContain(
      "stage_mismatch",
    );

    const validFile = await writeStageResultFixture(cwd, {
      schema_version: 1,
      stage: "diagnosing",
      outcome: "completed",
      summary: "Diagnosis is complete enough to shape the work.",
      recommendations: [{ kind: "transition", to: "shaping" }],
    });
    const valid = parseJsonEnvelope(
      await runOpenLoop(
        [
          "check",
          "input",
          "stage-result",
          itemKey,
          "--file",
          validFile,
          "--json",
        ],
        { cwd },
      ),
    );
    const validData = valid.data as InputCheckData;
    expect(validData.valid).toBe(true);
    expect(validData.would_be_accepted).toBe(true);
    expect(
      validData.next_actions.some(
        (action) => action.kind === "submit_stage_result",
      ),
    ).toBe(true);
  });

  test("check input reports duplicate keys and closed item conflicts", async () => {
    const cwd = await tempDir();
    const itemKey = "loop-20260612-check-conflict";

    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const itemFile = await writeItemFixture(cwd, {
      key: itemKey,
      name: "Check conflict item",
      summary: "Input checks should report context conflicts.",
    });
    await expectSuccessful(
      runOpenLoop(["item", "create", "--file", itemFile, "--json"], { cwd }),
    );

    const duplicate = parseJsonEnvelope(
      await runOpenLoop(
        ["check", "input", "item", "--file", itemFile, "--json"],
        {
          cwd,
        },
      ),
    );
    const duplicateData = duplicate.data as InputCheckData;
    expect(duplicateData.schema_valid).toBe(true);
    expect(duplicateData.would_be_accepted).toBe(false);
    expect(duplicateData.issues.map((issue) => issue.code)).toContain(
      "duplicate_key",
    );

    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "close",
          itemKey,
          "--disposition",
          "resolved",
          "--reason",
          "done",
          "--json",
        ],
        { cwd },
      ),
    );
    const evidenceFile = await writeEvidenceFixture(cwd, {
      schema_version: 1,
      key: "evidence-20260612-closed-item",
      kind: "note",
      summary: "Closed items should reject new evidence.",
    });
    const closedEvidence = parseJsonEnvelope(
      await runOpenLoop(
        [
          "check",
          "input",
          "evidence",
          itemKey,
          "--file",
          evidenceFile,
          "--json",
        ],
        { cwd },
      ),
    );
    const closedEvidenceData = closedEvidence.data as InputCheckData;
    expect(closedEvidenceData.schema_valid).toBe(true);
    expect(closedEvidenceData.contextual_valid).toBe(false);
    expect(closedEvidenceData.issues.map((issue) => issue.code)).toContain(
      "item_closed",
    );
  });
});

type NextAction = {
  kind: string;
};

type ItemShowData = {
  current_stage_work: {
    stage: string;
    has_current_stage_result: boolean;
  };
  next_actions: NextAction[];
};

type AgendaListData = {
  entries: Array<{
    id: string;
    kind: string;
    object_key: string | null;
    next_actions: NextAction[];
  }>;
};

type AgendaShowData = {
  referenced_state: {
    current_stage_work: {
      stage: string;
    };
    allowed_next_transitions: Array<{
      to: string;
    }>;
  };
  next_actions: NextAction[];
};

type InputCheckData = {
  schema_valid: boolean;
  contextual_valid: boolean;
  valid: boolean;
  would_be_accepted: boolean;
  accepted_contract: {
    minimal_accepted_object: Record<string, unknown>;
  };
  issues: Array<{
    code: string;
  }>;
  next_actions: NextAction[];
};
