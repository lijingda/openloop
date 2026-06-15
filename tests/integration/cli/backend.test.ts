import { stat } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  countJsonFiles,
  expectSuccessful,
  parseJsonEnvelope,
  pathExists,
  readEventsAtStateRoot,
  requireAgendaEntry,
  runOpenLoop,
  tempDir,
  writeArtifactFixture,
  writeEvidenceFixture,
  writeItemFixture,
  writeSignalFixture,
  writeStageResultFixture,
} from "../../support/workbench.js";

describe("OpenLoop backend CLI", () => {
  test("user backend runs the representative recovery loop from resolved state root", async () => {
    const cwd = await tempDir();
    const openloopHome = await tempDir();
    const env = { OPENLOOP_HOME: openloopHome };

    await expectSuccessful(
      runOpenLoop(["init", "--backend", "user"], { cwd, env }),
    );
    const status = parseJsonEnvelope(
      await runOpenLoop(["status", "--json"], { cwd, env }),
    );
    const stateRoot = status.meta.workbench.state_root as string;
    expect(stateRoot).toContain(openloopHome);
    expect(await pathExists(join(cwd, ".openloop", "state"))).toBe(false);

    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-user-backend",
      summary: "User backend should store this signal outside the workspace.",
      source: {
        kind: "report",
        ref: "reports/user-backend.json",
      },
    });
    const signalAdd = parseJsonEnvelope(
      await runOpenLoop(
        [
          "signal",
          "add",
          "--file",
          signalFile,
          "--idempotency-key",
          "user-signal-001",
          "--json",
        ],
        { cwd, env },
      ),
    );
    const signalAddData = signalAdd.data as SignalAddData;
    await expect(
      stat(join(stateRoot, "signals", `${signalAddData.signal.id}.json`)),
    ).resolves.toBeTruthy();

    const itemCreate = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "create",
          "--from-signal",
          "signal-20260612-user-backend",
          "--file",
          await writeItemFixture(cwd, {
            key: "loop-20260612-user-backend",
            name: "User backend recovery loop",
            summary: "Representative user backend item.",
          }),
          "--idempotency-key",
          "user-item-001",
          "--json",
        ],
        { cwd, env },
      ),
    );
    const itemCreateData = itemCreate.data as ItemCreateData;

    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "transition",
          "loop-20260612-user-backend",
          "--to",
          "diagnosing",
          "--reason",
          "exercise user backend stage flow",
          "--json",
        ],
        { cwd, env },
      ),
    );

    const evidenceAdd = parseJsonEnvelope(
      await runOpenLoop(
        [
          "evidence",
          "add",
          "loop-20260612-user-backend",
          "--file",
          await writeEvidenceFixture(cwd, {
            key: "evidence-20260612-user-backend",
            kind: "note",
            summary: "User backend evidence.",
            ref: {
              type: "inline",
            },
            status: "passed",
          }),
          "--idempotency-key",
          "user-evidence-001",
          "--json",
        ],
        { cwd, env },
      ),
    );
    const evidenceAddData = evidenceAdd.data as EvidenceAddData;

    const artifactAdd = parseJsonEnvelope(
      await runOpenLoop(
        [
          "artifact",
          "add",
          "loop-20260612-user-backend",
          "--file",
          await writeArtifactFixture(cwd, {
            key: "artifact-20260612-user-backend",
            kind: "document",
            summary: "User backend artifact.",
            ref: {
              type: "path",
              path: "artifacts/user-backend.md",
            },
          }),
          "--idempotency-key",
          "user-artifact-001",
          "--json",
        ],
        { cwd, env },
      ),
    );
    const artifactAddData = artifactAdd.data as ArtifactAddData;

    const contextPackPath = join(stateRoot, "context-packs", "user-backend.md");
    await expectSuccessful(
      runOpenLoop(
        [
          "stage",
          "prepare",
          "loop-20260612-user-backend",
          "--stage",
          "diagnosing",
          "--out",
          contextPackPath,
          "--json",
        ],
        { cwd, env },
      ),
    );

    const stageResult = parseJsonEnvelope(
      await runOpenLoop(
        [
          "stage",
          "result",
          "submit",
          "loop-20260612-user-backend",
          "--file",
          await writeStageResultFixture(cwd, {
            schema_version: 1,
            stage: "diagnosing",
            outcome: "completed",
            summary: "User backend diagnosis is complete.",
            recommendations: [
              {
                kind: "transition",
                to: "fixing_or_codifying",
              },
            ],
            extensions: {},
          }),
          "--idempotency-key",
          "user-stage-result-001",
          "--json",
        ],
        { cwd, env },
      ),
    );
    const stageResultData = stageResult.data as StageResultSubmitData;

    const agenda = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd, env }),
    ).data as AgendaListData;
    const stageReady = requireAgendaEntry(
      agenda,
      "stage_ready",
      "loop-20260612-user-backend",
    );
    const agendaShow = parseJsonEnvelope(
      await runOpenLoop(["agenda", "show", stageReady.id, "--json"], {
        cwd,
        env,
      }),
    ).data as AgendaShowData;
    expect(agendaShow.referenced_state.latest_stage_result?.id).toBe(
      stageResultData.stage_result.id,
    );

    const report = parseJsonEnvelope(
      await runOpenLoop(["report", "open", "--json"], { cwd, env }),
    ).data as OpenReportData;
    expect(report.counts.evidence_records).toBe(1);
    expect(report.counts.artifact_records).toBe(1);

    const itemShow = parseJsonEnvelope(
      await runOpenLoop(
        ["item", "show", "loop-20260612-user-backend", "--json"],
        {
          cwd,
          env,
        },
      ),
    ).data as ItemShowData;
    expect(itemShow.item.id).toBe(itemCreateData.item.id);
    expect(itemShow.evidence[0]?.key).toBe(evidenceAddData.evidence.key);
    expect(itemShow.artifacts[0]?.key).toBe(artifactAddData.artifact.key);

    const signalShow = parseJsonEnvelope(
      await runOpenLoop(
        ["signal", "show", "signal-20260612-user-backend", "--json"],
        {
          cwd,
          env,
        },
      ),
    ).data as SignalShowData;
    expect(signalShow.signal.linked_item_keys).toEqual([
      "loop-20260612-user-backend",
    ]);

    const validation = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "all", "--json"], {
        cwd,
        env,
      }),
    );
    expect((validation.data as { valid: boolean }).valid).toBe(true);
    expect(validation.meta.workbench.state_root).toBe(stateRoot);

    const replay = parseJsonEnvelope(
      await runOpenLoop(
        [
          "signal",
          "add",
          "--file",
          signalFile,
          "--idempotency-key",
          "user-signal-001",
          "--json",
        ],
        { cwd, env },
      ),
    );
    expect(replay.meta.event_id).toBe(signalAdd.meta.event_id);
    expect(replay.meta.idempotent_replay).toBe(true);
    expect(
      (await readEventsAtStateRoot(stateRoot)).filter(
        (event) => event.kind === "signal.add",
      ),
    ).toHaveLength(1);
    expect(
      await countJsonFiles(join(stateRoot, "idempotency")),
    ).toBeGreaterThan(0);
  });
});

type SignalAddData = {
  signal: {
    key: string;
    id: string;
  };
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
  evidence: Array<{
    key: string;
    id: string;
  }>;
  artifacts: Array<{
    key: string;
    id: string;
  }>;
  latest_stage_result: StageResultSummary | null;
};

type AgendaListData = {
  entries: Array<{
    id: string;
    kind: string;
    reason_code: string;
    object_key: string | null;
    object_id: string | null;
    summary: string;
    stage: string | null;
    status: string | null;
    suggested_commands: string[];
  }>;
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
    };
    linked_signals?: Array<{
      key: string;
    }>;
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

type OpenReportData = {
  counts: {
    open_items: number;
    blocked_items: number;
    unprocessed_signals: number;
    evidence_records: number;
    artifact_records: number;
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
    stage?: string;
    evidence_count?: number;
    artifact_count?: number;
    latest_stage_result?: StageResultSummary | null;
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

type EvidenceAddData = {
  evidence: EvidenceDetail;
  item: {
    key: string;
  };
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

type ArtifactDetail = {
  key: string;
  id: string;
  ref: {
    path?: string | null;
    uri?: string | null;
  };
  media_type: string | null;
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
