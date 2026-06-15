import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  expectSuccessful,
  isRecord,
  parseJsonEnvelope,
  readEvents,
  requireAgendaEntry,
  runOpenLoop,
  snapshotProjectionFiles,
  tempDir,
  writeArtifactFixture,
  writeEvidenceFixture,
  writeItemFixture,
  writeSignalFixture,
  writeStageResultFixture,
  type JsonEnvelope,
} from "../../support/workbench.js";

describe("OpenLoop agenda CLI", () => {
  test("agenda list is empty for a fresh valid workbench", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );

    const agenda = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd }),
    );
    const agendaData = agenda.data as AgendaListData;

    expect(agenda.meta.command).toBe("agenda.list");
    expect(agendaData.entries).toEqual([]);
    expect(agendaData.included_background).toBe(false);
    expect(agendaData.ordering).toEqual([
      "kind_rank",
      "updated_at_desc",
      "id_asc",
    ]);
  });

  test("agenda list returns actionable entries by default and background entries on request", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-agenda",
      summary: "Agenda should surface this unprocessed signal.",
    });
    await expectSuccessful(
      runOpenLoop(["signal", "add", "--file", signalFile, "--json"], { cwd }),
    );
    const openItemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-agenda-open",
      name: "Agenda open item",
      summary: "Agenda should surface this open item.",
    });
    await expectSuccessful(
      runOpenLoop(["item", "create", "--file", openItemFile, "--json"], {
        cwd,
      }),
    );
    const blockedItemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-agenda-blocked",
      name: "Agenda blocked item",
      summary: "Agenda should surface this blocked item.",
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
          "loop-20260612-agenda-blocked",
          "--reason",
          "waiting on owner",
          "--json",
        ],
        { cwd },
      ),
    );

    const agenda = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd }),
    );
    const agendaData = agenda.data as AgendaListData;

    expect(agendaData.entries.map((entry) => entry.kind)).toEqual([
      "unprocessed_signal",
      "blocked_item",
      "stage_work",
    ]);
    expect(agendaData.entries.every((entry) => entry.actionable)).toBe(true);
    expect(agendaData.entries[0]?.object_key).toBe("signal-20260612-agenda");
    expect(agendaData.entries[1]?.object_key).toBe(
      "loop-20260612-agenda-blocked",
    );
    expect(agendaData.entries[2]?.object_key).toBe("loop-20260612-agenda-open");
    expect(
      agendaData.entries.every((entry) => entry.id.startsWith("agenda_")),
    ).toBe(true);
    expect(agendaData.entries[0]?.suggested_commands[0]).toContain(
      "agenda show",
    );
    expect(agendaData.entries[0]?.suggested_commands).toContain(
      "openloop signal show signal-20260612-agenda --json",
    );
    expect(agendaData.entries[1]?.suggested_commands).toContain(
      "openloop item reopen loop-20260612-agenda-blocked --reason <reason>",
    );
    expect(agendaData.entries[2]?.suggested_commands).toContain(
      "openloop stage prepare loop-20260612-agenda-open --stage triaging --out context-pack.md",
    );

    const withBackground = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--include-background", "--json"], {
        cwd,
      }),
    );
    const backgroundData = withBackground.data as AgendaListData;
    expect(backgroundData.included_background).toBe(true);
    expect(
      backgroundData.entries.some(
        (entry) =>
          entry.kind === "open_item" &&
          entry.actionable === false &&
          entry.object_key === "loop-20260612-agenda-open",
      ),
    ).toBe(true);

    const kindFilteredBackground = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--kind", "open_item", "--json"], {
        cwd,
      }),
    );
    const kindBackgroundData = kindFilteredBackground.data as AgendaListData;
    expect(kindBackgroundData.included_background).toBe(true);
    expect(kindBackgroundData.entries.map((entry) => entry.kind)).toEqual([
      "open_item",
    ]);
  });

  test("agenda list supports kind and stage filters", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-filter",
      summary: "Agenda kind filter should surface this signal only.",
    });
    await expectSuccessful(
      runOpenLoop(["signal", "add", "--file", signalFile, "--json"], { cwd }),
    );
    const diagnosingItemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-filter-diagnosing",
      name: "Diagnosing agenda item",
      summary: "Agenda stage filter should surface this item.",
    });
    const diagnosingSignalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-filter-diagnosing",
      summary: "Diagnosing agenda item was triaged from this signal.",
    });
    await expectSuccessful(
      runOpenLoop(["signal", "add", "--file", diagnosingSignalFile, "--json"], {
        cwd,
      }),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "create",
          "--from-signal",
          "signal-20260612-filter-diagnosing",
          "--file",
          diagnosingItemFile,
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
          "loop-20260612-filter-diagnosing",
          "--to",
          "diagnosing",
          "--reason",
          "triaged for diagnosis",
          "--json",
        ],
        { cwd },
      ),
    );
    const triagingItemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-filter-triaging",
      name: "Triaging agenda item",
      summary: "Agenda stage filter should hide this item.",
    });
    await expectSuccessful(
      runOpenLoop(["item", "create", "--file", triagingItemFile, "--json"], {
        cwd,
      }),
    );

    const kindFiltered = parseJsonEnvelope(
      await runOpenLoop(
        ["agenda", "list", "--kind", "unprocessed_signal", "--json"],
        { cwd },
      ),
    );
    const kindData = kindFiltered.data as AgendaListData;
    expect(kindData.entries).toHaveLength(1);
    expect(kindData.entries[0]?.kind).toBe("unprocessed_signal");

    const stageFiltered = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--stage", "diagnosing", "--json"], {
        cwd,
      }),
    );
    const stageData = stageFiltered.data as AgendaListData;
    expect(stageData.entries.map((entry) => entry.kind)).toEqual([
      "unprocessed_signal",
      "stage_work",
    ]);
    expect(
      stageData.entries.find((entry) => entry.kind === "stage_work")?.stage,
    ).toBe("diagnosing");

    const invalidKind = await runOpenLoop(
      ["agenda", "list", "--kind", "unknown_kind", "--json"],
      { cwd },
    );
    const invalidKindEnvelope = JSON.parse(invalidKind.stdout) as JsonEnvelope;
    expect(invalidKind.status).not.toBe(0);
    expect(invalidKindEnvelope.error?.code).toBe("invalid_input");

    const invalidStage = await runOpenLoop(
      ["agenda", "list", "--stage", "unknown_stage", "--json"],
      { cwd },
    );
    const invalidStageEnvelope = JSON.parse(
      invalidStage.stdout,
    ) as JsonEnvelope;
    expect(invalidStage.status).not.toBe(0);
    expect(invalidStageEnvelope.error?.code).toBe("invalid_input");
  });

  test("agenda list surfaces inspectable validation blockers first", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const itemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-validation-blocker",
      name: "Validation blocker companion",
      summary: "Open item should sort after validation blockers.",
    });
    await expectSuccessful(
      runOpenLoop(["item", "create", "--file", itemFile, "--json"], { cwd }),
    );

    await rm(join(cwd, ".openloop", "state", "reports"), { recursive: true });

    const agenda = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--include-background", "--json"], {
        cwd,
      }),
    );
    const agendaData = agenda.data as AgendaListData;

    expect(agendaData.entries[0]?.kind).toBe("validation_blocker");
    expect(agendaData.entries[0]?.reason_code).toBe("missing_state_directory");
    expect(agendaData.entries[0]?.suggested_commands[0]).toContain(
      "agenda show",
    );
    expect(agendaData.entries[0]?.suggested_commands).toContain(
      "openloop validate --check all --json",
    );
    expect(
      agendaData.entries.some((entry) => entry.kind === "stage_work"),
    ).toBe(true);
  });

  test("agenda show expands recovery state for every current entry kind without mutating state", async () => {
    const cwd = await tempDir();
    const runnerCwd = await tempDir();
    const wrongRoot = await tempDir();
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
            key: "signal-20260612-agenda-show-unprocessed",
            summary: "Agenda show should expand this signal.",
            source: {
              kind: "report",
              ref: "reports/agenda-show.json",
            },
            dedupe_key: "agenda-show:unprocessed",
          }),
          "--json",
        ],
        { cwd },
      ),
    );

    await expectSuccessful(
      runOpenLoop(
        [
          "signal",
          "add",
          "--file",
          await writeSignalFixture(cwd, {
            key: "signal-20260612-agenda-show-linked",
            summary: "Agenda show should include linked signal state.",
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
            key: "loop-20260612-agenda-show-blocked",
            name: "Agenda show blocked item",
            summary: "Agenda show should expand blocker recovery state.",
          }),
          "--json",
        ],
        { cwd },
      ),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "signal",
          "link",
          "signal-20260612-agenda-show-linked",
          "--item",
          "loop-20260612-agenda-show-blocked",
          "--reason",
          "triaged into blocked item",
          "--json",
        ],
        { cwd },
      ),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "block",
          "loop-20260612-agenda-show-blocked",
          "--reason",
          "waiting on owner",
          "--json",
        ],
        { cwd },
      ),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "evidence",
          "add",
          "loop-20260612-agenda-show-blocked",
          "--file",
          await writeEvidenceFixture(cwd, {
            key: "evidence-20260612-agenda-show-blocked",
            kind: "note",
            summary: "Owner is needed before unblocking.",
            ref: {
              type: "inline",
            },
            status: "unknown",
          }),
          "--json",
        ],
        { cwd },
      ),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "artifact",
          "add",
          "loop-20260612-agenda-show-blocked",
          "--file",
          await writeArtifactFixture(cwd, {
            key: "artifact-20260612-agenda-show-blocked",
            kind: "document",
            summary: "Blocked item supporting artifact.",
            ref: {
              type: "path",
              path: "artifacts/blocked-note.txt",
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
          "signal",
          "add",
          "--file",
          await writeSignalFixture(cwd, {
            key: "signal-20260612-agenda-show-stage-ready",
            summary: "Agenda stage-ready item was triaged from this signal.",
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
          "--from-signal",
          "signal-20260612-agenda-show-stage-ready",
          "--file",
          await writeItemFixture(cwd, {
            key: "loop-20260612-agenda-show-stage-ready",
            name: "Agenda show stage ready item",
            summary: "Agenda show should expand transition recommendation.",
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
          "transition",
          "loop-20260612-agenda-show-stage-ready",
          "--to",
          "diagnosing",
          "--reason",
          "ready for diagnosis",
          "--json",
        ],
        { cwd },
      ),
    );
    const stageResult = parseJsonEnvelope(
      await runOpenLoop(
        [
          "stage",
          "result",
          "submit",
          "loop-20260612-agenda-show-stage-ready",
          "--file",
          await writeStageResultFixture(cwd, {
            schema_version: 1,
            stage: "diagnosing",
            outcome: "completed",
            summary: "Diagnosis recommends codifying the fix.",
            recommendations: [
              {
                kind: "transition",
                to: "fixing_or_codifying",
              },
            ],
            extensions: {},
          }),
          "--json",
        ],
        { cwd },
      ),
    );
    const stageResultData = stageResult.data as StageResultSubmitData;

    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "create",
          "--file",
          await writeItemFixture(cwd, {
            key: "loop-20260612-agenda-show-open",
            name: "Agenda show open item",
            summary: "Agenda show should expand open item recovery state.",
          }),
          "--json",
        ],
        { cwd },
      ),
    );

    await rm(join(cwd, ".openloop", "state", "reports"), {
      recursive: true,
    });

    const agenda = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--include-background", "--json"], {
        cwd,
      }),
    );
    const agendaData = agenda.data as AgendaListData;
    const validationEntry = requireAgendaEntry(
      agendaData,
      "validation_blocker",
    );
    const signalEntry = requireAgendaEntry(
      agendaData,
      "unprocessed_signal",
      "signal-20260612-agenda-show-unprocessed",
    );
    const blockedEntry = requireAgendaEntry(
      agendaData,
      "blocked_item",
      "loop-20260612-agenda-show-blocked",
    );
    const stageReadyEntry = requireAgendaEntry(
      agendaData,
      "stage_ready",
      "loop-20260612-agenda-show-stage-ready",
    );
    const stageWorkEntry = requireAgendaEntry(
      agendaData,
      "stage_work",
      "loop-20260612-agenda-show-open",
    );
    const openEntry = requireAgendaEntry(
      agendaData,
      "open_item",
      "loop-20260612-agenda-show-open",
    );

    expect(agendaData.entries.map((entry) => entry.kind)).toEqual(
      expect.arrayContaining([
        "validation_blocker",
        "unprocessed_signal",
        "blocked_item",
        "stage_ready",
        "stage_work",
        "open_item",
      ]),
    );
    expect(
      agendaData.entries.every((entry) =>
        entry.suggested_commands[0]?.includes(`agenda show ${entry.id}`),
      ),
    ).toBe(true);

    const eventsBefore = await readEvents(cwd);
    const projectionsBefore = await snapshotProjectionFiles(cwd);

    const validationShow = parseJsonEnvelope(
      await runOpenLoop(["agenda", "show", validationEntry.id, "--json"], {
        cwd,
      }),
    );
    const validationShowData = validationShow.data as AgendaShowData;
    expect(validationShow.meta.command).toBe("agenda.show");
    expect(validationShowData.entry.id).toBe(validationEntry.id);
    expect(validationShowData.object_summary.type).toBe("workbench");
    expect(validationShowData.object_summary.issue_code).toBe(
      "missing_state_directory",
    );
    expect(validationShowData.blocking_reasons).toHaveLength(1);
    expect(validationShowData.referenced_state.validation_issue?.code).toBe(
      "missing_state_directory",
    );
    expect(validationShowData.suggested_commands).toContain(
      "openloop validate --check all --json",
    );

    const signalShow = parseJsonEnvelope(
      await runOpenLoop(
        ["agenda", "show", signalEntry.id, "--root", cwd, "--json"],
        {
          cwd: runnerCwd,
          env: { OPENLOOP_ROOT: wrongRoot },
        },
      ),
    );
    const signalShowData = signalShow.data as AgendaShowData;
    expect(signalShow.meta.workbench.anchor).toBe(join(cwd, ".openloop"));
    expect(signalShowData.object_summary.type).toBe("signal");
    expect(signalShowData.object_summary.key).toBe(
      "signal-20260612-agenda-show-unprocessed",
    );
    expect(signalShowData.referenced_state.signal?.source?.kind).toBe("report");
    expect(signalShowData.referenced_state.signal?.dedupe_key).toBe(
      "agenda-show:unprocessed",
    );
    expect(signalShowData.referenced_state.linked_items).toEqual([]);

    const blockedShow = parseJsonEnvelope(
      await runOpenLoop(["agenda", "show", blockedEntry.id, "--json"], {
        cwd,
      }),
    );
    const blockedShowData = blockedShow.data as AgendaShowData;
    expect(blockedShowData.object_summary.type).toBe("item");
    expect(blockedShowData.object_summary.status).toBe("blocked");
    expect(blockedShowData.object_summary.blocker_count).toBe(1);
    expect(blockedShowData.object_summary.evidence_count).toBe(1);
    expect(blockedShowData.object_summary.artifact_count).toBe(1);
    expect(blockedShowData.blocking_reasons).toHaveLength(1);
    expect(blockedShowData.referenced_state.linked_signals?.[0]?.key).toBe(
      "signal-20260612-agenda-show-linked",
    );
    expect(blockedShowData.referenced_state.evidence?.[0]?.key).toBe(
      "evidence-20260612-agenda-show-blocked",
    );
    expect(blockedShowData.referenced_state.artifacts?.[0]?.key).toBe(
      "artifact-20260612-agenda-show-blocked",
    );

    const stageReadyShow = parseJsonEnvelope(
      await runOpenLoop(["agenda", "show", stageReadyEntry.id, "--json"], {
        cwd,
      }),
    );
    const stageReadyShowData = stageReadyShow.data as AgendaShowData;
    expect(stageReadyShowData.object_summary.latest_stage_result_id).toBe(
      stageResultData.stage_result.id,
    );
    expect(stageReadyShowData.referenced_state.latest_stage_result?.id).toBe(
      stageResultData.stage_result.id,
    );
    expect(
      stageReadyShowData.referenced_state.transition_recommendation,
    ).toMatchObject({
      kind: "transition",
      to: "fixing_or_codifying",
    });

    const stageWorkShow = parseJsonEnvelope(
      await runOpenLoop(["agenda", "show", stageWorkEntry.id, "--json"], {
        cwd,
      }),
    );
    const stageWorkShowData = stageWorkShow.data as AgendaShowData;
    expect(stageWorkShowData.entry.actionable).toBe(true);
    expect(stageWorkShowData.object_summary.key).toBe(
      "loop-20260612-agenda-show-open",
    );
    expect(stageWorkShowData.referenced_state.item?.stage).toBe("triaging");
    expect(
      stageWorkShowData.referenced_state.item?.workflow_guidance,
    ).toMatchObject({
      role: "advisory",
      legality_source: "global_stage_graph",
      transition_effect: "ranks_recommendations_only",
    });
    expect(stageWorkShowData.suggested_commands).toContain(
      "openloop stage result submit loop-20260612-agenda-show-open --file stage-result.json",
    );

    const openShow = parseJsonEnvelope(
      await runOpenLoop(["agenda", "show", openEntry.id, "--json"], {
        cwd: runnerCwd,
        env: { OPENLOOP_ROOT: cwd },
      }),
    );
    const openShowData = openShow.data as AgendaShowData;
    expect(openShow.meta.workbench.anchor).toBe(join(cwd, ".openloop"));
    expect(openShowData.entry.actionable).toBe(false);
    expect(openShowData.object_summary.key).toBe(
      "loop-20260612-agenda-show-open",
    );
    expect(openShowData.referenced_state.item?.stage).toBe("triaging");
    expect(openShowData.suggested_commands).toContain(
      "openloop stage prepare loop-20260612-agenda-show-open --stage triaging --out context-pack.md",
    );

    expect(await readEvents(cwd)).toEqual(eventsBefore);
    expect(await snapshotProjectionFiles(cwd)).toEqual(projectionsBefore);
  });

  test("agenda surfaces stale open items as actionable entries", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "create",
          "--file",
          await writeItemFixture(cwd, {
            key: "loop-20260612-stale-item",
            name: "Stale agenda item",
            summary: "Agenda should surface stale open item activity.",
          }),
          "--json",
        ],
        { cwd },
      ),
    );
    await rewriteItemProjection(cwd, "loop-20260612-stale-item", {
      updated_at: "2020-01-01T00:00:00.000Z",
    });

    const agenda = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd }),
    );
    const agendaData = agenda.data as AgendaListData;
    expect(agendaData.entries.map((entry) => entry.kind)).toEqual([
      "stale_item",
    ]);
    expect(agendaData.entries[0]?.actionable).toBe(true);
    expect(agendaData.entries[0]?.reason_code).toBe("open_item_stale_activity");

    const show = parseJsonEnvelope(
      await runOpenLoop(
        ["agenda", "show", agendaData.entries[0]?.id ?? "", "--json"],
        {
          cwd,
        },
      ),
    );
    const showData = show.data as AgendaShowData;
    expect(showData.referenced_state.stale_after_days).toBe(7);

    const withBackground = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--include-background", "--json"], {
        cwd,
      }),
    );
    const backgroundData = withBackground.data as AgendaListData;
    expect(backgroundData.entries.map((entry) => entry.kind)).toEqual([
      "stale_item",
      "open_item",
    ]);
  });

  test("agenda surfaces monitoring recurrence after a new linked signal", async () => {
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
            key: "signal-20260612-monitoring-original",
            summary: "Original signal for monitoring item.",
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
          "--from-signal",
          "signal-20260612-monitoring-original",
          "--file",
          await writeItemFixture(cwd, {
            key: "loop-20260612-monitoring-recurrence",
            name: "Monitoring recurrence item",
            summary: "Agenda should surface recurrence while monitoring.",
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
          "transition",
          "loop-20260612-monitoring-recurrence",
          "--to",
          "diagnosing",
          "--reason",
          "triaged from original signal",
          "--json",
        ],
        { cwd },
      ),
    );
    await submitStageResult(cwd, {
      stage: "diagnosing",
      summary: "Understanding recommends a change.",
      to: "fixing_or_codifying",
    });
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "transition",
          "loop-20260612-monitoring-recurrence",
          "--to",
          "fixing_or_codifying",
          "--reason",
          "understanding result recorded",
          "--json",
        ],
        { cwd },
      ),
    );
    await submitStageResult(cwd, {
      stage: "fixing_or_codifying",
      summary: "Change artifact recorded.",
      to: "verifying",
    });
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "transition",
          "loop-20260612-monitoring-recurrence",
          "--to",
          "verifying",
          "--reason",
          "change result recorded",
          "--json",
        ],
        { cwd },
      ),
    );
    await submitStageResult(cwd, {
      stage: "verifying",
      summary: "Validation supports institutionalization.",
      to: "institutionalizing",
    });
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "transition",
          "loop-20260612-monitoring-recurrence",
          "--to",
          "institutionalizing",
          "--reason",
          "validation result recorded",
          "--json",
        ],
        { cwd },
      ),
    );
    await submitStageResult(cwd, {
      stage: "institutionalizing",
      summary: "Operational guard recorded.",
      to: "monitoring",
    });
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "transition",
          "loop-20260612-monitoring-recurrence",
          "--to",
          "monitoring",
          "--reason",
          "operational guard recorded",
          "--json",
        ],
        { cwd },
      ),
    );

    const beforeRecurrence = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd }),
    );
    const beforeData = beforeRecurrence.data as AgendaListData;
    expect(
      beforeData.entries.some(
        (entry) => entry.kind === "monitoring_recurrence",
      ),
    ).toBe(false);

    const prematureTransition = await runOpenLoop(
      [
        "item",
        "transition",
        "loop-20260612-monitoring-recurrence",
        "--to",
        "diagnosing",
        "--reason",
        "old original signal should not count as recurrence",
        "--json",
      ],
      { cwd },
    );
    const prematureTransitionEnvelope = JSON.parse(
      prematureTransition.stdout,
    ) as JsonEnvelope;
    expect(prematureTransition.status).not.toBe(0);
    expect(prematureTransitionEnvelope.error?.code).toBe("invalid_transition");
    expect(prematureTransitionEnvelope.error?.details).toMatchObject({
      required_evidence: ["new linked signal", "recurrence evidence"],
    });

    await expectSuccessful(
      runOpenLoop(
        [
          "signal",
          "add",
          "--file",
          await writeSignalFixture(cwd, {
            key: "signal-20260612-monitoring-recurrence",
            summary: "A new signal appeared during monitoring.",
          }),
          "--json",
        ],
        { cwd },
      ),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "signal",
          "link",
          "signal-20260612-monitoring-recurrence",
          "--item",
          "loop-20260612-monitoring-recurrence",
          "--reason",
          "linked recurrence while item is monitoring",
          "--json",
        ],
        { cwd },
      ),
    );

    const agenda = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd }),
    );
    const agendaData = agenda.data as AgendaListData;
    expect(agendaData.entries.map((entry) => entry.kind)).toEqual([
      "monitoring_recurrence",
    ]);
    const recurrence = requireAgendaEntry(
      agendaData,
      "monitoring_recurrence",
      "loop-20260612-monitoring-recurrence",
    );
    expect(recurrence.actionable).toBe(true);

    const show = parseJsonEnvelope(
      await runOpenLoop(["agenda", "show", recurrence.id, "--json"], { cwd }),
    );
    const showData = show.data as AgendaShowData;
    expect(showData.referenced_state.recurrence_signals?.[0]?.key).toBe(
      "signal-20260612-monitoring-recurrence",
    );
    expect(showData.suggested_commands).toContain(
      "openloop item transition loop-20260612-monitoring-recurrence --to diagnosing --reason <reason>",
    );

    const recurrenceTransition = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "transition",
          "loop-20260612-monitoring-recurrence",
          "--to",
          "diagnosing",
          "--reason",
          "recurrence signal linked after monitoring baseline",
          "--json",
        ],
        { cwd },
      ),
    );
    const recurrenceTransitionData = recurrenceTransition.data as {
      item: { stage: string };
    };
    expect(recurrenceTransitionData.item.stage).toBe("diagnosing");
  });

  test("agenda show rejects unknown and stale entry ids with current candidates", async () => {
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
            key: "signal-20260612-agenda-show-stale",
            summary: "Agenda stale item was triaged from this signal.",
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
          "--from-signal",
          "signal-20260612-agenda-show-stale",
          "--file",
          await writeItemFixture(cwd, {
            key: "loop-20260612-agenda-show-stale",
            name: "Agenda show stale item",
            summary: "A stage-ready agenda id should become stale.",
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
          "transition",
          "loop-20260612-agenda-show-stale",
          "--to",
          "diagnosing",
          "--reason",
          "ready for diagnosis",
          "--json",
        ],
        { cwd },
      ),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "stage",
          "result",
          "submit",
          "loop-20260612-agenda-show-stale",
          "--file",
          await writeStageResultFixture(cwd, {
            schema_version: 1,
            stage: "diagnosing",
            outcome: "completed",
            summary: "Ready to transition.",
            recommendations: [
              {
                kind: "transition",
                to: "fixing_or_codifying",
              },
            ],
            extensions: {},
          }),
          "--json",
        ],
        { cwd },
      ),
    );
    const agenda = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd }),
    );
    const stageReadyEntry = requireAgendaEntry(
      agenda.data as AgendaListData,
      "stage_ready",
      "loop-20260612-agenda-show-stale",
    );

    const unknown = await runOpenLoop(
      ["agenda", "show", "agenda_missing", "--json"],
      { cwd },
    );
    const unknownEnvelope = JSON.parse(unknown.stdout) as JsonEnvelope;
    expect(unknown.status).not.toBe(0);
    expect(unknownEnvelope.error?.code).toBe("unknown_selector");
    expect(
      unknownEnvelope.error?.candidates.some(
        (candidate) =>
          isRecord(candidate) && candidate.id === stageReadyEntry.id,
      ),
    ).toBe(true);

    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "transition",
          "loop-20260612-agenda-show-stale",
          "--to",
          "fixing_or_codifying",
          "--reason",
          "accepted agenda recommendation",
          "--json",
        ],
        { cwd },
      ),
    );

    const stale = await runOpenLoop(
      ["agenda", "show", stageReadyEntry.id, "--json"],
      { cwd },
    );
    const staleEnvelope = JSON.parse(stale.stdout) as JsonEnvelope;
    expect(stale.status).not.toBe(0);
    expect(staleEnvelope.error?.code).toBe("unknown_selector");
    expect(
      staleEnvelope.error?.candidates.some(
        (candidate) =>
          isRecord(candidate) &&
          candidate.kind === "stage_work" &&
          candidate.object_key === "loop-20260612-agenda-show-stale",
      ),
    ).toBe(true);
    expect(
      staleEnvelope.error?.candidates.some(
        (candidate) =>
          isRecord(candidate) && candidate.id === stageReadyEntry.id,
      ),
    ).toBe(false);
  });
});

