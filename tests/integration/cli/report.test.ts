import { rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  expectSuccessful,
  parseJsonEnvelope,
  runOpenLoop,
  tempDir,
  writeItemFixture,
  writeSignalFixture,
} from "../../support/workbench.js";

describe("OpenLoop report CLI", () => {
  test("report open returns recovery-oriented workbench summaries", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-report",
      summary: "Report should surface this unprocessed signal.",
    });
    await expectSuccessful(
      runOpenLoop(["signal", "add", "--file", signalFile, "--json"], { cwd }),
    );
    const openItemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-report-open",
      name: "Report open item",
      summary: "Report should surface this open item.",
    });
    await expectSuccessful(
      runOpenLoop(["item", "create", "--file", openItemFile, "--json"], {
        cwd,
      }),
    );
    const blockedItemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-report-blocked",
      name: "Report blocked item",
      summary: "Report should surface this blocked item.",
    });
    await expectSuccessful(
      runOpenLoop(["item", "create", "--file", blockedItemFile, "--json"], {
        cwd,
      }),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "block",
          "loop-20260612-report-blocked",
          "--reason",
          "waiting on report evidence",
          "--json",
        ],
        { cwd },
      ),
    );
    await rm(join(cwd, ".openloop", "state", "reports"), { recursive: true });

    const report = parseJsonEnvelope(
      await runOpenLoop(["report", "open", "--json"], { cwd }),
    );
    const reportData = report.data as OpenReportData;

    expect(report.meta.command).toBe("report.open");
    expect(reportData.counts).toMatchObject({
      open_items: 1,
      blocked_items: 1,
      unprocessed_signals: 1,
      validation_blockers: 1,
    });
    expect(reportData.validation.ok).toBe(false);
    expect(reportData.validation.issues[0]?.code).toBe(
      "missing_state_directory",
    );
    expect(reportData.open_items[0]?.key).toBe("loop-20260612-report-open");
    expect(reportData.blocked_items[0]?.key).toBe(
      "loop-20260612-report-blocked",
    );
    expect(reportData.unprocessed_signals[0]?.key).toBe(
      "signal-20260612-report",
    );
    expect(reportData.latest_event?.id).toMatch(/^evt_/);
    expect(reportData.suggested_commands).toContain(
      "openloop agenda list --json",
    );

    const envReport = parseJsonEnvelope(
      await runOpenLoop(["report", "open", "--json"], {
        cwd: await tempDir(),
        env: { OPENLOOP_ROOT: cwd },
      }),
    );
    expect(envReport.meta.workbench.anchor).toBe(join(cwd, ".openloop"));
  });
});

type OpenReportData = {
  counts: {
    open_items: number;
    blocked_items: number;
    unprocessed_signals: number;
    validation_blockers: number;
  };
  validation: {
    ok: boolean;
    issues: Array<{
      code: string;
    }>;
  };
  open_items: Array<{
    key: string;
  }>;
  blocked_items: Array<{
    key: string;
  }>;
  unprocessed_signals: Array<{
    key: string;
  }>;
  latest_event: {
    id: string;
  } | null;
  suggested_commands: string[];
};
