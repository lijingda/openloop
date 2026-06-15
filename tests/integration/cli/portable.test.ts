import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  expectSuccessful,
  parseJsonEnvelope,
  prepareUserStateLayoutFromProject,
  readEvents,
  readOnlyDirectoryJsonCount,
  readPortablePackageRecords,
  requireAgendaEntry,
  runOpenLoop,
  snapshotProjectionFiles,
  tempDir,
  overwriteProjectFromExport,
  writeArtifactFixture,
  writeEvidenceFixture,
  writeItemFixture,
  writePortablePackageRecords,
  writeSignalFixture,
  writeStageResultFixture,
  type JsonEnvelope,
} from "../../support/workbench.js";

describe("OpenLoop portable CLI", () => {
  test("export and import preserve portable workspace state and recovery views", async () => {
    const source = await tempDir();
    const destination = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd: source }),
    );
    const signalFile = await writeSignalFixture(source, {
      key: "signal-20260612-portable",
      summary: "Portable export should preserve this signal.",
      source: {
        kind: "report",
        ref: "reports/portable.json",
      },
      dedupe_key: "portable:signal",
    });
    const signalAdd = parseJsonEnvelope(
      await runOpenLoop(
        [
          "signal",
          "add",
          "--file",
          signalFile,
          "--idempotency-key",
          "portable-signal-001",
          "--json",
        ],
        { cwd: source },
      ),
    );
    const signalAddData = signalAdd.data as SignalAddData;
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "create",
          "--from-signal",
          "signal-20260612-portable",
          "--file",
          await writeItemFixture(source, {
            key: "loop-20260612-portable",
            name: "Portable loop item",
            summary: "Portable export should preserve this item.",
            tags: ["portable"],
          }),
          "--idempotency-key",
          "portable-item-001",
          "--json",
        ],
        { cwd: source },
      ),
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "transition",
          "loop-20260612-portable",
          "--to",
          "diagnosing",
          "--reason",
          "ready for portable diagnosis",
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
          "loop-20260612-portable",
          "--file",
          await writeEvidenceFixture(source, {
            key: "evidence-20260612-portable",
            kind: "note",
            summary: "Portable evidence record.",
            ref: {
              type: "inline",
            },
            status: "passed",
          }),
          "--idempotency-key",
          "portable-evidence-001",
          "--json",
        ],
        { cwd: source },
      ),
    );
    const evidenceAddData = evidenceAdd.data as EvidenceAddData;
    const artifactAdd = parseJsonEnvelope(
      await runOpenLoop(
        [
          "artifact",
          "add",
          "loop-20260612-portable",
          "--file",
          await writeArtifactFixture(source, {
            key: "artifact-20260612-portable",
            kind: "document",
            summary: "Portable artifact reference.",
            ref: {
              type: "path",
              path: "artifacts/portable.md",
            },
          }),
          "--idempotency-key",
          "portable-artifact-001",
          "--json",
        ],
        { cwd: source },
      ),
    );
    const artifactAddData = artifactAdd.data as ArtifactAddData;
    const stageResult = parseJsonEnvelope(
      await runOpenLoop(
        [
          "stage",
          "result",
          "submit",
          "loop-20260612-portable",
          "--file",
          await writeStageResultFixture(source, {
            schema_version: 1,
            stage: "diagnosing",
            outcome: "completed",
            summary: "Portable stage result recommends codifying.",
            recommendations: [
              {
                kind: "transition",
                to: "fixing_or_codifying",
              },
            ],
            extensions: {},
          }),
          "--idempotency-key",
          "portable-stage-result-001",
          "--json",
        ],
        { cwd: source },
      ),
    );
    const stageResultData = stageResult.data as StageResultSubmitData;
    const contextPackPath = join(
      source,
      ".openloop",
      "state",
      "context-packs",
      "portable.md",
    );
    await expectSuccessful(
      runOpenLoop(
        [
          "stage",
          "prepare",
          "loop-20260612-portable",
          "--stage",
          "diagnosing",
          "--out",
          contextPackPath,
          "--json",
        ],
        { cwd: source },
      ),
    );

    const exportPath = join(
      source,
      ".openloop",
      "exports",
      "portable-export.jsonl",
    );
    const exported = parseJsonEnvelope(
      await runOpenLoop(["export", "--out", exportPath, "--json"], {
        cwd: source,
      }),
    );
    const exportData = exported.data as ExportData;
    expect(exported.meta.command).toBe("export");
    expect(exportData.export.path).toBe(exportPath);
    expect(exportData.export.format).toBe("openloop.portable_state");
    expect(exportData.counts).toMatchObject({
      signals: 1,
      items: 1,
      evidence: 1,
      artifacts: 1,
      stage_results: 1,
      context_packs: 1,
    });
    expect(exportData.counts.idempotency_records).toBeGreaterThanOrEqual(5);
    expect(exportData.validation.valid).toBe(true);

    const packageRecords = await readPortablePackageRecords(exportPath);
    expect(packageRecords[0]?.record_type).toBe("manifest");
    expect(
      packageRecords.some(
        (record) =>
          record.record_type === "generated_state" &&
          record.path === "context-packs/portable.md",
      ),
    ).toBe(true);
    expect(
      packageRecords.some((record) =>
        String(record.path ?? "").startsWith("transactions/"),
      ),
    ).toBe(false);
    expect(
      packageRecords.some((record) => String(record.path ?? "") === "lock"),
    ).toBe(false);

    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd: destination }),
    );
    await overwriteProjectFromExport(destination, packageRecords);
    const destinationEventsBeforeDryRun = await readEvents(destination);
    const destinationSnapshotsBeforeDryRun =
      await snapshotProjectionFiles(destination);

    const dryRun = parseJsonEnvelope(
      await runOpenLoop(
        ["import", "--file", exportPath, "--dry-run", "--json"],
        { cwd: destination },
      ),
    );
    const dryRunData = dryRun.data as ImportData;
    expect(dryRun.meta.command).toBe("import");
    expect(dryRunData.dry_run).toBe(true);
    expect(dryRunData.importable).toBe(true);
    expect(dryRunData.plan?.will_write).toBe(false);
    expect(dryRunData.destination.empty).toBe(true);
    expect(dryRunData.suggested_commands).toContain(
      `openloop import --file ${exportPath} --json`,
    );
    expect(await readEvents(destination)).toEqual(
      destinationEventsBeforeDryRun,
    );
    expect(await snapshotProjectionFiles(destination)).toEqual(
      destinationSnapshotsBeforeDryRun,
    );

    const imported = parseJsonEnvelope(
      await runOpenLoop(["import", "--file", exportPath, "--json"], {
        cwd: destination,
      }),
    );
    const importData = imported.data as ImportData;
    expect(imported.meta.command).toBe("import");
    expect(importData.imported).toBe(true);
    expect(importData.written).toMatchObject({
      events: exportData.counts.events,
      projections: 5,
      generated_state: 1,
      idempotency_records: exportData.counts.idempotency_records,
    });
    expect(importData.validation.valid).toBe(true);

    const sourceStatus = parseJsonEnvelope(
      await runOpenLoop(["status", "--json"], { cwd: source }),
    ).data;
    const destinationStatus = parseJsonEnvelope(
      await runOpenLoop(["status", "--json"], { cwd: destination }),
    ).data;
    expect(
      (destinationStatus as { counts: Record<string, number> }).counts,
    ).toEqual((sourceStatus as { counts: Record<string, number> }).counts);

    const sourceAgenda = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd: source }),
    ).data as AgendaListData;
    const destinationAgenda = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd: destination }),
    ).data as AgendaListData;
    expect(
      destinationAgenda.entries.map((entry) => ({
        id: entry.id,
        kind: entry.kind,
        object_key: entry.object_key,
      })),
    ).toEqual(
      sourceAgenda.entries.map((entry) => ({
        id: entry.id,
        kind: entry.kind,
        object_key: entry.object_key,
      })),
    );

    const destinationStageReady = requireAgendaEntry(
      destinationAgenda,
      "stage_ready",
      "loop-20260612-portable",
    );
    const agendaShow = parseJsonEnvelope(
      await runOpenLoop(
        ["agenda", "show", destinationStageReady.id, "--json"],
        { cwd: destination },
      ),
    ).data as AgendaShowData;
    expect(agendaShow.referenced_state.latest_stage_result?.id).toBe(
      stageResultData.stage_result.id,
    );

    const itemShow = parseJsonEnvelope(
      await runOpenLoop(["item", "show", "loop-20260612-portable", "--json"], {
        cwd: destination,
      }),
    ).data as ItemShowData;
    expect(itemShow.linked_signals[0]?.key).toBe("signal-20260612-portable");
    expect(itemShow.evidence[0]?.key).toBe(evidenceAddData.evidence.key);
    expect(itemShow.artifacts[0]?.key).toBe(artifactAddData.artifact.key);

    const signalShow = parseJsonEnvelope(
      await runOpenLoop(
        ["signal", "show", "signal-20260612-portable", "--json"],
        { cwd: destination },
      ),
    ).data as SignalShowData;
    expect(signalShow.signal.id).toBe(signalAddData.signal.id);
    expect(signalShow.signal.linked_item_keys).toEqual([
      "loop-20260612-portable",
    ]);

    const evidenceShow = parseJsonEnvelope(
      await runOpenLoop(
        ["evidence", "show", "evidence-20260612-portable", "--json"],
        { cwd: destination },
      ),
    ).data as EvidenceShowData;
    expect(evidenceShow.evidence.id).toBe(evidenceAddData.evidence.id);

    const artifactShow = parseJsonEnvelope(
      await runOpenLoop(
        ["artifact", "show", "artifact-20260612-portable", "--json"],
        { cwd: destination },
      ),
    ).data as ArtifactShowData;
    expect(artifactShow.artifact.id).toBe(artifactAddData.artifact.id);

    const stageResultShow = parseJsonEnvelope(
      await runOpenLoop(
        [
          "stage",
          "result",
          "show",
          "loop-20260612-portable",
          "--latest",
          "--json",
        ],
        { cwd: destination },
      ),
    ).data as StageResultShowData;
    expect(stageResultShow.stage_result?.id).toBe(
      stageResultData.stage_result.id,
    );

    const replaySignalFile = await writeSignalFixture(destination, {
      key: "signal-20260612-portable",
      summary: "Portable export should preserve this signal.",
      source: {
        kind: "report",
        ref: "reports/portable.json",
      },
      dedupe_key: "portable:signal",
    });
    const replay = parseJsonEnvelope(
      await runOpenLoop(
        [
          "signal",
          "add",
          "--file",
          replaySignalFile,
          "--idempotency-key",
          "portable-signal-001",
          "--json",
        ],
        { cwd: destination },
      ),
    );
    expect(replay.meta.event_id).toBe(signalAdd.meta.event_id);
    expect(replay.meta.idempotent_replay).toBe(true);
    expect(
      (await readEvents(destination)).filter(
        (event) => event.kind === "signal.add",
      ),
    ).toHaveLength(1);
  }, 15000);

  test("import dry run reports identity and non-empty destination conflicts without writing", async () => {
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
            key: "signal-20260612-import-conflict",
            summary: "Import dry run should inspect this package.",
          }),
          "--json",
        ],
        { cwd: source },
      ),
    );
    const exportPath = join(source, "conflict-export.jsonl");
    await expectSuccessful(
      runOpenLoop(["export", "--out", exportPath, "--json"], { cwd: source }),
    );
    const packageRecords = await readPortablePackageRecords(exportPath);

    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd: destination }),
    );
    const mismatch = parseJsonEnvelope(
      await runOpenLoop(
        ["import", "--file", exportPath, "--dry-run", "--json"],
        { cwd: destination },
      ),
    );
    const mismatchData = mismatch.data as ImportData;
    expect(mismatchData.importable).toBe(false);
    expect(mismatchData.destination.empty).toBe(true);
    expect(mismatchData.destination.conflicts).toContainEqual(
      expect.objectContaining({ code: "project_identity_mismatch" }),
    );
    expect(await readOnlyDirectoryJsonCount(destination, "signals")).toBe(0);

    const mismatchImport = await runOpenLoop(
      ["import", "--file", exportPath, "--json"],
      { cwd: destination },
    );
    const mismatchEnvelope = JSON.parse(mismatchImport.stdout) as JsonEnvelope;
    expect(mismatchImport.status).not.toBe(0);
    expect(mismatchEnvelope.error?.code).toBe("status_conflict");

    await overwriteProjectFromExport(destination, packageRecords);
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "create",
          "--file",
          await writeItemFixture(destination, {
            key: "loop-20260612-non-empty-destination",
            name: "Non-empty destination",
            summary: "Import should refuse to merge into this state.",
          }),
          "--json",
        ],
        { cwd: destination },
      ),
    );

    const nonEmpty = parseJsonEnvelope(
      await runOpenLoop(
        ["import", "--file", exportPath, "--dry-run", "--json"],
        { cwd: destination },
      ),
    );
    const nonEmptyData = nonEmpty.data as ImportData;
    expect(nonEmptyData.importable).toBe(false);
    expect(nonEmptyData.destination.conflicts).toContainEqual(
      expect.objectContaining({ code: "non_empty_events" }),
    );
    expect(nonEmptyData.destination.conflicts).toContainEqual(
      expect.objectContaining({
        code: "non_empty_destination",
        path: "items",
      }),
    );
  });

  test("import rejects malformed unsupported and schema-invalid packages deterministically", async () => {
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
            key: "signal-20260612-import-invalid",
            summary: "Import invalid package tests use this package.",
          }),
          "--json",
        ],
        { cwd: source },
      ),
    );
    const exportPath = join(source, "invalid-export.jsonl");
    await expectSuccessful(
      runOpenLoop(["export", "--out", exportPath, "--json"], { cwd: source }),
    );
    const packageRecords = await readPortablePackageRecords(exportPath);

    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd: destination }),
    );
    await overwriteProjectFromExport(destination, packageRecords);

    const malformedPath = join(destination, "malformed.jsonl");
    await writeFile(malformedPath, "not-json\n", "utf8");
    const malformed = await runOpenLoop(
      ["import", "--file", malformedPath, "--dry-run", "--json"],
      { cwd: destination },
    );
    const malformedEnvelope = JSON.parse(malformed.stdout) as JsonEnvelope;
    expect(malformed.status).not.toBe(0);
    expect(malformedEnvelope.error?.code).toBe("schema_invalid");

    const unsupportedPath = join(destination, "unsupported.jsonl");
    await writePortablePackageRecords(
      unsupportedPath,
      packageRecords.map((record, index) =>
        index === 0 ? { ...record, format_version: 99 } : record,
      ),
    );
    const unsupported = await runOpenLoop(
      ["import", "--file", unsupportedPath, "--dry-run", "--json"],
      { cwd: destination },
    );
    const unsupportedEnvelope = JSON.parse(unsupported.stdout) as JsonEnvelope;
    expect(unsupported.status).not.toBe(0);
    expect(unsupportedEnvelope.error?.code).toBe("invalid_input");

    const invalidSchemaPath = join(destination, "invalid-schema.jsonl");
    await writePortablePackageRecords(
      invalidSchemaPath,
      packageRecords.map((record) => {
        if (
          record.record_type === "projection" &&
          record.collection === "signals"
        ) {
          const value = { ...(record.value as Record<string, unknown>) };
          delete value.summary;
          return { ...record, value };
        }
        return record;
      }),
    );
    const invalidSchema = await runOpenLoop(
      ["import", "--file", invalidSchemaPath, "--dry-run", "--json"],
      { cwd: destination },
    );
    const invalidSchemaEnvelope = JSON.parse(
      invalidSchema.stdout,
    ) as JsonEnvelope;
    expect(invalidSchema.status).not.toBe(0);
    expect(invalidSchemaEnvelope.error?.code).toBe("schema_invalid");

    const unsafePathPackagePath = join(destination, "unsafe-path.jsonl");
    let rewroteProjectionPath = false;
    await writePortablePackageRecords(
      unsafePathPackagePath,
      packageRecords.map((record) => {
        if (!rewroteProjectionPath && record.record_type === "projection") {
          rewroteProjectionPath = true;
          return { ...record, path: "../escape.json" };
        }
        return record;
      }),
    );
    expect(rewroteProjectionPath).toBe(true);
    const unsafePathPackage = await runOpenLoop(
      ["import", "--file", unsafePathPackagePath, "--dry-run", "--json"],
      { cwd: destination },
    );
    const unsafePathEnvelope = JSON.parse(
      unsafePathPackage.stdout,
    ) as JsonEnvelope;
    expect(unsafePathPackage.status).not.toBe(0);
    expect(unsafePathEnvelope.error?.code).toBe("schema_invalid");
  });

  test("portable export and import work across workspace and user backend roots", async () => {
    const source = await tempDir();
    const destination = await tempDir();
    const openloopHome = await tempDir();
    const env = { OPENLOOP_HOME: openloopHome };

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
            key: "signal-20260612-cross-backend",
            summary: "Portable import should move this to user backend.",
          }),
          "--idempotency-key",
          "cross-backend-signal-001",
          "--json",
        ],
        { cwd: source },
      ),
    );

    const exportPath = join(source, "cross-backend-export.jsonl");
    const exported = parseJsonEnvelope(
      await runOpenLoop(["export", "--out", exportPath, "--json"], {
        cwd: source,
      }),
    ).data as ExportData;
    expect(exported.counts.signals).toBe(1);
    const packageRecords = await readPortablePackageRecords(exportPath);

    await expectSuccessful(
      runOpenLoop(["init", "--backend", "user"], { cwd: destination, env }),
    );
    await overwriteProjectFromExport(destination, packageRecords);
    const userStateRoot = await prepareUserStateLayoutFromProject(
      destination,
      openloopHome,
    );

    const dryRun = parseJsonEnvelope(
      await runOpenLoop(
        ["import", "--file", exportPath, "--dry-run", "--json"],
        { cwd: destination, env },
      ),
    ).data as ImportData;
    expect(dryRun.importable).toBe(true);
    expect(dryRun.destination.empty).toBe(true);

    const imported = parseJsonEnvelope(
      await runOpenLoop(["import", "--file", exportPath, "--json"], {
        cwd: destination,
        env,
      }),
    ).data as ImportData;
    expect(imported.imported).toBe(true);
    expect(imported.destination).toMatchObject({
      backend: "user",
      state_root: userStateRoot,
    });

    const status = parseJsonEnvelope(
      await runOpenLoop(["status", "--json"], { cwd: destination, env }),
    );
    expect(status.meta.workbench.backend).toBe("user");
    expect(status.meta.workbench.state_root).toBe(userStateRoot);
    expect(
      (status.data.counts as Record<string, number>).unprocessed_signals,
    ).toBe(1);

    const userExportPath = join(destination, "user-export.jsonl");
    const userExport = parseJsonEnvelope(
      await runOpenLoop(["export", "--out", userExportPath, "--json"], {
        cwd: destination,
        env,
      }),
    ).data as ExportData;
    expect(userExport.counts).toMatchObject(exported.counts);
    const userPackageRecords = await readPortablePackageRecords(userExportPath);
    expect(userPackageRecords[0]).toMatchObject({
      record_type: "manifest",
      source: expect.objectContaining({
        backend: "user",
      }),
    });
  });
});

