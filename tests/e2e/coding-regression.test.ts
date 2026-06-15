import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  expectSuccessful,
  parseJsonEnvelope,
  requireAgendaEntry,
  runOpenLoop,
  tempDir,
  writeArtifactFixture,
  writeEvidenceFixture,
  writeItemFixture,
  writeSignalFixture,
  writeStageResultFixture,
} from "../support/workbench.js";

describe("code-project regression e2e", () => {
  test("tracks a CI regression signal through resolved item recovery surfaces", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );

    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260615-ci-profile-regression",
      summary: "CI reports npm test failing for the user profile endpoint.",
      source: {
        kind: "ci",
        ref: "github-actions/profile-api/12345",
      },
      dedupe_key: "ci:npm-test:profile-api:2026-06-15",
      metadata: {
        repository: "example/profile-service",
        command: "npm test -- profile-api",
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
          "e2e-ci-signal-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const signalAddData = signalAdd.data as SignalAddData;

    expect(signalAdd.meta.command).toBe("signal.add");
    expect(signalAdd.meta.event_id).toMatch(/^evt_/);
    expect(signalAdd.meta.workbench.backend).toBe("workspace");
    expect(signalAddData.signal.disposition).toBe("unprocessed");
    expect(signalAddData.signal.dedupe_key).toBe(
      "ci:npm-test:profile-api:2026-06-15",
    );

    const initialAgenda = parseJsonEnvelope(
      await runOpenLoop(
        ["agenda", "list", "--kind", "unprocessed_signal", "--json"],
        { cwd },
      ),
    );
    const initialAgendaData = initialAgenda.data as AgendaListData;
    const signalEntry = requireAgendaEntry(
      initialAgendaData,
      "unprocessed_signal",
      "signal-20260615-ci-profile-regression",
    );
    expect(signalEntry.suggested_commands).toContain(
      "openloop signal show signal-20260615-ci-profile-regression --json",
    );

    const itemFile = await writeItemFixture(cwd, {
      key: "loop-20260615-profile-api-regression",
      name: "Profile API test regression",
      summary:
        "Track the failing profile API regression reported by CI through verification.",
      tags: ["code", "ci", "regression"],
      metadata: {
        repository: "example/profile-service",
        failing_command: "npm test -- profile-api",
      },
    });
    const itemCreate = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "create",
          "--from-signal",
          signalAddData.signal.key,
          "--file",
          itemFile,
          "--idempotency-key",
          "e2e-create-item-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const itemCreateData = itemCreate.data as ItemCreateData;

    expect(itemCreate.meta.command).toBe("item.create");
    expect(itemCreate.meta.event_id).toMatch(/^evt_/);
    expect(itemCreateData.item).toMatchObject({
      key: "loop-20260615-profile-api-regression",
      stage: "triaging",
      status: "open",
      linked_signal_count: 1,
    });
    expect(itemCreateData.linked_signals[0]).toMatchObject({
      key: "signal-20260615-ci-profile-regression",
      disposition: "linked",
    });

    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "transition",
          itemCreateData.item.key,
          "--to",
          "diagnosing",
          "--reason",
          "triaged from CI regression signal",
          "--idempotency-key",
          "e2e-transition-diagnosing-001",
          "--json",
        ],
        { cwd },
      ),
    );

    const failingEvidence = parseJsonEnvelope(
      await runOpenLoop(
        [
          "evidence",
          "add",
          itemCreateData.item.key,
          "--file",
          await writeEvidenceFixture(cwd, {
            key: "evidence-20260615-profile-test-failing",
            kind: "command",
            summary: "npm test -- profile-api fails before the fix.",
            status: "failed",
            ref: {
              type: "inline",
              external: {
                command: "npm test -- profile-api",
                exit_code: 1,
              },
            },
            metadata: {
              command: "npm test -- profile-api",
              exit_code: 1,
              suite: "profile-api",
            },
          }),
          "--idempotency-key",
          "e2e-failing-evidence-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const failingEvidenceData = failingEvidence.data as EvidenceAddData;
    expect(failingEvidenceData.evidence).toMatchObject({
      key: "evidence-20260615-profile-test-failing",
      status: "failed",
    });

    const contextPackPath = join(cwd, "diagnosing-context.md");
    const prepare = parseJsonEnvelope(
      await runOpenLoop(
        [
          "stage",
          "prepare",
          itemCreateData.item.key,
          "--stage",
          "diagnosing",
          "--out",
          contextPackPath,
          "--json",
        ],
        { cwd },
      ),
    );
    const prepareData = prepare.data as StagePrepareData;
    const contextPack = await readFile(prepareData.context_pack.path, "utf8");
    expect(contextPack).toContain("Profile API test regression");
    expect(contextPack).toContain("signal-20260615-ci-profile-regression");
    expect(contextPack).toContain("evidence-20260615-profile-test-failing");

    const diagnosisResult = parseJsonEnvelope(
      await runOpenLoop(
        [
          "stage",
          "result",
          "submit",
          itemCreateData.item.key,
          "--file",
          await writeStageResultFixture(cwd, {
            stage: "diagnosing",
            outcome: "completed",
            summary:
              "The profile endpoint regression is ready for an external code change.",
            evidence: [{ key: failingEvidenceData.evidence.key }],
            recommendations: [
              {
                kind: "transition",
                to: "fixing_or_codifying",
              },
            ],
            extensions: {
              code_project: {
                repository: "example/profile-service",
                suspected_area: "src/profile",
              },
            },
          }),
          "--idempotency-key",
          "e2e-diagnosis-result-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const diagnosisResultData = diagnosisResult.data as StageResultSubmitData;
    expect(diagnosisResultData.stage_result.recommendations[0]).toMatchObject({
      kind: "transition",
      to: "fixing_or_codifying",
    });

    const fixingTransition = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "transition",
          itemCreateData.item.key,
          "--to",
          "fixing_or_codifying",
          "--reason",
          "diagnosis result identified a code path to change",
          "--idempotency-key",
          "e2e-transition-fixing-001",
          "--json",
        ],
        { cwd },
      ),
    );
    expect((fixingTransition.data as ItemMutationData).item.stage).toBe(
      "fixing_or_codifying",
    );

    const patchArtifact = parseJsonEnvelope(
      await runOpenLoop(
        [
          "artifact",
          "add",
          itemCreateData.item.key,
          "--file",
          await writeArtifactFixture(cwd, {
            key: "artifact-20260615-profile-fix-patch",
            kind: "patch",
            summary: "Patch reference for the external profile API fix.",
            ref: {
              type: "path",
              path: "patches/profile-api-fix.diff",
            },
            media_type: "text/x-diff",
            metadata: {
              commit: "abc1234",
              files_changed: ["src/profile/handler.ts"],
            },
          }),
          "--idempotency-key",
          "e2e-patch-artifact-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const patchArtifactData = patchArtifact.data as ArtifactAddData;
    expect(patchArtifactData.artifact).toMatchObject({
      key: "artifact-20260615-profile-fix-patch",
    });

    await expectSuccessful(
      runOpenLoop(
        [
          "stage",
          "result",
          "submit",
          itemCreateData.item.key,
          "--file",
          await writeStageResultFixture(cwd, {
            stage: "fixing_or_codifying",
            outcome: "completed",
            summary: "External code patch recorded for the profile API fix.",
            artifacts: [{ key: patchArtifactData.artifact.key }],
            recommendations: [
              {
                kind: "transition",
                to: "verifying",
              },
            ],
          }),
          "--idempotency-key",
          "e2e-fix-result-001",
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
          itemCreateData.item.key,
          "--to",
          "verifying",
          "--reason",
          "fix artifact recorded",
          "--idempotency-key",
          "e2e-transition-verifying-001",
          "--json",
        ],
        { cwd },
      ),
    );

    const passingEvidence = parseJsonEnvelope(
      await runOpenLoop(
        [
          "evidence",
          "add",
          itemCreateData.item.key,
          "--file",
          await writeEvidenceFixture(cwd, {
            key: "evidence-20260615-profile-test-passing",
            kind: "command",
            summary: "npm test -- profile-api passes after the fix.",
            status: "passed",
            ref: {
              type: "inline",
              external: {
                command: "npm test -- profile-api",
                exit_code: 0,
              },
            },
            metadata: {
              command: "npm test -- profile-api",
              exit_code: 0,
              suite: "profile-api",
            },
          }),
          "--idempotency-key",
          "e2e-passing-evidence-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const passingEvidenceData = passingEvidence.data as EvidenceAddData;

    const verificationResult = parseJsonEnvelope(
      await runOpenLoop(
        [
          "stage",
          "result",
          "submit",
          itemCreateData.item.key,
          "--file",
          await writeStageResultFixture(cwd, {
            stage: "verifying",
            outcome: "completed",
            summary: "Profile API regression verification evidence recorded.",
            evidence: [{ key: passingEvidenceData.evidence.key }],
            artifacts: [{ key: patchArtifactData.artifact.key }],
            recommendations: [
              {
                kind: "close",
                disposition: "resolved",
                reason: "verification evidence recorded",
              },
            ],
          }),
          "--idempotency-key",
          "e2e-verification-result-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const verificationResultData =
      verificationResult.data as StageResultSubmitData;

    const close = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "close",
          itemCreateData.item.key,
          "--disposition",
          "resolved",
          "--reason",
          "verification evidence recorded",
          "--idempotency-key",
          "e2e-close-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const closeData = close.data as ItemMutationData;
    expect(closeData.item.status).toBe("closed");
    expect(closeData.disposition).toBe("resolved");

    const signalShow = parseJsonEnvelope(
      await runOpenLoop(
        ["signal", "show", signalAddData.signal.key, "--json"],
        {
          cwd,
        },
      ),
    );
    const signalShowData = signalShow.data as SignalShowData;
    expect(signalShowData.signal).toMatchObject({
      key: signalAddData.signal.key,
      disposition: "linked",
      dedupe_key: "ci:npm-test:profile-api:2026-06-15",
    });
    expect(signalShowData.linked_items[0]).toMatchObject({
      key: itemCreateData.item.key,
      status: "closed",
    });

    const itemShow = parseJsonEnvelope(
      await runOpenLoop(["item", "show", itemCreateData.item.key, "--json"], {
        cwd,
      }),
    );
    const itemShowData = itemShow.data as ItemShowData;
    expect(itemShowData.item).toMatchObject({
      key: itemCreateData.item.key,
      stage: "verifying",
      status: "closed",
      close: {
        disposition: "resolved",
      },
    });
    expect(itemShowData.evidence.map((entry) => entry.key).sort()).toEqual([
      "evidence-20260615-profile-test-failing",
      "evidence-20260615-profile-test-passing",
    ]);
    expect(itemShowData.artifacts.map((entry) => entry.key)).toEqual([
      "artifact-20260615-profile-fix-patch",
    ]);
    expect(itemShowData.latest_stage_result?.id).toBe(
      verificationResultData.stage_result.id,
    );

    const openItems = parseJsonEnvelope(
      await runOpenLoop(["item", "list", "--open", "--json"], { cwd }),
    );
    expect((openItems.data as ItemListData).items).toEqual([]);

    const finalAgenda = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd }),
    );
    expect((finalAgenda.data as AgendaListData).entries).toEqual([]);

    const report = parseJsonEnvelope(
      await runOpenLoop(["report", "open", "--json"], { cwd }),
    );
    const reportData = report.data as OpenReportData;
    expect(reportData.counts).toMatchObject({
      open_items: 0,
      unprocessed_signals: 0,
      evidence_records: 2,
      artifact_records: 1,
      validation_blockers: 0,
    });
    expect(reportData.open_items).toEqual([]);
    expect(reportData.unprocessed_signals).toEqual([]);

    const validation = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "all", "--json"], { cwd }),
    );
    expect(validation.data.valid).toBe(true);
  }, 15000);
});

type SignalAddData = {
  signal: {
    key: string;
    disposition: string;
    dedupe_key?: string;
  };
};

type SignalShowData = {
  signal: {
    key: string;
    disposition: string;
    dedupe_key?: string;
  };
  linked_items: Array<{
    key: string;
    status: string;
  }>;
};

type ItemCreateData = {
  item: {
    key: string;
    stage: string;
    status: string;
    linked_signal_count: number;
  };
  linked_signals: Array<{
    key: string;
    disposition: string;
  }>;
};

type ItemListData = {
  items: unknown[];
};

type ItemShowData = {
  item: {
    key: string;
    stage: string;
    status: string;
    close?: {
      disposition: string;
    };
  };
  evidence: Array<{
    key: string;
  }>;
  artifacts: Array<{
    key: string;
  }>;
  latest_stage_result: {
    id: string;
  } | null;
};

type ItemMutationData = {
  item: {
    stage: string;
    status: string;
  };
  disposition?: string;
};

type EvidenceAddData = {
  evidence: {
    key: string;
    status: string;
  };
};

type ArtifactAddData = {
  artifact: {
    key: string;
  };
};

type StagePrepareData = {
  context_pack: {
    path: string;
  };
};

type StageResultSubmitData = {
  stage_result: {
    id: string;
    recommendations: Array<{
      kind: string;
      to?: string;
    }>;
  };
};

type AgendaListData = {
  entries: Array<{
    kind: string;
    object_key: string | null;
    suggested_commands: string[];
  }>;
};

type OpenReportData = {
  counts: {
    open_items: number;
    unprocessed_signals: number;
    evidence_records: number;
    artifact_records: number;
    validation_blockers: number;
  };
  open_items: unknown[];
  unprocessed_signals: unknown[];
};