async function submitStageResult(
  cwd: string,
  input: {
    stage: string;
    summary: string;
    to: string;
  },
): Promise<void> {
  await expectSuccessful(
    runOpenLoop(
      [
        "stage",
        "result",
        "submit",
        "loop-20260612-monitoring-recurrence",
        "--file",
        await writeStageResultFixture(cwd, {
          schema_version: 1,
          stage: input.stage,
          outcome: "completed",
          summary: input.summary,
          recommendations: [
            {
              kind: "transition",
              to: input.to,
            },
          ],
          extensions: {},
        }),
        "--json",
      ],
      { cwd },
    ),
  );
}

async function rewriteItemProjection(
  cwd: string,
  key: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const itemDir = join(cwd, ".openloop", "state", "items");
  const entries = await readdir(itemDir);

  for (const entry of entries.filter((candidate) =>
    candidate.endsWith(".json"),
  )) {
    const path = join(itemDir, entry);
    const projection = JSON.parse(await readFile(path, "utf8")) as Record<
      string,
      unknown
    >;
    if (projection.key === key) {
      await writeFile(
        path,
        `${JSON.stringify({ ...projection, ...patch }, null, 2)}\n`,
        "utf8",
      );
      return;
    }
  }

  throw new Error(`Item projection not found for ${key}.`);
}