type SignalAddData = {
  signal: {
    id: string;
  };
};

type SignalShowData = {
  signal: {
    id: string;
    linked_item_keys: string[];
  };
};

type ItemShowData = {
  linked_signals: Array<{
    key: string;
  }>;
  evidence: Array<{
    key: string;
  }>;
  artifacts: Array<{
    key: string;
  }>;
};

type AgendaListData = {
  entries: Array<{
    id: string;
    kind: string;
    object_key: string | null;
  }>;
};

type AgendaShowData = {
  referenced_state: {
    latest_stage_result?: StageResultSummary | null;
  };
};

type ExportData = {
  export: {
    path: string;
    format: string;
  };
  counts: {
    events: number;
    signals: number;
    items: number;
    evidence: number;
    artifacts: number;
    stage_results: number;
    context_packs: number;
    reports: number;
    idempotency_records: number;
  };
  validation: {
    valid: boolean;
  };
};

type ImportData = {
  dry_run: boolean;
  importable?: boolean;
  imported?: boolean;
  destination: {
    empty?: boolean;
    backend?: string;
    state_root?: string;
    conflicts?: Array<{
      code: string;
      path?: string;
    }>;
  };
  plan?: {
    will_write: boolean;
  };
  written?: {
    events: number;
    projections: number;
    generated_state: number;
    idempotency_records: number;
  };
  validation: {
    valid?: boolean;
  };
  suggested_commands?: string[];
};

type EvidenceAddData = {
  evidence: EvidenceDetail;
};

type EvidenceShowData = {
  evidence: EvidenceDetail;
};

type EvidenceDetail = {
  key: string;
  id: string;
};

type ArtifactAddData = {
  artifact: ArtifactDetail;
};

type ArtifactShowData = {
  artifact: ArtifactDetail;
};

type ArtifactDetail = {
  key: string;
  id: string;
};

type StageResultSummary = {
  id: string;
};

type StageResultSubmitData = {
  stage_result: StageResultSummary;
};

type StageResultShowData = {
  stage_result: StageResultSummary | null;
};
