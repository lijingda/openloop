import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  expectSuccessful,
  parseJsonEnvelope,
  readPortablePackageRecords,
  requireAgendaEntry,
  runOpenLoop,
  tempDir,
  overwriteProjectFromExport,
  writeEvidenceFixture,
  writeItemFixture,
  writeSignalFixture,
  writeStageResultFixture,
} from "../support/workbench.js";

describe("portable handoff e2e", () => {
  test("exports a code-project workbench and recovers it in another checkout", async () => {
    const source = await tempDir();
    const destination = await tempDir();

    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd: source }),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "signal",
          "add",
          "--file",
          await writeSignalFixture(source, {
            key: "signal-20260615-handoff-ci-failure",
            summary: "CI failure should survive a portable handoff.",
            source: {
              kind: "ci",
              ref: "github-actions/handoff/456",
            },
            metadata: {
              repository: "example/handoff-service",
            },
          }),
          "--idempotency-key",
          "handoff-signal-001",
          "--json",
        ],
        { cwd: source },
      ),
    );
    const itemCreate = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "create",
          "--from-signal",
          "signal-20260615-handoff-ci-failure",
          "--file",
          await writeItemFixture(source, {
            key: "loop-20260615-handoff-ci-failure",
            name: "Handoff CI failure",
            summary: "A code-project handoff should preserve the loop item.",
            tags: ["handoff", "ci"],
          }),
          "--idempotency-key",
          "handoff-item-001",
          "--json",
        ],
        { cwd: source },
      ),
    );
    const itemCreateData = itemCreate.data as ItemCreateData;

    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "transition",
          itemCreateData.item.key,
          "--to",
          "diagnosing",
          "--reason",
          "handoff includes current diagnosis context",
          "--json",
        ],
        { cwd: source },
      ),
    );
    const evidenceAdd = parseJsonEnvelope(
      await runOpenLoop(
        [
          "evidence",
          "add",
          itemCreateData.item.key,
          "--file",
          await writeEvidenceFixture(source, {
            key: "evidence-20260615-handoff-failing-command",
            kind: "command",
            summary: "npm test -- handoff fails before handoff.",
            status: "failed",
            ref: {
              type: "inline",
            },
            metadata: {
              command: "npm test -- handoff",
              exit_code: 1,
            },
          }),
          "--idempotency-key",
          "handoff-evidence-001",
          "--json",
        ],
        { cwd: source },
      ),
    );
    const evidenceAddData = evidenceAdd.data as EvidenceAddData;

    const stageResult = parseJsonEnvelope(
      await runOpenLoop(
        [
          "stage",
          "result",
          "submit",
          itemCreateData.item.key,
          "--file",
          await writeStageResultFixture(source, {
            stage: "diagnosing",
            outcome: "completed",
            summary: "Handoff recipient should continue by codifying the fix.",
            evidence: [{ key: evidenceAddData.evidence.key }],
            recommendations: [
              {
                kind: "transition",
                to: "fixing_or_codifying",
              },
            ],
          }),
          "--idempotency-key",
          "handoff-stage-result-001",
          "--json",
        ],
        { cwd: source },
      ),
    );
    const stageResultData = stageResult.data as StageResultSubmitData;

    const exportPath = join(source, "handoff.openloop.jsonl");
    await expectSuccessful(
      runOpenLoop(["export", "--out", exportPath, "--json"], { cwd: source }),
    );
    const packageRecords = await readPortablePackageRecords(exportPath);

    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd: destination }),
    );
    await overwriteProjectFromExport(destination, packageRecords);

    const dryRun = parseJsonEnvelope(
      await runOpenLoop(
        ["import", "--file", exportPath, "--dry-run", "--json"],
        { cwd: destination },
      ),
    );
    expect((dryRun.data as ImportData).importable).toBe(true);

    const imported = parseJsonEnvelope(
      await runOpenLoop(["import", "--file", exportPath, "--json"], {
        cwd: destination,
      }),
    );
    expect((imported.data as ImportData).imported).toBe(true);

    const status = parseJsonEnvelope(
      await runOpenLoop(["status", "--json"], { cwd: destination }),
    );
    expect((status.data as StatusData).counts.open_items).toBe(1);
    expect((status.data as StatusData).counts.unprocessed_signals).toBe(0);

    const agenda = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd: destination }),
    );
    const agendaData = agenda.data as AgendaListData;
    const stageReady = requireAgendaEntry(
      agendaData,
      "stage_ready",
      itemCreateData.item.key,
    );
    expect(stageReady.suggested_commands).toContain(
      `openloop item transition ${itemCreateData.item.key} --to fixing_or_codifying --reason <reason>`,
    );

    const agendaShow = parseJsonEnvelope(
      await runOpenLoop(["agenda", "show", stageReady.id, "--json"], {
        cwd: destination,
      }),
    );
    expect(
      (agendaShow.data as AgendaShowData).referenced_state.latest_stage_result
        ?.id,
    ).toBe(stageResultData.stage_result.id);

    const itemShow = parseJsonEnvelope(
      await runOpenLoop(["item", "show", itemCreateData.item.key, "--json"], {
        cwd: destination,
      }),
    );
    const itemShowData = itemShow.data as ItemShowData;
    expect(itemShowData.linked_signals[0]?.key).toBe(
      "signal-20260615-handoff-ci-failure",
    );
    expect(itemShowData.evidence[0]?.key).toBe(evidenceAddData.evidence.key);
    expect(itemShowData.latest_stage_result?.id).toBe(
      stageResultData.stage_result.id,
    );

    const report = parseJsonEnvelope(
      await runOpenLoop(["report", "open", "--json"], { cwd: destination }),
    );
    const reportData = report.data as ReportData;
    expect(reportData.open_items[0]?.key).toBe(itemCreateData.item.key);
    expect(reportData.open_items[0]?.latest_stage_result?.id).toBe(
      stageResultData.stage_result.id,
    );
  });
});

type ItemCreateData = {
  item: {
    key: string;
  };
};

type EvidenceAddData = {
  evidence: {
    key: string;
  };
};

type StageResultSummary = {
  id: string;
};

type StageResultSubmitData = {
  stage_result: StageResultSummary;
};

type ImportData = {
  importable?: boolean;
  imported?: boolean;
};

type StatusData = {
  counts: {
    open_items: number;
    unprocessed_signals: number;
  };
};

type AgendaListData = {
  entries: Array<{
    id: string;
    kind: string;
    object_key: string | null;
    suggested_commands: string[];
  }>;
};

type AgendaShowData = {
  referenced_state: {
    latest_stage_result?: StageResultSummary | null;
  };
};

type ItemShowData = {
  linked_signals: Array<{
    key: string;
  }>;
  evidence: Array<{
    key: string;
  }>;
  latest_stage_result: StageResultSummary | null;
};

type ReportData = {
  open_items: Array<{
    key: string;
    latest_stage_result?: StageResultSummary | null;
  }>;
};