type AgendaListData = {
  entries: Array<{
    id: string;
    kind: string;
    actionable: boolean;
    reason_code: string;
    object_key: string | null;
    object_id: string | null;
    summary: string;
    stage: string | null;
    status: string | null;
    suggested_commands: string[];
  }>;
  included_background: boolean;
  ordering: string[];
};

type AgendaShowData = {
  entry: AgendaListData["entries"][number];
  object_summary: {
    type: string;
    key?: string;
    status?: string;
    issue_code?: string;
    blocker_count?: number;
    evidence_count?: number;
    artifact_count?: number;
    latest_stage_result_id?: string | null;
  };
  blocking_reasons: unknown[];
  referenced_state: {
    validation_issue?: {
      code: string;
    };
    signal?: {
      source?: {
        kind: string;
        ref: string;
      };
      dedupe_key?: string;
      linked_item_keys: string[];
    };
    linked_items?: Array<{
      key: string;
    }>;
    item?: {
      key: string;
      stage: string;
      status: string;
      workflow_guidance?: {
        role: string;
        legality_source: string;
        transition_effect: string;
      };
    };
    linked_signals?: Array<{
      key: string;
    }>;
    recurrence_signals?: Array<{
      key: string;
    }>;
    stale_after_days?: number;
    evidence?: Array<{
      key: string;
    }>;
    artifacts?: Array<{
      key: string;
    }>;
    latest_stage_result?: StageResultSummary | null;
    transition_recommendation?: {
      kind: string;
      to?: string;
    };
  };
  suggested_commands: string[];
};

type StageResultSummary = {
  id: string;
  stage: string;
  outcome: string;
  recommendations: Array<{
    kind: string;
    to?: string;
  }>;
};

type StageResultSubmitData = {
  stage_result: StageResultSummary;
};
