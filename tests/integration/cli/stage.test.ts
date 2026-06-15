import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  expectSuccessful,
  parseJsonEnvelope,
  readEvents,
  runOpenLoop,
  tempDir,
  writeItemFixture,
  writeSignalFixture,
  writeStageResultFixture,
  type JsonEnvelope,
} from "../../support/workbench.js";

describe("OpenLoop stage CLI", () => {
  test("stage prepare writes a deterministic context pack for an item and stage", async () => {
    const cwd = await tempDir();
    const runnerCwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-context-pack",
      summary: "Context pack should include this linked signal.",
    });
    await expectSuccessful(
      runOpenLoop(["signal", "add", "--file", signalFile, "--json"], { cwd }),
    );
    const itemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-context-pack",
      name: "Context pack item",
      summary: "Context pack should orient a zero-background agent.",
      tags: ["context-pack", "handoff"],
    });
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "create",
          "--from-signal",
          "signal-20260612-context-pack",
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
          "loop-20260612-context-pack",
          "--to",
          "diagnosing",
          "--reason",
          "ready for diagnosis",
          "--json",
        ],
        { cwd },
      ),
    );

    const outPath = join(runnerCwd, "packs", "diagnosing.md");
    const prepare = parseJsonEnvelope(
      await runOpenLoop(
        [
          "stage",
          "prepare",
          "loop-20260612-context-pack",
          "--stage",
          "diagnosing",
          "--out",
          outPath,
          "--root",
          cwd,
          "--json",
        ],
        { cwd: runnerCwd },
      ),
    );
    const prepareData = prepare.data as StagePrepareData;
    const content = await readFile(outPath, "utf8");

    expect(prepare.meta.command).toBe("stage.prepare");
    expect(prepare.meta.workbench.anchor).toBe(join(cwd, ".openloop"));
    expect(prepareData.context_pack.path).toBe(outPath);
    expect(prepareData.context_pack.stage).toBe("diagnosing");
    expect(prepareData.linked_signal_count).toBe(1);
    expect(prepareData.recent_event_count).toBeGreaterThanOrEqual(2);
    expect(content).toContain("# OpenLoop Context Pack");
    expect(content).toContain('"context_pack_version": 1');
    expect(content).toContain('"item_key": "loop-20260612-context-pack"');
    expect(content).toContain("## Stage Objective");
    expect(content).toContain("Requested stage: diagnosing");
    expect(content).toContain("Neutral label: understanding");
    expect(content).toContain(
      "Guidance is advisory. The required stage-result schema remains generic.",
    );
    expect(content).toContain(
      "Workflow profile guidance ranks suggestions only; it must not be treated as a restriction on globally allowed transitions.",
    );
    expect(content).toContain(
      "Any transition allowed by the global stage graph remains available regardless of profile.",
    );
    expect(content).toContain("signal-20260612-context-pack");
    expect(content).toContain("item.transition");
    expect(content).toContain("## Expected Stage Result Schema");
    expect(content).toContain("## Optional Stage Result Guidance");
    expect(content).toContain(
      "openloop stage result submit loop-20260612-context-pack",
    );

    const invalidStage = await runOpenLoop(
      [
        "stage",
        "prepare",
        "loop-20260612-context-pack",
        "--stage",
        "unknown_stage",
        "--out",
        outPath,
        "--json",
      ],
      { cwd },
    );
    const invalidStageEnvelope = JSON.parse(
      invalidStage.stdout,
    ) as JsonEnvelope;
    expect(invalidStage.status).not.toBe(0);
    expect(invalidStageEnvelope.error?.code).toBe("invalid_input");

    const missingOut = await runOpenLoop(
      [
        "stage",
        "prepare",
        "loop-20260612-context-pack",
        "--stage",
        "diagnosing",
        "--json",
      ],
      { cwd },
    );
    const missingOutEnvelope = JSON.parse(missingOut.stdout) as JsonEnvelope;
    expect(missingOut.status).not.toBe(0);
    expect(missingOutEnvelope.error?.code).toBe("invalid_input");
  });

  test("stage result submit records latest result and feeds recovery surfaces", async () => {
    const cwd = await tempDir();
    const runnerCwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const itemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-stage-result",
      name: "Stage result item",
      summary: "Stage result should become durable recovery state.",
    });
    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-stage-result",
      summary: "Stage result item was triaged from this signal.",
    });
    await expectSuccessful(
      runOpenLoop(["signal", "add", "--file", signalFile, "--json"], { cwd }),
    );
    const create = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "create",
          "--from-signal",
          "signal-20260612-stage-result",
          "--file",
          itemFile,
          "--json",
        ],
        { cwd },
      ),
    );
    const createData = create.data as ItemCreateData;
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "transition",
          "loop-20260612-stage-result",
          "--to",
          "diagnosing",
          "--reason",
          "ready for diagnosis",
          "--json",
        ],
        { cwd },
      ),
    );
    const stageResultFile = await writeStageResultFixture(cwd, {
      schema_version: 1,
      stage: "diagnosing",
      outcome: "completed",
      summary: "Diagnosed the loop item enough to codify the next change.",
      evidence: [{ kind: "note", ref: "notes/diagnosis.md" }],
      artifacts: [],
      recommendations: [
        {
          kind: "transition",
          to: "fixing_or_codifying",
        },
      ],
      extensions: {
        owner: "integration-test",
      },
    });

    const submit = parseJsonEnvelope(
      await runOpenLoop(
        [
          "stage",
          "result",
          "submit",
          "loop-20260612-stage-result",
          "--file",
          stageResultFile,
          "--idempotency-key",
          "stage-result-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const submitData = submit.data as StageResultSubmitData;

    expect(submit.meta.command).toBe("stage.result.submit");
    expect(submit.meta.event_id).toMatch(/^evt_/);
    expect(submit.meta.idempotency_key).toBe("stage-result-001");
    expect(submit.meta.idempotent_replay).toBe(false);
    expect(submitData.stage_result.id).toMatch(/^sr_/);
    expect(submitData.stage_result.stage).toBe("diagnosing");
    expect(submitData.stage_result.outcome).toBe("completed");
    expect(submitData.stage_result.recommendations[0]?.kind).toBe("transition");
    expect(submitData.stage_result.recommendations[0]?.to).toBe(
      "fixing_or_codifying",
    );

    const projection = JSON.parse(
      await readFile(
        join(
          cwd,
          ".openloop",
          "state",
          "stage-results",
          `${submitData.stage_result.id}.json`,
        ),
        "utf8",
      ),
    ) as {
      item_id: string;
      item_key: string;
      last_event_id: string;
      recommendations: Array<{ kind: string; to?: string }>;
      extensions: Record<string, unknown>;
    };
    expect(projection.item_id).toBe(createData.item.id);
    expect(projection.item_key).toBe("loop-20260612-stage-result");
    expect(projection.last_event_id).toBe(submit.meta.event_id);
    expect(projection.recommendations[0]?.to).toBe("fixing_or_codifying");
    expect(projection.extensions.owner).toBe("integration-test");

    const events = await readEvents(cwd);
    expect(events.at(-1)).toMatchObject({
      id: submit.meta.event_id,
      kind: "stage.result.submit",
      object_type: "item",
      object_id: createData.item.id,
      object_key: "loop-20260612-stage-result",
      idempotency_key: "stage-result-001",
    });

    const replay = parseJsonEnvelope(
      await runOpenLoop(
        [
          "stage",
          "result",
          "submit",
          "loop-20260612-stage-result",
          "--file",
          stageResultFile,
          "--idempotency-key",
          "stage-result-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const replayData = replay.data as StageResultSubmitData;
    expect(replay.meta.event_id).toBe(submit.meta.event_id);
    expect(replay.meta.idempotent_replay).toBe(true);
    expect(replayData.stage_result.id).toBe(submitData.stage_result.id);
    expect(
      (await readEvents(cwd)).filter(
        (event) => event.kind === "stage.result.submit",
      ),
    ).toHaveLength(1);

    const show = parseJsonEnvelope(
      await runOpenLoop(
        [
          "stage",
          "result",
          "show",
          "loop-20260612-stage-result",
          "--latest",
          "--json",
        ],
        { cwd },
      ),
    );
    const showData = show.data as StageResultShowData;
    expect(show.meta.command).toBe("stage.result.show");
    expect(showData.stage_result?.id).toBe(submitData.stage_result.id);

    const itemShow = parseJsonEnvelope(
      await runOpenLoop(
        ["item", "show", "loop-20260612-stage-result", "--json"],
        {
          cwd,
        },
      ),
    );
    const itemShowData = itemShow.data as ItemShowData;
    expect(itemShowData.latest_stage_result?.id).toBe(
      submitData.stage_result.id,
    );

    const report = parseJsonEnvelope(
      await runOpenLoop(["report", "open", "--json"], { cwd }),
    );
    const reportData = report.data as OpenReportData;
    expect(reportData.open_items[0]?.latest_stage_result?.id).toBe(
      submitData.stage_result.id,
    );

    const agenda = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd }),
    );
    const agendaData = agenda.data as AgendaListData;
    expect(agendaData.entries.map((entry) => entry.kind)).toEqual([
      "stage_ready",
    ]);
    expect(agendaData.entries[0]?.reason_code).toBe(
      "stage_result_recommends_transition",
    );
    expect(
      agendaData.entries[0]?.suggested_commands.some((command) =>
        command.includes(
          "item transition loop-20260612-stage-result --to fixing_or_codifying",
        ),
      ),
    ).toBe(true);

    const outPath = join(runnerCwd, "context-pack.md");
    await expectSuccessful(
      runOpenLoop(
        [
          "stage",
          "prepare",
          "loop-20260612-stage-result",
          "--stage",
          "diagnosing",
          "--out",
          outPath,
          "--root",
          cwd,
          "--json",
        ],
        { cwd: runnerCwd },
      ),
    );
    const content = await readFile(outPath, "utf8");
    expect(content).toContain("## Latest Stage Result");
    expect(content).toContain(`ID: ${submitData.stage_result.id}`);
    expect(content).toContain("Outcome: completed");
    expect(content).toContain("fixing_or_codifying");

    const validation = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "all", "--json"], { cwd }),
    );
    expect((validation.data as { valid: boolean }).valid).toBe(true);
  });

  test("completes the Stage 4 recovery loop path end to end", async () => {
    const cwd = await tempDir();
    const runnerCwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-full-loop",
      summary: "Full recovery loop starts from this signal.",
      source: {
        kind: "report",
        ref: "reports/full-loop.json",
      },
    });
    await expectSuccessful(
      runOpenLoop(["signal", "add", "--file", signalFile, "--json"], { cwd }),
    );
    const itemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-full-loop",
      name: "Full recovery loop",
      summary: "Exercise the minimum Stage 0 through Stage 4c recovery path.",
      tags: ["stage-4d", "recovery"],
    });
    const create = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "create",
          "--from-signal",
          "signal-20260612-full-loop",
          "--file",
          itemFile,
          "--json",
        ],
        { cwd },
      ),
    );
    const createData = create.data as ItemCreateData;
    expect(createData.item.linked_signal_count).toBe(1);

    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "transition",
          "loop-20260612-full-loop",
          "--to",
          "diagnosing",
          "--reason",
          "triaged from signal",
          "--json",
        ],
        { cwd },
      ),
    );

    const contextPackPath = join(runnerCwd, "full-loop-context.md");
    const prepare = parseJsonEnvelope(
      await runOpenLoop(
        [
          "stage",
          "prepare",
          "loop-20260612-full-loop",
          "--stage",
          "diagnosing",
          "--out",
          contextPackPath,
          "--root",
          cwd,
          "--json",
        ],
        { cwd: runnerCwd },
      ),
    );
    const prepareData = prepare.data as StagePrepareData;
    expect(prepare.meta.command).toBe("stage.prepare");
    expect(prepareData.linked_signal_count).toBe(1);
    expect(await readFile(contextPackPath, "utf8")).toContain(
      "signal-20260612-full-loop",
    );

    const stageResultFile = await writeStageResultFixture(cwd, {
      schema_version: 1,
      stage: "diagnosing",
      outcome: "completed",
      summary: "Diagnosis complete enough to start codifying the fix.",
      recommendations: [
        {
          kind: "transition",
          to: "fixing_or_codifying",
        },
      ],
      extensions: {},
    });
    const submit = parseJsonEnvelope(
      await runOpenLoop(
        [
          "stage",
          "result",
          "submit",
          "loop-20260612-full-loop",
          "--file",
          stageResultFile,
          "--idempotency-key",
          "stage-4d-result-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const submitData = submit.data as StageResultSubmitData;
    expect(submitData.stage_result.recommendations[0]?.to).toBe(
      "fixing_or_codifying",
    );

    const agendaBeforeTransition = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd }),
    );
    const agendaBeforeData = agendaBeforeTransition.data as AgendaListData;
    expect(agendaBeforeData.entries[0]?.kind).toBe("stage_ready");
    expect(
      agendaBeforeData.entries[0]?.suggested_commands.some((command) =>
        command.includes(
          "item transition loop-20260612-full-loop --to fixing_or_codifying",
        ),
      ),
    ).toBe(true);

    const transition = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "transition",
          "loop-20260612-full-loop",
          "--to",
          "fixing_or_codifying",
          "--reason",
          "accepted stage result recommendation",
          "--json",
        ],
        { cwd },
      ),
    );
    const transitionData = transition.data as ItemMutationData;
    expect(transitionData.item.stage).toBe("fixing_or_codifying");

    const latestResult = parseJsonEnvelope(
      await runOpenLoop(
        [
          "stage",
          "result",
          "show",
          "loop-20260612-full-loop",
          "--latest",
          "--json",
        ],
        { cwd },
      ),
    );
    const latestResultData = latestResult.data as StageResultShowData;
    expect(latestResultData.stage_result?.id).toBe(submitData.stage_result.id);

    const itemShow = parseJsonEnvelope(
      await runOpenLoop(["item", "show", "loop-20260612-full-loop", "--json"], {
        cwd,
      }),
    );
    const itemShowData = itemShow.data as ItemShowData;
    expect(itemShowData.item.status).toBe("open");
    expect(itemShowData.latest_stage_result?.id).toBe(
      submitData.stage_result.id,
    );

    const agendaAfterTransition = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd }),
    );
    const agendaAfterData = agendaAfterTransition.data as AgendaListData;
    expect(agendaAfterData.entries.map((entry) => entry.kind)).toEqual([
      "stage_work",
    ]);
    expect(agendaAfterData.entries[0]?.stage).toBe("fixing_or_codifying");

    const report = parseJsonEnvelope(
      await runOpenLoop(["report", "open", "--json"], { cwd }),
    );
    const reportData = report.data as OpenReportData;
    expect(reportData.counts.open_items).toBe(1);
    expect(reportData.counts.unprocessed_signals).toBe(0);
    expect(reportData.open_items[0]?.stage).toBe("fixing_or_codifying");
    expect(reportData.open_items[0]?.latest_stage_result?.id).toBe(
      submitData.stage_result.id,
    );

    const validation = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "all", "--json"], { cwd }),
    );
    expect((validation.data as { valid: boolean }).valid).toBe(true);
    expect((await readEvents(cwd)).map((event) => event.kind)).toEqual([
      "workbench.init",
      "signal.add",
      "item.create",
      "item.transition",
      "stage.result.submit",
      "item.transition",
    ]);
  });

  test("stage result submit accepts inline JSON and rejects ambiguous input sources", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const itemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-stage-result-inline",
      name: "Inline stage result item",
      summary: "Inline stage result input should use the normal submit path.",
    });
    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-stage-result-inline",
      summary: "Inline stage result item was triaged from this signal.",
    });
    await expectSuccessful(
      runOpenLoop(["signal", "add", "--file", signalFile, "--json"], { cwd }),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "create",
          "--from-signal",
          "signal-20260612-stage-result-inline",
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
          "loop-20260612-stage-result-inline",
          "--to",
          "diagnosing",
          "--reason",
          "ready for diagnosis",
          "--json",
        ],
        { cwd },
      ),
    );

    const inlineStageResult = {
      schema_version: 1,
      stage: "diagnosing",
      outcome: "completed",
      summary: "Submitted directly as inline JSON.",
      recommendations: [{ kind: "none" }],
      extensions: {
        input_source: "data-json",
      },
    };
    const submit = parseJsonEnvelope(
      await runOpenLoop(
        [
          "stage",
          "result",
          "submit",
          "loop-20260612-stage-result-inline",
          "--data-json",
          JSON.stringify(inlineStageResult),
          "--idempotency-key",
          "stage-result-inline-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const submitData = submit.data as StageResultSubmitData;
    expect(submitData.stage_result.stage).toBe("diagnosing");
    expect(submitData.stage_result.outcome).toBe("completed");

    const projection = JSON.parse(
      await readFile(
        join(
          cwd,
          ".openloop",
          "state",
          "stage-results",
          `${submitData.stage_result.id}.json`,
        ),
        "utf8",
      ),
    ) as { extensions: Record<string, unknown> };
    expect(projection.extensions.input_source).toBe("data-json");

    const missingInput = await runOpenLoop(
      [
        "stage",
        "result",
        "submit",
        "loop-20260612-stage-result-inline",
        "--json",
      ],
      { cwd },
    );
    const missingInputEnvelope = JSON.parse(
      missingInput.stdout,
    ) as JsonEnvelope;
    expect(missingInput.status).not.toBe(0);
    expect(missingInputEnvelope.error?.code).toBe("invalid_input");
    expect(missingInputEnvelope.error?.valid_values.input_sources).toEqual([
      "--file",
      "--data-json",
    ]);

    const malformedInline = await runOpenLoop(
      [
        "stage",
        "result",
        "submit",
        "loop-20260612-stage-result-inline",
        "--data-json",
        "{",
        "--json",
      ],
      { cwd },
    );
    const malformedInlineEnvelope = JSON.parse(
      malformedInline.stdout,
    ) as JsonEnvelope;
    expect(malformedInline.status).not.toBe(0);
    expect(malformedInlineEnvelope.error?.code).toBe("invalid_input");
    expect(malformedInlineEnvelope.error?.details.source).toBe("--data-json");

    const invalidInlineSchema = await runOpenLoop(
      [
        "stage",
        "result",
        "submit",
        "loop-20260612-stage-result-inline",
        "--data-json",
        JSON.stringify({
          stage: "diagnosing",
          outcome: "unknown_outcome",
          summary: "Invalid inline outcome should use schema validation.",
        }),
        "--json",
      ],
      { cwd },
    );
    const invalidInlineSchemaEnvelope = JSON.parse(
      invalidInlineSchema.stdout,
    ) as JsonEnvelope;
    expect(invalidInlineSchema.status).not.toBe(0);
    expect(invalidInlineSchemaEnvelope.error?.code).toBe("schema_invalid");
    expect(invalidInlineSchemaEnvelope.error?.details.source).toBe(
      "--data-json",
    );

    const stageResultFile = await writeStageResultFixture(
      cwd,
      inlineStageResult,
    );
    const ambiguousInput = await runOpenLoop(
      [
        "stage",
        "result",
        "submit",
        "loop-20260612-stage-result-inline",
        "--file",
        stageResultFile,
        "--data-json",
        JSON.stringify(inlineStageResult),
        "--json",
      ],
      { cwd },
    );
    const ambiguousInputEnvelope = JSON.parse(
      ambiguousInput.stdout,
    ) as JsonEnvelope;
    expect(ambiguousInput.status).not.toBe(0);
    expect(ambiguousInputEnvelope.error?.code).toBe("invalid_input");
    expect(
      ambiguousInputEnvelope.error?.details.provided_input_sources,
    ).toEqual(["--file", "--data-json"]);
    expect(
      (await readEvents(cwd)).filter(
        (event) => event.kind === "stage.result.submit",
      ),
    ).toHaveLength(1);
  });

  test("stage result submit validates schema and current item stage", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const itemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-stage-result-invalid",
      name: "Invalid stage result item",
      summary:
        "Invalid stage result submissions should fail deterministically.",
    });
    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-stage-result-invalid",
      summary: "Invalid stage result item was triaged from this signal.",
    });
    await expectSuccessful(
      runOpenLoop(["signal", "add", "--file", signalFile, "--json"], { cwd }),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "create",
          "--from-signal",
          "signal-20260612-stage-result-invalid",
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
          "loop-20260612-stage-result-invalid",
          "--to",
          "diagnosing",
          "--reason",
          "ready for diagnosis",
          "--json",
        ],
        { cwd },
      ),
    );

    const invalidSchemaFile = await writeStageResultFixture(cwd, {
      stage: "diagnosing",
      outcome: "unknown_outcome",
      summary: "Outcome vocabulary is invalid.",
    });
    const invalidSchema = await runOpenLoop(
      [
        "stage",
        "result",
        "submit",
        "loop-20260612-stage-result-invalid",
        "--file",
        invalidSchemaFile,
        "--json",
      ],
      { cwd },
    );
    const invalidSchemaEnvelope = JSON.parse(
      invalidSchema.stdout,
    ) as JsonEnvelope;
    expect(invalidSchema.status).not.toBe(0);
    expect(invalidSchemaEnvelope.error?.code).toBe("schema_invalid");
    expect(
      invalidSchemaEnvelope.error?.valid_values.outcomes as string[],
    ).toContain("completed");
    expect(
      invalidSchemaEnvelope.error?.valid_values
        .recommendation_kinds as string[],
    ).toContain("transition");
    expect(invalidSchemaEnvelope.error?.suggested_commands).toContain(
      "openloop stage result submit <id-or-key> --file stage-result.json --json",
    );

    const mismatchFile = await writeStageResultFixture(cwd, {
      stage: "triaging",
      outcome: "completed",
      summary: "This result belongs to the wrong current stage.",
    });
    const mismatch = await runOpenLoop(
      [
        "stage",
        "result",
        "submit",
        "loop-20260612-stage-result-invalid",
        "--file",
        mismatchFile,
        "--json",
      ],
      { cwd },
    );
    const mismatchEnvelope = JSON.parse(mismatch.stdout) as JsonEnvelope;
    expect(mismatch.status).not.toBe(0);
    expect(mismatchEnvelope.error?.code).toBe("status_conflict");
    expect(mismatchEnvelope.error?.suggested_commands).toContain(
      "openloop stage prepare loop-20260612-stage-result-invalid --stage diagnosing --out context-pack.md",
    );
    expect(mismatchEnvelope.error?.valid_values.stages).toEqual(["diagnosing"]);

    const missingLatest = await runOpenLoop(
      [
        "stage",
        "result",
        "show",
        "loop-20260612-stage-result-invalid",
        "--json",
      ],
      { cwd },
    );
    const missingLatestEnvelope = JSON.parse(
      missingLatest.stdout,
    ) as JsonEnvelope;
    expect(missingLatest.status).not.toBe(0);
    expect(missingLatestEnvelope.error?.code).toBe("invalid_input");
    expect(missingLatestEnvelope.error?.suggested_commands).toContain(
      "openloop stage result show <id-or-key> --latest --json",
    );
  });
});

type ItemCreateData = {
  item: {
    key: string;
    id: string;
    stage: string;
    status: string;
    linked_signal_count: number;
  };
};

type ItemMutationData = {
  item: {
    stage: string;
  };
};

type ItemShowData = {
  item: {
    status: string;
  };
  latest_stage_result: StageResultSummary | null;
};

type AgendaListData = {
  entries: Array<{
    kind: string;
    reason_code: string;
    stage: string | null;
    suggested_commands: string[];
  }>;
};

type OpenReportData = {
  counts: {
    open_items: number;
    unprocessed_signals: number;
  };
  open_items: Array<{
    stage?: string;
    latest_stage_result?: StageResultSummary | null;
  }>;
};

type StagePrepareData = {
  context_pack: {
    path: string;
    stage: string;
  };
  linked_signal_count: number;
  recent_event_count: number;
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

type StageResultShowData = {
  stage_result: StageResultSummary | null;
};
