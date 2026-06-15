import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  expectSuccessful,
  parseJsonEnvelope,
  readEvents,
  readOnlyDirectoryJsonCount,
  readOnlyJsonProjection,
  runOpenLoop,
  tempDir,
  writeArtifactFixture,
  writeEvidenceFixture,
  writeItemFixture,
  writeSignalFixture,
  writeStageResultFixture,
  type JsonEnvelope,
} from "../../support/workbench.js";

describe("OpenLoop item CLI", () => {
  test("item create writes projection and event, then list and show return recovery JSON", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const itemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-reply-drift",
      name: "Reply target drift",
      summary: "Reply target may drift after a thread-level steer.",
      tags: ["reply-target", "thread"],
    });

    const create = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "create",
          "--file",
          itemFile,
          "--idempotency-key",
          "create-item-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const createData = create.data as ItemCreateData;

    expect(create.ok).toBe(true);
    expect(create.meta.command).toBe("item.create");
    expect(create.meta.event_id).toMatch(/^evt_/);
    expect(create.meta.idempotent_replay).toBe(false);
    expect(createData.item.key).toBe("loop-20260612-reply-drift");
    expect(createData.item.id).toMatch(/^item_/);
    expect(createData.item.stage).toBe("triaging");
    expect(createData.item.status).toBe("open");
    expect(createData.item.linked_signal_count).toBe(0);

    const projection = JSON.parse(
      await readFile(
        join(cwd, ".openloop", "state", "items", `${createData.item.id}.json`),
        "utf8",
      ),
    ) as {
      key: string;
      last_event_id: string;
      linked_signal_ids: string[];
    };
    expect(projection.key).toBe("loop-20260612-reply-drift");
    expect(projection.last_event_id).toBe(create.meta.event_id);
    expect(projection.linked_signal_ids).toEqual([]);

    const events = await readEvents(cwd);
    expect(events.at(-1)).toMatchObject({
      id: create.meta.event_id,
      kind: "item.create",
      object_type: "item",
      object_id: createData.item.id,
      object_key: "loop-20260612-reply-drift",
      idempotency_key: "create-item-001",
    });

    const list = parseJsonEnvelope(
      await runOpenLoop(["item", "list", "--open", "--json"], { cwd }),
    );
    const listData = list.data as ItemListData;
    expect(list.meta.command).toBe("item.list");
    expect(listData.items).toHaveLength(1);
    expect(listData.items[0]?.key).toBe("loop-20260612-reply-drift");

    const show = parseJsonEnvelope(
      await runOpenLoop(
        ["item", "show", "loop-20260612-reply-drift", "--json"],
        {
          cwd,
        },
      ),
    );
    const showData = show.data as ItemShowData;
    expect(show.meta.command).toBe("item.show");
    expect(showData.item.id).toBe(createData.item.id);
    expect(showData.linked_signals).toEqual([]);
    expect(showData.latest_stage_result).toBeNull();

    const status = parseJsonEnvelope(
      await runOpenLoop(["status", "--json"], { cwd }),
    );
    const statusCounts = (status.data as { counts: { open_items: number } })
      .counts;
    expect(statusCounts.open_items).toBe(1);

    const validation = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "all", "--json"], { cwd }),
    );
    expect((validation.data as { valid: boolean }).valid).toBe(true);
  });

  test("item search recovers items by stable recovery text", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );

    const replyItemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-reply-target",
      name: "Reply target drift",
      summary: "Thread reply target recovery needs tracking.",
      tags: ["reply-target", "handoff"],
    });
    await expectSuccessful(
      runOpenLoop(["item", "create", "--file", replyItemFile, "--json"], {
        cwd,
      }),
    );

    const contractItemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-contract-validation",
      name: "Contract validation",
      summary: "Closed records should remain searchable by recovery text.",
      tags: ["schema"],
    });
    await expectSuccessful(
      runOpenLoop(["item", "create", "--file", contractItemFile, "--json"], {
        cwd,
      }),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "close",
          "loop-20260612-contract-validation",
          "--disposition",
          "not_actionable",
          "--reason",
          "no longer active but should stay recoverable",
          "--json",
        ],
        { cwd },
      ),
    );
    const eventsBeforeSearch = await readEvents(cwd);

    const tagSearch = parseJsonEnvelope(
      await runOpenLoop(["item", "search", "reply-target", "--json"], {
        cwd,
      }),
    );
    const tagSearchData = tagSearch.data as ItemSearchData;
    expect(tagSearch.meta.command).toBe("item.search");
    expect(tagSearchData.query).toBe("reply-target");
    expect(tagSearchData.items.map((item) => item.key)).toEqual([
      "loop-20260612-reply-target",
    ]);
    expect(tagSearchData.items[0]?.status).toBe("open");
    expect(tagSearchData.items[0]?.suggested_commands).toContain(
      "openloop item show loop-20260612-reply-target --json",
    );
    expect(tagSearchData.suggested_commands).toContain(
      "openloop item show <id-or-key> --json",
    );

    const closedSearch = parseJsonEnvelope(
      await runOpenLoop(["item", "search", "CONTRACT", "--json"], { cwd }),
    );
    const closedSearchData = closedSearch.data as ItemSearchData;
    expect(closedSearchData.query).toBe("CONTRACT");
    expect(closedSearchData.items.map((item) => item.key)).toEqual([
      "loop-20260612-contract-validation",
    ]);
    expect(closedSearchData.items[0]?.status).toBe("closed");

    const emptySearch = await runOpenLoop(["item", "search", "   ", "--json"], {
      cwd,
    });
    const emptyEnvelope = JSON.parse(emptySearch.stdout) as JsonEnvelope;
    expect(emptySearch.status).not.toBe(0);
    expect(emptyEnvelope.error?.code).toBe("invalid_input");
    expect(emptyEnvelope.error?.details).toMatchObject({
      required_argument: "query",
    });
    expect(await readEvents(cwd)).toHaveLength(eventsBeforeSearch.length);
  });

  test("item create from signal links lineage and is idempotent", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-link-source",
      summary: "Signal should become linked to the new item.",
    });
    await expectSuccessful(
      runOpenLoop(["signal", "add", "--file", signalFile, "--json"], { cwd }),
    );
    const itemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-linked-from-signal",
      name: "Linked from signal",
      summary: "Created directly from a signal.",
    });

    const first = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "create",
          "--from-signal",
          "signal-20260612-link-source",
          "--file",
          itemFile,
          "--idempotency-key",
          "create-from-signal-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const firstData = first.data as ItemCreateData;

    expect(firstData.item.linked_signal_count).toBe(1);
    expect(firstData.linked_signals).toHaveLength(1);
    expect(firstData.linked_signals[0]?.key).toBe(
      "signal-20260612-link-source",
    );
    expect(firstData.linked_signals[0]?.disposition).toBe("linked");

    const signalProjection = await readOnlyJsonProjection<{
      disposition: string;
      linked_item_ids: string[];
    }>(cwd, "signals");
    expect(signalProjection.disposition).toBe("linked");
    expect(signalProjection.linked_item_ids).toEqual([firstData.item.id]);

    const showItem = parseJsonEnvelope(
      await runOpenLoop(
        ["item", "show", "loop-20260612-linked-from-signal", "--json"],
        { cwd },
      ),
    );
    const showItemData = showItem.data as ItemShowData;
    expect(showItemData.linked_signals).toHaveLength(1);
    expect(showItemData.linked_signals[0]?.disposition).toBe("linked");

    const showSignal = parseJsonEnvelope(
      await runOpenLoop(
        ["signal", "show", "signal-20260612-link-source", "--json"],
        {
          cwd,
        },
      ),
    );
    const showSignalData = showSignal.data as SignalShowData;
    expect(showSignalData.signal.key).toBe("signal-20260612-link-source");

    const replay = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "create",
          "--from-signal",
          "signal-20260612-link-source",
          "--file",
          itemFile,
          "--idempotency-key",
          "create-from-signal-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const replayData = replay.data as ItemCreateData;
    expect(replay.meta.event_id).toBe(first.meta.event_id);
    expect(replay.meta.idempotent_replay).toBe(true);
    expect(replayData.item.id).toBe(firstData.item.id);
    expect(
      (await readEvents(cwd)).filter((event) => event.kind === "item.create"),
    ).toHaveLength(1);

    await writeFile(
      itemFile,
      `${JSON.stringify(
        {
          key: "loop-20260612-linked-from-signal",
          name: "Linked from signal",
          summary: "Same idempotency key with different content must conflict.",
        },
        null,
        2,
      )}\n`,
      "utf8",
    );

    const conflict = await runOpenLoop(
      [
        "item",
        "create",
        "--from-signal",
        "signal-20260612-link-source",
        "--file",
        itemFile,
        "--idempotency-key",
        "create-from-signal-001",
        "--json",
      ],
      { cwd },
    );
    const conflictEnvelope = JSON.parse(conflict.stdout) as JsonEnvelope;
    expect(conflict.status).not.toBe(0);
    expect(conflictEnvelope.error?.code).toBe("idempotency_conflict");

    const status = parseJsonEnvelope(
      await runOpenLoop(["status", "--json"], { cwd }),
    );
    const counts = (
      status.data as {
        counts: { open_items: number; unprocessed_signals: number };
      }
    ).counts;
    expect(counts.open_items).toBe(1);
    expect(counts.unprocessed_signals).toBe(0);

    const validation = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "all", "--json"], { cwd }),
    );
    expect((validation.data as { valid: boolean }).valid).toBe(true);
  });

  test("item show fails unknown exact selectors safely", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );

    const result = await runOpenLoop(
      ["item", "show", "loop-missing", "--json"],
      {
        cwd,
      },
    );
    const envelope = JSON.parse(result.stdout) as JsonEnvelope;

    expect(result.status).not.toBe(0);
    expect(envelope.ok).toBe(false);
    expect(envelope.error?.code).toBe("unknown_selector");
    expect(envelope.error?.suggested_commands).toContain(
      'openloop item search "loop-missing" --json',
    );
    expect(envelope.error?.valid_values).toMatchObject({
      selectors: ["id", "key"],
    });
    expect(envelope.meta.workbench.backend).toBe("workspace");
    expect(envelope.meta.workbench.anchor).toBe(join(cwd, ".openloop"));
  });

  test("item create schema errors return recovery guidance", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const invalidItemFile = join(cwd, "invalid-item.json");
    await writeFile(
      invalidItemFile,
      JSON.stringify({ name: "Missing summary" }, null, 2),
    );

    const result = await runOpenLoop(
      ["item", "create", "--file", invalidItemFile, "--json"],
      { cwd },
    );
    const envelope = JSON.parse(result.stdout) as JsonEnvelope;

    expect(result.status).not.toBe(0);
    expect(envelope.error?.code).toBe("schema_invalid");
    expect(envelope.error?.details).toMatchObject({
      path: invalidItemFile,
      accepted_contract: {
        name: "<item name>",
        summary: "<one or two sentence recovery summary>",
      },
    });
    expect(envelope.error?.suggested_commands).toContain(
      "openloop item create --file item.json --json",
    );
    expect(
      envelope.error?.valid_values.workflow_profiles as string[],
    ).toContain("loop.standard");
    expect(
      envelope.error?.valid_values.workflow_profiles as string[],
    ).toContain("coding.standard");
  });

  test("item transition follows lifecycle graph and idempotency rules", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const itemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-transition",
      name: "Transition item",
      summary: "Exercise lifecycle transition rules.",
    });
    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-transition",
      summary: "Transition item was triaged from this signal.",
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
          "signal-20260612-transition",
          "--file",
          itemFile,
          "--json",
        ],
        { cwd },
      ),
    );
    const missingEvidenceItemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-transition-missing-evidence",
      name: "Transition missing evidence",
      summary: "Structural transition evidence should be required.",
    });
    await expectSuccessful(
      runOpenLoop(
        ["item", "create", "--file", missingEvidenceItemFile, "--json"],
        { cwd },
      ),
    );
    const missingTransitionEvidence = await runOpenLoop(
      [
        "item",
        "transition",
        "loop-20260612-transition-missing-evidence",
        "--to",
        "diagnosing",
        "--reason",
        "missing signal or evidence",
        "--json",
      ],
      { cwd },
    );
    const missingTransitionEvidenceEnvelope = JSON.parse(
      missingTransitionEvidence.stdout,
    ) as JsonEnvelope;
    expect(missingTransitionEvidence.status).not.toBe(0);
    expect(missingTransitionEvidenceEnvelope.error?.code).toBe(
      "invalid_transition",
    );
    expect(
      missingTransitionEvidenceEnvelope.error?.details.required_evidence,
    ).toEqual(["linked signal", "item creation evidence"]);
    expect(
      missingTransitionEvidenceEnvelope.error?.suggested_commands,
    ).toContain(
      "openloop evidence add loop-20260612-transition-missing-evidence --file evidence.json --json",
    );
    expect(
      missingTransitionEvidenceEnvelope.error?.valid_values.required_evidence,
    ).toEqual(["linked signal", "item creation evidence"]);

    const invalid = await runOpenLoop(
      [
        "item",
        "transition",
        "loop-20260612-transition",
        "--to",
        "verifying",
        "--reason",
        "skip ahead",
        "--json",
      ],
      { cwd },
    );
    const invalidEnvelope = JSON.parse(invalid.stdout) as JsonEnvelope;
    expect(invalid.status).not.toBe(0);
    expect(invalidEnvelope.error?.code).toBe("invalid_transition");

    const first = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "transition",
          "loop-20260612-transition",
          "--to",
          "diagnosing",
          "--reason",
          "triaged from signal",
          "--idempotency-key",
          "transition-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const firstData = first.data as ItemMutationData;
    expect(first.meta.command).toBe("item.transition");
    expect(firstData.previous.stage).toBe("triaging");
    expect(firstData.item.stage).toBe("diagnosing");
    expect(firstData.item.status).toBe("open");

    const replay = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "transition",
          "loop-20260612-transition",
          "--to",
          "diagnosing",
          "--reason",
          "triaged from signal",
          "--idempotency-key",
          "transition-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const replayData = replay.data as ItemMutationData;
    expect(replay.meta.event_id).toBe(first.meta.event_id);
    expect(replay.meta.idempotent_replay).toBe(true);
    expect(replayData.item.stage).toBe("diagnosing");

    const conflict = await runOpenLoop(
      [
        "item",
        "transition",
        "loop-20260612-transition",
        "--to",
        "diagnosing",
        "--reason",
        "different reason",
        "--idempotency-key",
        "transition-001",
        "--json",
      ],
      { cwd },
    );
    const conflictEnvelope = JSON.parse(conflict.stdout) as JsonEnvelope;
    expect(conflict.status).not.toBe(0);
    expect(conflictEnvelope.error?.code).toBe("idempotency_conflict");
    expect(
      (await readEvents(cwd)).filter(
        (event) => event.kind === "item.transition",
      ),
    ).toHaveLength(1);

    const missingStageResult = await runOpenLoop(
      [
        "item",
        "transition",
        "loop-20260612-transition",
        "--to",
        "fixing_or_codifying",
        "--reason",
        "missing diagnosis result",
        "--json",
      ],
      { cwd },
    );
    const missingStageResultEnvelope = JSON.parse(
      missingStageResult.stdout,
    ) as JsonEnvelope;
    expect(missingStageResult.status).not.toBe(0);
    expect(missingStageResultEnvelope.error?.code).toBe("invalid_transition");
    expect(missingStageResultEnvelope.error?.details.required_evidence).toEqual(
      ["diagnosing stage result"],
    );
    expect(missingStageResultEnvelope.error?.suggested_commands).toContain(
      "openloop stage result submit loop-20260612-transition --file stage-result.json --json",
    );
  });

  test("feature workflow can shape acceptance boundaries before change work", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(
        [
          "init",
          "--backend",
          "workspace",
          "--workflow-profile",
          "coding.feature",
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
            key: "signal-20260615-feature-shaping",
            summary: "A new feature needs explicit shaping before coding.",
          }),
          "--json",
        ],
        { cwd },
      ),
    );
    const create = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "create",
          "--from-signal",
          "signal-20260615-feature-shaping",
          "--file",
          await writeItemFixture(cwd, {
            key: "loop-20260615-feature-shaping",
            name: "Feature shaping loop",
            summary:
              "Feature work should record acceptance boundaries before implementation.",
            tags: ["feature", "shaping"],
          }),
          "--json",
        ],
        { cwd },
      ),
    );
    const createData = create.data as ItemCreateData;
    expect(createData.item.workflow_profile).toBe("coding.feature");
    expect(createData.item.stage_class).toBe("intake");

    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "transition",
          "loop-20260615-feature-shaping",
          "--to",
          "diagnosing",
          "--reason",
          "feature signal accepted for understanding",
          "--json",
        ],
        { cwd },
      ),
    );

    const diagnosingShow = parseJsonEnvelope(
      await runOpenLoop(
        ["item", "show", "loop-20260615-feature-shaping", "--json"],
        { cwd },
      ),
    );
    const diagnosingShowData = diagnosingShow.data as ItemShowData;
    expect(diagnosingShowData.item.workflow_profile).toBe("coding.feature");
    expect(diagnosingShowData.item.workflow_guidance).toMatchObject({
      role: "advisory",
      legality_source: "global_stage_graph",
      transition_effect: "ranks_recommendations_only",
    });
    expect(diagnosingShowData.item.stage_class).toBe("understanding");
    expect(
      diagnosingShowData.allowed_next_transitions.map(
        (transition) => transition.to,
      ),
    ).toEqual(["shaping", "fixing_or_codifying", "verifying"]);
    expect(
      diagnosingShowData.allowed_next_transitions.find(
        (transition) => transition.to === "shaping",
      ),
    ).toMatchObject({
      ready: false,
      required_evidence: ["diagnosing stage result"],
    });

    await expectSuccessful(
      runOpenLoop(
        [
          "stage",
          "result",
          "submit",
          "loop-20260615-feature-shaping",
          "--file",
          await writeStageResultFixture(cwd, {
            schema_version: 1,
            stage: "diagnosing",
            outcome: "completed",
            summary:
              "Feature goals and constraints are understood enough to shape.",
            recommendations: [
              {
                kind: "transition",
                to: "shaping",
              },
            ],
            extensions: {
              success_criteria: ["user can configure the coding loop"],
            },
          }),
          "--json",
        ],
        { cwd },
      ),
    );

    const shapingTransition = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "transition",
          "loop-20260615-feature-shaping",
          "--to",
          "shaping",
          "--reason",
          "understanding result recorded feature boundaries",
          "--json",
        ],
        { cwd },
      ),
    );
    const shapingTransitionData = shapingTransition.data as ItemMutationData;
    expect(shapingTransitionData.item.stage).toBe("shaping");
    expect(shapingTransitionData.item.stage_class).toBe("shaping");

    const shapingContextPath = join(cwd, "feature-shaping-context.md");
    await expectSuccessful(
      runOpenLoop(
        [
          "stage",
          "prepare",
          "loop-20260615-feature-shaping",
          "--stage",
          "shaping",
          "--out",
          shapingContextPath,
          "--json",
        ],
        { cwd },
      ),
    );
    const shapingContext = await readFile(shapingContextPath, "utf8");
    expect(shapingContext).toContain("Workflow profile: coding.feature");
    expect(shapingContext).toContain("Stage class: shaping");
    expect(shapingContext).toContain("shaping -> fixing_or_codifying");

    const shapingResult = parseJsonEnvelope(
      await runOpenLoop(
        [
          "stage",
          "result",
          "submit",
          "loop-20260615-feature-shaping",
          "--file",
          await writeStageResultFixture(cwd, {
            schema_version: 1,
            stage: "shaping",
            outcome: "completed",
            summary:
              "Acceptance criteria, non-goals, and validation approach are recorded.",
            recommendations: [
              {
                kind: "transition",
                to: "fixing_or_codifying",
              },
            ],
            extensions: {
              non_goals: ["no implementation todo is stored in OpenLoop"],
            },
          }),
          "--json",
        ],
        { cwd },
      ),
    );
    const shapingResultData = shapingResult.data as StageResultSubmitData;
    expect(shapingResultData.stage_result.stage_class).toBe("shaping");

    const shapedShow = parseJsonEnvelope(
      await runOpenLoop(
        ["item", "show", "loop-20260615-feature-shaping", "--json"],
        { cwd },
      ),
    );
    const shapedShowData = shapedShow.data as ItemShowData;
    expect(
      shapedShowData.allowed_next_transitions.find(
        (transition) => transition.to === "fixing_or_codifying",
      ),
    ).toMatchObject({
      ready: true,
      required_evidence: [
        "shaping stage result",
        "shaping evidence",
        "artifact reference",
      ],
    });

    const changingTransition = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "transition",
          "loop-20260615-feature-shaping",
          "--to",
          "fixing_or_codifying",
          "--reason",
          "shaped acceptance boundaries are recorded",
          "--json",
        ],
        { cwd },
      ),
    );
    const changingTransitionData = changingTransition.data as ItemMutationData;
    expect(changingTransitionData.item.stage).toBe("fixing_or_codifying");
    expect(changingTransitionData.item.stage_class).toBe("changing");

    const validation = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "all", "--json"], { cwd }),
    );
    expect((validation.data as { valid: boolean }).valid).toBe(true);
  });

  test("item block and reopen enforce status guards", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const itemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-block-reopen",
      name: "Block and reopen item",
      summary: "Exercise blocked status rules.",
    });
    await expectSuccessful(
      runOpenLoop(["item", "create", "--file", itemFile, "--json"], { cwd }),
    );

    const block = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "block",
          "loop-20260612-block-reopen",
          "--reason",
          "waiting on trace sample",
          "--json",
        ],
        { cwd },
      ),
    );
    const blockData = block.data as ItemMutationData;
    expect(block.meta.command).toBe("item.block");
    expect(blockData.item.status).toBe("blocked");
    expect(blockData.item.blocker_count).toBe(1);

    const blockedTransition = await runOpenLoop(
      [
        "item",
        "transition",
        "loop-20260612-block-reopen",
        "--to",
        "diagnosing",
        "--reason",
        "should fail while blocked",
        "--json",
      ],
      { cwd },
    );
    const blockedTransitionEnvelope = JSON.parse(
      blockedTransition.stdout,
    ) as JsonEnvelope;
    expect(blockedTransition.status).not.toBe(0);
    expect(blockedTransitionEnvelope.error?.code).toBe("status_conflict");

    const showBlocked = parseJsonEnvelope(
      await runOpenLoop(
        ["item", "show", "loop-20260612-block-reopen", "--json"],
        {
          cwd,
        },
      ),
    );
    const showBlockedData = showBlocked.data as ItemShowData;
    expect(showBlockedData.item.status).toBe("blocked");
    expect(showBlockedData.blockers).toHaveLength(1);

    const reopen = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "reopen",
          "loop-20260612-block-reopen",
          "--reason",
          "trace sample arrived",
          "--json",
        ],
        { cwd },
      ),
    );
    const reopenData = reopen.data as ItemMutationData;
    expect(reopen.meta.command).toBe("item.reopen");
    expect(reopenData.previous.status).toBe("blocked");
    expect(reopenData.item.status).toBe("open");
    expect(reopenData.item.blocker_count).toBe(0);
  });

  test("item close records disposition and freezes normal mutations until reopen", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const itemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-close",
      name: "Close item",
      summary: "Exercise close disposition rules.",
    });
    await expectSuccessful(
      runOpenLoop(["item", "create", "--file", itemFile, "--json"], { cwd }),
    );

    const missingDisposition = await runOpenLoop(
      [
        "item",
        "close",
        "loop-20260612-close",
        "--reason",
        "missing disposition should fail",
        "--json",
      ],
      { cwd },
    );
    const missingDispositionEnvelope = JSON.parse(
      missingDisposition.stdout,
    ) as JsonEnvelope;
    expect(missingDisposition.status).not.toBe(0);
    expect(missingDispositionEnvelope.error?.code).toBe("invalid_input");

    const close = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "close",
          "loop-20260612-close",
          "--disposition",
          "resolved",
          "--reason",
          "resolution evidence recorded externally",
          "--idempotency-key",
          "close-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const closeData = close.data as ItemMutationData;
    expect(close.meta.command).toBe("item.close");
    expect(closeData.item.status).toBe("closed");
    expect(closeData.disposition).toBe("resolved");

    const showClosed = parseJsonEnvelope(
      await runOpenLoop(["item", "show", "loop-20260612-close", "--json"], {
        cwd,
      }),
    );
    const showClosedData = showClosed.data as ItemShowData;
    expect(showClosedData.item.status).toBe("closed");
    expect(showClosedData.item.close?.disposition).toBe("resolved");

    const closedValidation = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "all", "--json"], { cwd }),
    );
    expect((closedValidation.data as { valid: boolean }).valid).toBe(true);

    const closedTransition = await runOpenLoop(
      [
        "item",
        "transition",
        "loop-20260612-close",
        "--to",
        "diagnosing",
        "--reason",
        "should fail while closed",
        "--json",
      ],
      { cwd },
    );
    const closedTransitionEnvelope = JSON.parse(
      closedTransition.stdout,
    ) as JsonEnvelope;
    expect(closedTransition.status).not.toBe(0);
    expect(closedTransitionEnvelope.error?.code).toBe("status_conflict");

    const closedBlock = await runOpenLoop(
      [
        "item",
        "block",
        "loop-20260612-close",
        "--reason",
        "should fail while closed",
        "--json",
      ],
      { cwd },
    );
    const closedBlockEnvelope = JSON.parse(closedBlock.stdout) as JsonEnvelope;
    expect(closedBlock.status).not.toBe(0);
    expect(closedBlockEnvelope.error?.code).toBe("status_conflict");

    const evidenceFile = await writeEvidenceFixture(cwd, {
      key: "evidence-20260612-after-close",
      kind: "note",
      summary: "Closed items must reject new evidence.",
    });
    const closedEvidence = await runOpenLoop(
      [
        "evidence",
        "add",
        "loop-20260612-close",
        "--file",
        evidenceFile,
        "--json",
      ],
      { cwd },
    );
    const closedEvidenceEnvelope = JSON.parse(
      closedEvidence.stdout,
    ) as JsonEnvelope;
    expect(closedEvidence.status).not.toBe(0);
    expect(closedEvidenceEnvelope.error?.code).toBe("status_conflict");
    expect(await readOnlyDirectoryJsonCount(cwd, "evidence")).toBe(0);

    const artifactFile = await writeArtifactFixture(cwd, {
      key: "artifact-20260612-after-close",
      kind: "url",
      summary: "Closed items must reject new artifacts.",
      ref: {
        type: "url",
        uri: "https://example.com/closed-artifact",
      },
    });
    const closedArtifact = await runOpenLoop(
      [
        "artifact",
        "add",
        "loop-20260612-close",
        "--file",
        artifactFile,
        "--json",
      ],
      { cwd },
    );
    const closedArtifactEnvelope = JSON.parse(
      closedArtifact.stdout,
    ) as JsonEnvelope;
    expect(closedArtifact.status).not.toBe(0);
    expect(closedArtifactEnvelope.error?.code).toBe("status_conflict");
    expect(await readOnlyDirectoryJsonCount(cwd, "artifacts")).toBe(0);

    const stageResultFile = await writeStageResultFixture(cwd, {
      schema_version: 1,
      stage: "triaging",
      outcome: "completed",
      summary: "Closed items must reject new stage results.",
    });
    const closedStageResult = await runOpenLoop(
      [
        "stage",
        "result",
        "submit",
        "loop-20260612-close",
        "--file",
        stageResultFile,
        "--json",
      ],
      { cwd },
    );
    const closedStageResultEnvelope = JSON.parse(
      closedStageResult.stdout,
    ) as JsonEnvelope;
    expect(closedStageResult.status).not.toBe(0);
    expect(closedStageResultEnvelope.error?.code).toBe("status_conflict");
    expect(await readOnlyDirectoryJsonCount(cwd, "stage-results")).toBe(0);

    const reopen = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "reopen",
          "loop-20260612-close",
          "--reason",
          "recurrence signal arrived",
          "--json",
        ],
        { cwd },
      ),
    );
    const reopenData = reopen.data as ItemMutationData;
    expect(reopenData.previous.status).toBe("closed");
    expect(reopenData.item.status).toBe("open");

    const validation = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "all", "--json"], { cwd }),
    );
    expect((validation.data as { valid: boolean }).valid).toBe(true);
  });
});

