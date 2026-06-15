import { rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  expectSuccessful,
  issueCodes,
  parseJsonEnvelope,
  requireAgendaEntry,
  runOpenLoop,
  tempDir,
  writeItemFixture,
  writeSignalFixture,
} from "../support/workbench.js";

describe("validation-first recovery e2e", () => {
  test("surfaces validation blockers before normal work and keeps them inspectable", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "signal",
          "add",
          "--file",
          await writeSignalFixture(cwd, {
            key: "signal-20260615-validation-first",
            summary: "A normal signal should wait behind unsafe state.",
            source: {
              kind: "monitor",
              ref: "monitors/validation-first.json",
            },
          }),
          "--json",
        ],
        { cwd },
      ),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "create",
          "--file",
          await writeItemFixture(cwd, {
            key: "loop-20260615-validation-first",
            name: "Validation first recovery",
            summary: "A normal open item should not hide validation blockers.",
          }),
          "--json",
        ],
        { cwd },
      ),
    );

    await rm(join(cwd, ".openloop", "state", "reports"), {
      recursive: true,
    });

    const validation = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "all", "--json"], { cwd }),
    );
    expect((validation.data as { valid: boolean }).valid).toBe(false);
    expect(issueCodes(validation)).toContain("missing_state_directory");

    const agenda = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd }),
    );
    const agendaData = agenda.data as AgendaListData;
    expect(agendaData.entries[0]?.kind).toBe("validation_blocker");
    expect(agendaData.entries[0]?.reason_code).toBe("missing_state_directory");
    expect(agendaData.entries.map((entry) => entry.kind)).toEqual(
      expect.arrayContaining([
        "validation_blocker",
        "unprocessed_signal",
        "stage_work",
      ]),
    );

    const blocker = requireAgendaEntry(agendaData, "validation_blocker");
    const blockerShow = parseJsonEnvelope(
      await runOpenLoop(["agenda", "show", blocker.id, "--json"], { cwd }),
    );
    const blockerShowData = blockerShow.data as AgendaShowData;
    expect(blockerShowData.object_summary.type).toBe("workbench");
    expect(blockerShowData.object_summary.issue_code).toBe(
      "missing_state_directory",
    );
    expect(blockerShowData.referenced_state.validation_issue?.code).toBe(
      "missing_state_directory",
    );
    expect(blockerShowData.suggested_commands).toContain(
      "openloop validate --check all --json",
    );
  });
});

type AgendaListData = {
  entries: Array<{
    id: string;
    kind: string;
    reason_code: string;
    object_key: string | null;
  }>;
};

type AgendaShowData = {
  object_summary: {
    type: string;
    issue_code?: string;
  };
  referenced_state: {
    validation_issue?: {
      code: string;
    };
  };
  suggested_commands: string[];
};
