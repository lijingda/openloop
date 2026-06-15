import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  expectSuccessful,
  parseJsonEnvelope,
  readEvents,
  runOpenLoop,
  tempDir,
  writeArtifactFixture,
  writeEvidenceFixture,
  writeItemFixture,
  type JsonEnvelope,
} from "../../support/workbench.js";

describe("OpenLoop support records CLI", () => {
  test("evidence and artifact records attach to items and feed recovery surfaces", async () => {
    const cwd = await tempDir();
    const runnerCwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const itemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-support-records",
      name: "Support records item",
      summary: "Evidence and artifacts should become durable item context.",
    });
    await expectSuccessful(
      runOpenLoop(["item", "create", "--file", itemFile, "--json"], { cwd }),
    );

    const evidenceFile = await writeEvidenceFixture(cwd, {
      key: "evidence-20260612-regression-check",
      kind: "command",
      summary: "Regression command passed after the candidate fix.",
      ref: {
        type: "inline",
      },
      status: "passed",
      created_at: "2026-06-12T14:30:00+08:00",
      producer: {
        kind: "agent",
        name: "integration-test",
      },
      metadata: {
        command: "npm test",
        exit_code: 0,
      },
      extensions: {
        suite: "support-records",
      },
    });
    const evidenceAdd = parseJsonEnvelope(
      await runOpenLoop(
        [
          "evidence",
          "add",
          "loop-20260612-support-records",
          "--file",
          evidenceFile,
          "--idempotency-key",
          "evidence-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const evidenceAddData = evidenceAdd.data as EvidenceAddData;

    expect(evidenceAdd.meta.command).toBe("evidence.add");
    expect(evidenceAdd.meta.event_id).toMatch(/^evt_/);
    expect(evidenceAdd.meta.idempotency_key).toBe("evidence-001");
    expect(evidenceAdd.meta.idempotent_replay).toBe(false);
    expect(evidenceAddData.evidence.id).toMatch(/^ev_/);
    expect(evidenceAddData.evidence.key).toBe(
      "evidence-20260612-regression-check",
    );
    expect(evidenceAddData.evidence.status).toBe("passed");
    expect(evidenceAddData.item.key).toBe("loop-20260612-support-records");

    const evidenceProjectionPath = join(
      cwd,
      ".openloop",
      "state",
      "evidence",
      `${evidenceAddData.evidence.id}.json`,
    );
    const evidenceProjection = JSON.parse(
      await readFile(evidenceProjectionPath, "utf8"),
    ) as {
      key: string;
      item_key: string;
      last_event_id: string;
      metadata: Record<string, unknown>;
    };
    expect(evidenceProjection.key).toBe("evidence-20260612-regression-check");
    expect(evidenceProjection.item_key).toBe("loop-20260612-support-records");
    expect(evidenceProjection.last_event_id).toBe(evidenceAdd.meta.event_id);
    expect(evidenceProjection.metadata.command).toBe("npm test");

    expect((await readEvents(cwd)).at(-1)).toMatchObject({
      id: evidenceAdd.meta.event_id,
      kind: "evidence.add",
      object_type: "evidence",
      object_id: evidenceAddData.evidence.id,
      object_key: "evidence-20260612-regression-check",
      idempotency_key: "evidence-001",
    });

    const evidenceReplay = parseJsonEnvelope(
      await runOpenLoop(
        [
          "evidence",
          "add",
          "loop-20260612-support-records",
          "--file",
          evidenceFile,
          "--idempotency-key",
          "evidence-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const evidenceReplayData = evidenceReplay.data as EvidenceAddData;
    expect(evidenceReplay.meta.event_id).toBe(evidenceAdd.meta.event_id);
    expect(evidenceReplay.meta.idempotent_replay).toBe(true);
    expect(evidenceReplayData.evidence.id).toBe(evidenceAddData.evidence.id);

    await writeFile(
      evidenceFile,
      `${JSON.stringify(
        {
          key: "evidence-20260612-regression-check",
          kind: "command",
          summary: "Same idempotency key with different evidence conflicts.",
        },
        null,
        2,
      )}\n`,
      "utf8",
    );
    const evidenceConflict = await runOpenLoop(
      [
        "evidence",
        "add",
        "loop-20260612-support-records",
        "--file",
        evidenceFile,
        "--idempotency-key",
        "evidence-001",
        "--json",
      ],
      { cwd },
    );
    const evidenceConflictEnvelope = JSON.parse(
      evidenceConflict.stdout,
    ) as JsonEnvelope;
    expect(evidenceConflict.status).not.toBe(0);
    expect(evidenceConflictEnvelope.error?.code).toBe("idempotency_conflict");

    const artifactFile = await writeArtifactFixture(cwd, {
      key: "artifact-20260612-regression-log",
      kind: "log",
      summary: "Regression command output.",
      ref: {
        type: "path",
        path: "artifacts/regression.log",
      },
      media_type: "text/plain",
      size_bytes: 1024,
      checksum: {
        algorithm: "sha256",
        value: "abc123",
      },
      metadata: {
        command: "npm test",
      },
    });
    const artifactAdd = parseJsonEnvelope(
      await runOpenLoop(
        [
          "artifact",
          "add",
          "loop-20260612-support-records",
          "--file",
          artifactFile,
          "--idempotency-key",
          "artifact-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const artifactAddData = artifactAdd.data as ArtifactAddData;
    expect(artifactAdd.meta.command).toBe("artifact.add");
    expect(artifactAdd.meta.event_id).toMatch(/^evt_/);
    expect(artifactAddData.artifact.id).toMatch(/^art_/);
    expect(artifactAddData.artifact.key).toBe(
      "artifact-20260612-regression-log",
    );
    expect(artifactAddData.artifact.ref.path).toBe("artifacts/regression.log");

    const artifactReplay = parseJsonEnvelope(
      await runOpenLoop(
        [
          "artifact",
          "add",
          "loop-20260612-support-records",
          "--file",
          artifactFile,
          "--idempotency-key",
          "artifact-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const artifactReplayData = artifactReplay.data as ArtifactAddData;
    expect(artifactReplay.meta.event_id).toBe(artifactAdd.meta.event_id);
    expect(artifactReplay.meta.idempotent_replay).toBe(true);
    expect(artifactReplayData.artifact.id).toBe(artifactAddData.artifact.id);

    const evidenceList = parseJsonEnvelope(
      await runOpenLoop(
        ["evidence", "list", "loop-20260612-support-records", "--json"],
        { cwd },
      ),
    );
    const evidenceListData = evidenceList.data as EvidenceListData;
    expect(evidenceList.meta.command).toBe("evidence.list");
    expect(evidenceListData.evidence).toHaveLength(1);
    expect(evidenceListData.evidence[0]?.key).toBe(
      "evidence-20260612-regression-check",
    );

    const evidenceShow = parseJsonEnvelope(
      await runOpenLoop(
        ["evidence", "show", "evidence-20260612-regression-check", "--json"],
        { cwd },
      ),
    );
    const evidenceShowData = evidenceShow.data as EvidenceShowData;
    expect(evidenceShow.meta.command).toBe("evidence.show");
    expect(evidenceShowData.evidence.id).toBe(evidenceAddData.evidence.id);
    expect(evidenceShowData.evidence.metadata.command).toBe("npm test");

    const artifactList = parseJsonEnvelope(
      await runOpenLoop(
        ["artifact", "list", "loop-20260612-support-records", "--json"],
        { cwd },
      ),
    );
    const artifactListData = artifactList.data as ArtifactListData;
    expect(artifactList.meta.command).toBe("artifact.list");
    expect(artifactListData.artifacts).toHaveLength(1);
    expect(artifactListData.artifacts[0]?.key).toBe(
      "artifact-20260612-regression-log",
    );

    const artifactShow = parseJsonEnvelope(
      await runOpenLoop(
        ["artifact", "show", "artifact-20260612-regression-log", "--json"],
        { cwd },
      ),
    );
    const artifactShowData = artifactShow.data as ArtifactShowData;
    expect(artifactShow.meta.command).toBe("artifact.show");
    expect(artifactShowData.artifact.id).toBe(artifactAddData.artifact.id);
    expect(artifactShowData.artifact.media_type).toBe("text/plain");

    const itemShow = parseJsonEnvelope(
      await runOpenLoop(
        ["item", "show", "loop-20260612-support-records", "--json"],
        { cwd },
      ),
    );
    const itemShowData = itemShow.data as ItemShowData;
    expect(itemShowData.evidence[0]?.key).toBe(
      "evidence-20260612-regression-check",
    );
    expect(itemShowData.artifacts[0]?.key).toBe(
      "artifact-20260612-regression-log",
    );

    const report = parseJsonEnvelope(
      await runOpenLoop(["report", "open", "--json"], { cwd }),
    );
    const reportData = report.data as OpenReportData;
    expect(reportData.counts.evidence_records).toBe(1);
    expect(reportData.counts.artifact_records).toBe(1);
    expect(reportData.open_items[0]?.evidence_count).toBe(1);
    expect(reportData.open_items[0]?.artifact_count).toBe(1);

    const outPath = join(runnerCwd, "support-records.md");
    const prepare = parseJsonEnvelope(
      await runOpenLoop(
        [
          "stage",
          "prepare",
          "loop-20260612-support-records",
          "--stage",
          "triaging",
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
    expect(prepareData.evidence_count).toBe(1);
    expect(prepareData.artifact_count).toBe(1);
    expect(content).toContain("evidence-20260612-regression-check");
    expect(content).toContain("artifact-20260612-regression-log");

    const validation = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "all", "--json"], { cwd }),
    );
    expect((validation.data as { valid: boolean }).valid).toBe(true);
    expect(
      (await readEvents(cwd)).filter(
        (event) =>
          event.kind === "evidence.add" || event.kind === "artifact.add",
      ),
    ).toHaveLength(2);

    const missingItemId = "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK";
    await writeFile(
      evidenceProjectionPath,
      `${JSON.stringify(
        {
          ...evidenceProjection,
          id: evidenceAddData.evidence.id,
          item_id: missingItemId,
        },
        null,
        2,
      )}\n`,
      "utf8",
    );
    const referenceValidation = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "references", "--json"], {
        cwd,
      }),
    );
    expect((referenceValidation.data as { valid: boolean }).valid).toBe(false);
    expect(
      (
        referenceValidation.data as {
          issues: Array<{ code: string; object_id?: string }>;
        }
      ).issues,
    ).toContainEqual(
      expect.objectContaining({
        code: "missing_item_reference",
        object_id: evidenceAddData.evidence.id,
      }),
    );
  });
});

type EvidenceAddData = {
  evidence: EvidenceDetail;
  item: {
    key: string;
  };
};

type EvidenceListData = {
  evidence: EvidenceDetail[];
};

type EvidenceShowData = {
  evidence: EvidenceDetail;
};

type EvidenceDetail = {
  key: string;
  id: string;
  status: string;
  metadata: Record<string, unknown>;
};

type ArtifactAddData = {
  artifact: ArtifactDetail;
};

type ArtifactListData = {
  artifacts: ArtifactDetail[];
};

type ArtifactShowData = {
  artifact: ArtifactDetail;
};

type ArtifactDetail = {
  key: string;
  id: string;
  ref: {
    path?: string | null;
    uri?: string | null;
  };
  media_type: string | null;
};

type ItemShowData = {
  evidence: Array<{
    key: string;
    id: string;
  }>;
  artifacts: Array<{
    key: string;
    id: string;
  }>;
};

type OpenReportData = {
  counts: {
    evidence_records: number;
    artifact_records: number;
  };
  open_items: Array<{
    evidence_count?: number;
    artifact_count?: number;
  }>;
};

type StagePrepareData = {
  evidence_count: number;
  artifact_count: number;
};