type SignalShowData = {
  signal: {
    key: string;
  };
};

type ItemCreateData = {
  item: {
    key: string;
    id: string;
    stage: string;
    stage_class: string;
    workflow_profile: string;
    workflow_guidance: {
      role: string;
      legality_source: string;
      transition_effect: string;
    };
    status: string;
    linked_signal_count: number;
  };
  linked_signals: Array<{
    key: string;
    id: string;
    disposition: string;
  }>;
};

type ItemListData = {
  items: Array<{
    key: string;
    id: string;
  }>;
};

type ItemSearchData = {
  query: string;
  items: Array<{
    key: string;
    id: string;
    status: string;
    suggested_commands: string[];
  }>;
  suggested_commands: string[];
};

type ItemShowData = {
  item: {
    key: string;
    id: string;
    stage_class: string;
    workflow_profile: string;
    workflow_guidance: {
      role: string;
      legality_source: string;
      transition_effect: string;
    };
    status: string;
    close?: {
      disposition: string;
    };
  };
  linked_signals: Array<{
    key: string;
    id: string;
    disposition: string;
  }>;
  blockers: unknown[];
  latest_stage_result: unknown | null;
  allowed_next_transitions: Array<{
    to: string;
    stage_class: string;
    ready: boolean;
    required_evidence: string[];
  }>;
};

type ItemMutationData = {
  item: {
    key: string;
    id: string;
    stage: string;
    stage_class: string;
    workflow_profile: string;
    workflow_guidance: {
      role: string;
      legality_source: string;
      transition_effect: string;
    };
    status: string;
    blocker_count: number;
  };
  previous: {
    stage: string;
    status: string;
  };
  disposition?: string;
};

type StageResultSubmitData = {
  stage_result: {
    stage_class: string;
  };
};
