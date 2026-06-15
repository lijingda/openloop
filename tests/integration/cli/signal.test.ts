import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  expectSuccessful,
  parseJsonEnvelope,
  readEvents,
  readJsonProjectionByKey,
  runOpenLoop,
  tempDir,
  writeItemFixture,
  writeSignalFixture,
  type JsonEnvelope,
} from "../../support/workbench.js";

describe("OpenLoop signal CLI", () => {
  test("signal add writes projection and event, then list and show return recovery JSON", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-reply-drift-001",
      summary: "Daily quality report found reply target drift.",
      source: {
        kind: "report",
        ref: "reports/daily-2026-06-12.json",
      },
      dedupe_key: "daily-report:reply-target-drift:2026-06-12",
    });

    const add = parseJsonEnvelope(
      await runOpenLoop(
        [
          "signal",
          "add",
          "--file",
          signalFile,
          "--idempotency-key",
          "ingest-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const addData = add.data as SignalAddData;

    expect(add.ok).toBe(true);
    expect(add.meta.command).toBe("signal.add");
    expect(add.meta.idempotency_key).toBe("ingest-001");
    expect(add.meta.idempotent_replay).toBe(false);
    expect(add.meta.event_id).toMatch(/^evt_/);
    expect(addData.signal.key).toBe("signal-20260612-reply-drift-001");
    expect(addData.signal.id).toMatch(/^sig_/);

    const projectionPath = join(
      cwd,
      ".openloop",
      "state",
      "signals",
      `${addData.signal.id}.json`,
    );
    const projection = JSON.parse(await readFile(projectionPath, "utf8")) as {
      key: string;
      last_event_id: string;
      disposition: string;
    };
    expect(projection.key).toBe("signal-20260612-reply-drift-001");
    expect(projection.last_event_id).toBe(add.meta.event_id);
    expect(projection.disposition).toBe("unprocessed");

    const events = await readEvents(cwd);
    expect(events.at(-1)).toMatchObject({
      id: add.meta.event_id,
      kind: "signal.add",
      object_type: "signal",
      object_id: addData.signal.id,
      object_key: "signal-20260612-reply-drift-001",
      idempotency_key: "ingest-001",
    });

    const list = parseJsonEnvelope(
      await runOpenLoop(
        ["signal", "list", "--disposition", "unprocessed", "--json"],
        { cwd },
      ),
    );
    const listData = list.data as SignalListData;
    expect(list.meta.command).toBe("signal.list");
    expect(listData.signals).toHaveLength(1);
    expect(listData.signals[0]?.key).toBe("signal-20260612-reply-drift-001");

    const show = parseJsonEnvelope(
      await runOpenLoop(
        ["signal", "show", "signal-20260612-reply-drift-001", "--json"],
        { cwd },
      ),
    );
    const showData = show.data as SignalShowData;
    expect(show.meta.command).toBe("signal.show");
    expect(showData.signal.id).toBe(addData.signal.id);
    expect(showData.linked_items).toEqual([]);
    expect(showData.disposition_events).toEqual([]);

    const status = parseJsonEnvelope(
      await runOpenLoop(["status", "--json"], { cwd }),
    );
    const statusCounts = (
      status.data as { counts: { unprocessed_signals: number } }
    ).counts;
    expect(statusCounts.unprocessed_signals).toBe(1);

    const validation = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "all", "--json"], { cwd }),
    );
    expect((validation.data as { valid: boolean }).valid).toBe(true);
  });

  test("signal search recovers signals by source and dedupe text", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );

    const targetSignalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-search-target",
      summary: "Nightly report found reply target drift.",
      source: {
        kind: "nightly",
        ref: "reports/reply-target/2026-06-12.json",
      },
      dedupe_key: "nightly:reply-target:2026-06-12",
    });
    await expectSuccessful(
      runOpenLoop(["signal", "add", "--file", targetSignalFile, "--json"], {
        cwd,
      }),
    );

    const otherSignalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-search-other",
      summary: "Dependency advisory should not match the reply query.",
      source: {
        kind: "scanner",
        ref: "reports/dependency/2026-06-12.json",
      },
      dedupe_key: "scanner:dependency:2026-06-12",
    });
    await expectSuccessful(
      runOpenLoop(["signal", "add", "--file", otherSignalFile, "--json"], {
        cwd,
      }),
    );

    const itemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-search-target",
      name: "Search target item",
      summary: "Item linked to the searched signal.",
    });
    await expectSuccessful(
      runOpenLoop(["item", "create", "--file", itemFile, "--json"], { cwd }),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "signal",
          "link",
          "signal-20260612-search-target",
          "--item",
          "loop-20260612-search-target",
          "--reason",
          "search recovery lineage",
          "--json",
        ],
        { cwd },
      ),
    );
    const eventsBeforeSearch = await readEvents(cwd);

    const search = parseJsonEnvelope(
      await runOpenLoop(
        ["signal", "search", "NIGHTLY:REPLY-TARGET", "--json"],
        { cwd },
      ),
    );
    const searchData = search.data as SignalSearchData;
    expect(search.meta.command).toBe("signal.search");
    expect(searchData.query).toBe("NIGHTLY:REPLY-TARGET");
    expect(searchData.signals.map((signal) => signal.key)).toEqual([
      "signal-20260612-search-target",
    ]);
    expect(searchData.signals[0]?.source?.ref).toBe(
      "reports/reply-target/2026-06-12.json",
    );
    expect(searchData.signals[0]?.linked_item_keys).toEqual([
      "loop-20260612-search-target",
    ]);
    expect(searchData.signals[0]?.suggested_commands).toContain(
      "openloop signal show signal-20260612-search-target --json",
    );
    expect(searchData.suggested_commands).toContain(
      "openloop signal show <id-or-key> --json",
    );

    const emptySearch = await runOpenLoop(
      ["signal", "search", "   ", "--json"],
      { cwd },
    );
    const emptyEnvelope = JSON.parse(emptySearch.stdout) as JsonEnvelope;
    expect(emptySearch.status).not.toBe(0);
    expect(emptyEnvelope.error?.code).toBe("invalid_input");
    expect(emptyEnvelope.error?.details).toMatchObject({
      required_argument: "query",
    });
    expect(await readEvents(cwd)).toHaveLength(eventsBeforeSearch.length);
  });

  test("signal add idempotency replays identical requests and rejects conflicts", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-idempotent-001",
      summary: "Repeated ingest should be retry-safe.",
    });

    const first = parseJsonEnvelope(
      await runOpenLoop(
        [
          "signal",
          "add",
          "--file",
          signalFile,
          "--idempotency-key",
          "ingest-retry-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const firstData = first.data as SignalAddData;

    const replay = parseJsonEnvelope(
      await runOpenLoop(
        [
          "signal",
          "add",
          "--file",
          signalFile,
          "--idempotency-key",
          "ingest-retry-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const replayData = replay.data as SignalAddData;

    expect(replay.meta.event_id).toBe(first.meta.event_id);
    expect(replay.meta.idempotent_replay).toBe(true);
    expect(replayData.signal.id).toBe(firstData.signal.id);
    expect(
      (await readEvents(cwd)).filter((event) => event.kind === "signal.add"),
    ).toHaveLength(1);

    await writeFile(
      signalFile,
      `${JSON.stringify(
        {
          key: "signal-20260612-idempotent-001",
          summary: "Same retry key with different content must conflict.",
        },
        null,
        2,
      )}\n`,
      "utf8",
    );

    const conflict = await runOpenLoop(
      [
        "signal",
        "add",
        "--file",
        signalFile,
        "--idempotency-key",
        "ingest-retry-001",
        "--json",
      ],
      { cwd },
    );
    const conflictEnvelope = JSON.parse(conflict.stdout) as JsonEnvelope;

    expect(conflict.status).not.toBe(0);
    expect(conflictEnvelope.ok).toBe(false);
    expect(conflictEnvelope.error?.code).toBe("idempotency_conflict");
  });

  test("signal show fails unknown exact selectors safely", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );

    const result = await runOpenLoop(
      ["signal", "show", "signal-missing", "--json"],
      { cwd },
    );
    const envelope = JSON.parse(result.stdout) as JsonEnvelope;

    expect(result.status).not.toBe(0);
    expect(envelope.ok).toBe(false);
    expect(envelope.error?.code).toBe("unknown_selector");
  });

  test("signal link updates bidirectional references and recovery surfaces", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-link-existing",
      summary: "Signal should link to an existing open item.",
    });
    const signalAdd = parseJsonEnvelope(
      await runOpenLoop(["signal", "add", "--file", signalFile, "--json"], {
        cwd,
      }),
    );
    const signalAddData = signalAdd.data as SignalAddData;
    const itemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-link-existing",
      name: "Existing link target",
      summary: "Signal link should update this item.",
    });
    const itemCreate = parseJsonEnvelope(
      await runOpenLoop(["item", "create", "--file", itemFile, "--json"], {
        cwd,
      }),
    );
    const itemCreateData = itemCreate.data as ItemCreateData;

    const link = parseJsonEnvelope(
      await runOpenLoop(
        [
          "signal",
          "link",
          "signal-20260612-link-existing",
          "--item",
          "loop-20260612-link-existing",
          "--reason",
          "triaged into existing loop",
          "--idempotency-key",
          "signal-link-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const linkData = link.data as SignalDispositionData;

    expect(link.meta.command).toBe("signal.link");
    expect(link.meta.event_id).toMatch(/^evt_/);
    expect(link.meta.idempotency_key).toBe("signal-link-001");
    expect(link.meta.idempotent_replay).toBe(false);
    expect(linkData.previous.disposition).toBe("unprocessed");
    expect(linkData.signal.disposition).toBe("linked");
    expect(linkData.signal.linked_item_keys).toEqual([
      "loop-20260612-link-existing",
    ]);
    expect(linkData.linked_items[0]?.key).toBe("loop-20260612-link-existing");
    expect(linkData.disposition_event).toMatchObject({
      disposition: "linked",
      reason: "triaged into existing loop",
      event_id: link.meta.event_id,
      reference: {
        type: "item",
        id: itemCreateData.item.id,
        key: "loop-20260612-link-existing",
      },
    });

    const signalProjection = await readJsonProjectionByKey<{
      id: string;
      disposition: string;
      linked_item_ids: string[];
      disposition_history: Array<{
        disposition: string;
        reason: string;
        event_id: string;
        reference?: { type: string; id: string; key: string };
      }>;
    }>(cwd, "signals", "signal-20260612-link-existing");
    expect(signalProjection.disposition).toBe("linked");
    expect(signalProjection.linked_item_ids).toEqual([itemCreateData.item.id]);
    expect(signalProjection.disposition_history[0]).toMatchObject({
      disposition: "linked",
      reason: "triaged into existing loop",
      event_id: link.meta.event_id,
      reference: {
        type: "item",
        id: itemCreateData.item.id,
      },
    });

    const itemProjection = await readJsonProjectionByKey<{
      id: string;
      linked_signal_ids: string[];
      last_event_id: string;
    }>(cwd, "items", "loop-20260612-link-existing");
    expect(itemProjection.linked_signal_ids).toEqual([signalAddData.signal.id]);
    expect(itemProjection.last_event_id).toBe(link.meta.event_id);

    const showSignal = parseJsonEnvelope(
      await runOpenLoop(
        ["signal", "show", "signal-20260612-link-existing", "--json"],
        { cwd },
      ),
    );
    const showSignalData = showSignal.data as SignalShowData;
    expect(showSignalData.signal.disposition).toBe("linked");
    expect(showSignalData.signal.linked_item_keys).toEqual([
      "loop-20260612-link-existing",
    ]);
    expect(showSignalData.linked_items[0]?.key).toBe(
      "loop-20260612-link-existing",
    );
    expect(showSignalData.disposition_events[0]).toMatchObject({
      id: link.meta.event_id,
      kind: "signal.link",
    });
    expect(showSignalData.disposition_history[0]?.reference?.key).toBe(
      "loop-20260612-link-existing",
    );

    const showItem = parseJsonEnvelope(
      await runOpenLoop(
        ["item", "show", "loop-20260612-link-existing", "--json"],
        { cwd },
      ),
    );
    const showItemData = showItem.data as ItemShowData;
    expect(showItemData.linked_signals[0]?.key).toBe(
      "signal-20260612-link-existing",
    );
    expect(showItemData.linked_signals[0]?.disposition).toBe("linked");

    const replay = parseJsonEnvelope(
      await runOpenLoop(
        [
          "signal",
          "link",
          "signal-20260612-link-existing",
          "--item",
          "loop-20260612-link-existing",
          "--reason",
          "triaged into existing loop",
          "--idempotency-key",
          "signal-link-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const replayData = replay.data as SignalDispositionData;
    expect(replay.meta.event_id).toBe(link.meta.event_id);
    expect(replay.meta.idempotent_replay).toBe(true);
    expect(replayData.signal.disposition).toBe("linked");
    expect(
      (await readEvents(cwd)).filter((event) => event.kind === "signal.link"),
    ).toHaveLength(1);

    const conflict = await runOpenLoop(
      [
        "signal",
        "link",
        "signal-20260612-link-existing",
        "--item",
        "loop-20260612-link-existing",
        "--reason",
        "different reason",
        "--idempotency-key",
        "signal-link-001",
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
    const statusCounts = (
      status.data as {
        counts: { open_items: number; unprocessed_signals: number };
      }
    ).counts;
    expect(statusCounts.open_items).toBe(1);
    expect(statusCounts.unprocessed_signals).toBe(0);

    const agenda = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd }),
    );
    const agendaData = agenda.data as AgendaListData;
    expect(agendaData.entries.map((entry) => entry.kind)).toEqual([
      "stage_work",
    ]);

    const report = parseJsonEnvelope(
      await runOpenLoop(["report", "open", "--json"], { cwd }),
    );
    const reportData = report.data as OpenReportData;
    expect(reportData.counts.unprocessed_signals).toBe(0);
    expect(reportData.open_items[0]?.key).toBe("loop-20260612-link-existing");

    const validation = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "all", "--json"], { cwd }),
    );
    expect((validation.data as { valid: boolean }).valid).toBe(true);
  });

  test("signal link rejects closed items without mutating projections", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-closed-link",
      summary: "Closed item recurrence should require explicit reopen.",
    });
    const signalAdd = parseJsonEnvelope(
      await runOpenLoop(["signal", "add", "--file", signalFile, "--json"], {
        cwd,
      }),
    );
    const signalAddData = signalAdd.data as SignalAddData;
    const itemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-closed-link",
      name: "Closed link target",
      summary: "Closed item should not accept new signal links.",
    });
    await expectSuccessful(
      runOpenLoop(["item", "create", "--file", itemFile, "--json"], { cwd }),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "close",
          "loop-20260612-closed-link",
          "--disposition",
          "resolved",
          "--reason",
          "closed before recurrence signal",
          "--json",
        ],
        { cwd },
      ),
    );

    const result = await runOpenLoop(
      [
        "signal",
        "link",
        "signal-20260612-closed-link",
        "--item",
        "loop-20260612-closed-link",
        "--reason",
        "recurrence should reopen first",
        "--json",
      ],
      { cwd },
    );
    const envelope = JSON.parse(result.stdout) as JsonEnvelope;
    expect(result.status).not.toBe(0);
    expect(envelope.error?.code).toBe("status_conflict");
    expect(envelope.error?.message).toContain("closed item");

    const signalProjection = await readJsonProjectionByKey<{
      disposition: string;
      linked_item_ids: string[];
      disposition_history?: unknown[];
    }>(cwd, "signals", "signal-20260612-closed-link");
    expect(signalProjection.disposition).toBe("unprocessed");
    expect(signalProjection.linked_item_ids).toEqual([]);
    expect(signalProjection.disposition_history).toBeUndefined();

    const itemProjection = await readJsonProjectionByKey<{
      linked_signal_ids: string[];
    }>(cwd, "items", "loop-20260612-closed-link");
    expect(itemProjection.linked_signal_ids).toEqual([]);
    expect(
      (await readEvents(cwd)).filter((event) => event.kind === "signal.link"),
    ).toHaveLength(0);
    expect(signalAddData.signal.key).toBe("signal-20260612-closed-link");
  });

  test("signal ignore duplicate and supersede preserve disposition lineage", async () => {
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
            key: "signal-20260612-ignore",
            summary: "Signal should be ignored.",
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
            key: "signal-20260612-duplicate",
            summary: "Signal should be marked duplicate.",
          }),
          "--json",
        ],
        { cwd },
      ),
    );
    const canonical = parseJsonEnvelope(
      await runOpenLoop(
        [
          "signal",
          "add",
          "--file",
          await writeSignalFixture(cwd, {
            key: "signal-20260612-canonical",
            summary: "Canonical signal for duplicate lineage.",
          }),
          "--json",
        ],
        { cwd },
      ),
    );
    const canonicalData = canonical.data as SignalAddData;
    await expectSuccessful(
      runOpenLoop(
        [
          "signal",
          "add",
          "--file",
          await writeSignalFixture(cwd, {
            key: "signal-20260612-superseded",
            summary: "Signal should be superseded by an item.",
          }),
          "--json",
        ],
        { cwd },
      ),
    );
    const itemCreate = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "create",
          "--file",
          await writeItemFixture(cwd, {
            key: "loop-20260612-superseding-item",
            name: "Superseding item",
            summary: "Broader item supersedes a signal.",
          }),
          "--json",
        ],
        { cwd },
      ),
    );
    const itemCreateData = itemCreate.data as ItemCreateData;

    const ignore = parseJsonEnvelope(
      await runOpenLoop(
        [
          "signal",
          "ignore",
          "signal-20260612-ignore",
          "--reason",
          "outside project scope",
          "--idempotency-key",
          "signal-ignore-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const ignoreData = ignore.data as SignalDispositionData;
    expect(ignore.meta.command).toBe("signal.ignore");
    expect(ignoreData.signal.disposition).toBe("ignored");
    expect(ignoreData.disposition_event.reason).toBe("outside project scope");

    const ignoreReplay = parseJsonEnvelope(
      await runOpenLoop(
        [
          "signal",
          "ignore",
          "signal-20260612-ignore",
          "--reason",
          "outside project scope",
          "--idempotency-key",
          "signal-ignore-001",
          "--json",
        ],
        { cwd },
      ),
    );
    expect(ignoreReplay.meta.event_id).toBe(ignore.meta.event_id);
    expect(ignoreReplay.meta.idempotent_replay).toBe(true);

    const duplicate = parseJsonEnvelope(
      await runOpenLoop(
        [
          "signal",
          "mark-duplicate",
          "signal-20260612-duplicate",
          "--of",
          "signal-20260612-canonical",
          "--reason",
          "same upstream report row",
          "--idempotency-key",
          "signal-duplicate-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const duplicateData = duplicate.data as SignalDispositionData;
    expect(duplicate.meta.command).toBe("signal.mark-duplicate");
    expect(duplicateData.signal.disposition).toBe("duplicate");
    expect(duplicateData.disposition_event.reference).toMatchObject({
      type: "signal",
      id: canonicalData.signal.id,
      key: "signal-20260612-canonical",
    });

    const duplicateReplay = parseJsonEnvelope(
      await runOpenLoop(
        [
          "signal",
          "mark-duplicate",
          "signal-20260612-duplicate",
          "--of",
          "signal-20260612-canonical",
          "--reason",
          "same upstream report row",
          "--idempotency-key",
          "signal-duplicate-001",
          "--json",
        ],
        { cwd },
      ),
    );
    expect(duplicateReplay.meta.event_id).toBe(duplicate.meta.event_id);
    expect(duplicateReplay.meta.idempotent_replay).toBe(true);

    const supersede = parseJsonEnvelope(
      await runOpenLoop(
        [
          "signal",
          "supersede",
          "signal-20260612-superseded",
          "--by",
          "loop-20260612-superseding-item",
          "--reason",
          "covered by broader item",
          "--idempotency-key",
          "signal-supersede-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const supersedeData = supersede.data as SignalDispositionData;
    expect(supersede.meta.command).toBe("signal.supersede");
    expect(supersedeData.signal.disposition).toBe("superseded");
    expect(supersedeData.disposition_event.reference).toMatchObject({
      type: "item",
      id: itemCreateData.item.id,
      key: "loop-20260612-superseding-item",
    });

    const supersedeReplay = parseJsonEnvelope(
      await runOpenLoop(
        [
          "signal",
          "supersede",
          "signal-20260612-superseded",
          "--by",
          "loop-20260612-superseding-item",
          "--reason",
          "covered by broader item",
          "--idempotency-key",
          "signal-supersede-001",
          "--json",
        ],
        { cwd },
      ),
    );
    expect(supersedeReplay.meta.event_id).toBe(supersede.meta.event_id);
    expect(supersedeReplay.meta.idempotent_replay).toBe(true);

    const ignoredProjection = await readJsonProjectionByKey<{
      disposition: string;
      disposition_history: Array<{ disposition: string; reason: string }>;
    }>(cwd, "signals", "signal-20260612-ignore");
    expect(ignoredProjection.disposition).toBe("ignored");
    expect(ignoredProjection.disposition_history[0]).toMatchObject({
      disposition: "ignored",
      reason: "outside project scope",
    });

    const duplicateProjection = await readJsonProjectionByKey<{
      disposition: string;
      disposition_history: Array<{
        disposition: string;
        reference?: { type: string; key: string };
      }>;
    }>(cwd, "signals", "signal-20260612-duplicate");
    expect(duplicateProjection.disposition).toBe("duplicate");
    expect(duplicateProjection.disposition_history[0]?.reference).toMatchObject(
      {
        type: "signal",
        key: "signal-20260612-canonical",
      },
    );

    const supersededProjection = await readJsonProjectionByKey<{
      disposition: string;
      disposition_history: Array<{
        disposition: string;
        reference?: { type: string; key: string };
      }>;
    }>(cwd, "signals", "signal-20260612-superseded");
    expect(supersededProjection.disposition).toBe("superseded");
    expect(
      supersededProjection.disposition_history[0]?.reference,
    ).toMatchObject({
      type: "item",
      key: "loop-20260612-superseding-item",
    });

    const showDuplicate = parseJsonEnvelope(
      await runOpenLoop(
        ["signal", "show", "signal-20260612-duplicate", "--json"],
        { cwd },
      ),
    );
    const showDuplicateData = showDuplicate.data as SignalShowData;
    expect(showDuplicateData.disposition_events[0]?.kind).toBe(
      "signal.mark-duplicate",
    );
    expect(showDuplicateData.disposition_history[0]?.reference?.key).toBe(
      "signal-20260612-canonical",
    );

    const unprocessedList = parseJsonEnvelope(
      await runOpenLoop(
        ["signal", "list", "--disposition", "unprocessed", "--json"],
        { cwd },
      ),
    );
    const unprocessedListData = unprocessedList.data as SignalListData;
    expect(unprocessedListData.signals.map((signal) => signal.key)).toEqual([
      "signal-20260612-canonical",
    ]);

    const validation = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "all", "--json"], { cwd }),
    );
    expect((validation.data as { valid: boolean }).valid).toBe(true);
    expect(
      (await readEvents(cwd)).filter((event) =>
        ["signal.ignore", "signal.mark-duplicate", "signal.supersede"].includes(
          event.kind,
        ),
      ),
    ).toHaveLength(3);
  });
});

type SignalAddData = {
  signal: {
    key: string;
    id: string;
  };
};

type SignalListData = {
  signals: Array<{
    key: string;
    id: string;
    disposition: string;
  }>;
};

type SignalSearchData = {
  query: string;
  signals: Array<{
    key: string;
    id: string;
    source?: {
      kind: string;
      ref: string;
    };
    linked_item_keys: string[];
    suggested_commands: string[];
  }>;
  suggested_commands: string[];
};

type SignalShowData = {
  signal: {
    key: string;
    id: string;
    disposition: string;
    linked_item_keys: string[];
  };
  linked_items: Array<{
    key: string;
    id: string;
  }>;
  disposition_events: Array<{
    id: string;
    kind: string;
  }>;
  disposition_history: Array<{
    disposition: string;
    reason: string;
    event_id: string;
    reference?: {
      type: string;
      id: string;
      key: string;
    };
  }>;
};

type SignalDispositionData = {
  signal: {
    key: string;
    id: string;
    disposition: string;
    linked_item_keys: string[];
  };
  previous: {
    disposition: string;
  };
  linked_items: Array<{
    key: string;
    id: string;
  }>;
  disposition_event: {
    disposition: string;
    reason: string;
    event_id: string;
    reference?: {
      type: string;
      id: string;
      key: string;
    };
  };
};

type ItemCreateData = {
  item: {
    key: string;
    id: string;
    stage: string;
    status: string;
    linked_signal_count: number;
  };
  linked_signals: Array<{
    key: string;
    id: string;
    disposition: string;
  }>;
};

type ItemShowData = {
  item: {
    key: string;
    id: string;
  };
  linked_signals: Array<{
    key: string;
    id: string;
    disposition: string;
  }>;
};

type AgendaListData = {
  entries: Array<{
    kind: string;
  }>;
};

type OpenReportData = {
  counts: {
    unprocessed_signals: number;
  };
  open_items: Array<{
    key: string;
  }>;
};
