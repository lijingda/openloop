import { readFile, rm, mkdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  expectedStatePaths,
  expectedWorkbenchPaths,
  expectGoldenEnvelope,
  expectSuccessful,
  issueCodes,
  parseJsonEnvelope,
  pathExists,
  readEvents,
  runOpenLoop,
  tempDir,
  writeItemFixture,
  writeSignalFixture,
  writeStageResultFixture,
  type JsonEnvelope,
} from "../../support/workbench.js";

describe("OpenLoop workbench CLI", () => {
  test("prints openloop help from the published wrapper", async () => {
    const cwd = await tempDir();
    const result = await runOpenLoop(["--help"], { cwd });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Usage: openloop");
    expect(result.stdout).toContain("init");
    expect(result.stdout).toContain("status");
    expect(result.stdout).toContain("validate");
  });

  test("prints the package version from both version flags", async () => {
    const cwd = await tempDir();
    const packageJson = JSON.parse(
      await readFile(new URL("../../../package.json", import.meta.url), "utf8"),
    ) as { version: string };

    for (const flag of ["-V", "--version"]) {
      const result = await runOpenLoop([flag], { cwd });

      expect(result.status).toBe(0);
      expect(result.stdout.trim()).toBe(packageJson.version);
      expect(result.stderr).toBe("");
    }
  });

  test("requires an explicit backend for init", async () => {
    const cwd = await tempDir();
    const result = await runOpenLoop(["init"], { cwd });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("backend is required");
  });

  test("initializes the minimal workspace backend layout", async () => {
    const cwd = await tempDir();
    const result = await runOpenLoop(["init", "--backend", "workspace"], {
      cwd,
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Initialized OpenLoop workbench");

    for (const path of expectedWorkbenchPaths(cwd)) {
      await expect(stat(path)).resolves.toBeTruthy();
    }
  });

  test("status --json reports the resolved workspace backend and discovers from nested directories", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );

    const nested = join(cwd, "src", "package");
    await mkdir(nested, { recursive: true });

    const result = await runOpenLoop(["status", "--json"], { cwd: nested });
    const envelope = parseJsonEnvelope(result);

    expect(envelope.ok).toBe(true);
    expect(envelope.data.initialized).toBe(true);
    expect(envelope.meta.command).toBe("status");
    expect(envelope.meta.workbench.backend).toBe("workspace");
    expect(envelope.meta.workbench.anchor).toBe(join(cwd, ".openloop"));
    expect(envelope.meta.workbench.state_root).toBe(
      join(cwd, ".openloop", "state"),
    );
    expect(envelope.data.backend.anchor).toBe(join(cwd, ".openloop"));
    expect(envelope.data.backend.state_root).toBe(
      join(cwd, ".openloop", "state"),
    );
  });

  test("validate --check all --json accepts the minimal workspace structure", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );

    const result = await runOpenLoop(["validate", "--check", "all", "--json"], {
      cwd,
    });
    const envelope = parseJsonEnvelope(result);

    expect(envelope.ok).toBe(true);
    expect(envelope.data.valid).toBe(true);
    expect(envelope.data.checks).toEqual([
      "structure",
      "backend",
      "schema",
      "references",
      "lifecycle",
      "consistency",
    ]);
    expect(envelope.data.issues).toEqual([]);
    expect(envelope.meta.workbench.backend).toBe("workspace");
  });

  test("validate --check consistency reports projections that reference missing events", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-missing-event",
      summary: "Projection consistency should require an event reference.",
    });
    const add = parseJsonEnvelope(
      await runOpenLoop(["signal", "add", "--file", signalFile, "--json"], {
        cwd,
      }),
    );
    const signal = add.data.signal as { id: string };
    const projectionPath = join(
      cwd,
      ".openloop",
      "state",
      "signals",
      `${signal.id}.json`,
    );
    const projection = JSON.parse(
      await readFile(projectionPath, "utf8"),
    ) as Record<string, unknown>;
    projection.last_event_id = "evt_00000000000000000000000000";
    await writeFile(projectionPath, `${JSON.stringify(projection, null, 2)}\n`);

    const validation = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "consistency", "--json"], {
        cwd,
      }),
    );

    expect(validation.data.valid).toBe(false);
    expect(issueCodes(validation)).toContain("missing_projection_event");

    const eventsBefore = await readEvents(cwd);
    const mutation = await runOpenLoop(
      [
        "signal",
        "ignore",
        "signal-20260612-missing-event",
        "--reason",
        "should fail while projection is inconsistent",
        "--json",
      ],
      { cwd },
    );
    const mutationEnvelope = JSON.parse(mutation.stdout) as JsonEnvelope;

    expect(mutation.status).not.toBe(0);
    expect(mutationEnvelope.error?.code).toBe("consistency_error");
    expect(await readEvents(cwd)).toEqual(eventsBefore);
  });

  test("status agenda_entries count matches agenda list entries", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    const signalFile = await writeSignalFixture(cwd, {
      key: "signal-20260612-status-agenda",
      summary: "Status should count every deterministic agenda entry.",
    });
    await expectSuccessful(
      runOpenLoop(["signal", "add", "--file", signalFile, "--json"], { cwd }),
    );
    const itemFile = await writeItemFixture(cwd, {
      key: "loop-20260612-status-agenda",
      name: "Status agenda count",
      summary: "Stage-ready items also remain open agenda entries.",
    });
    await expectSuccessful(
      runOpenLoop(
        [
          "item",
          "create",
          "--from-signal",
          "signal-20260612-status-agenda",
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
          "loop-20260612-status-agenda",
          "--to",
          "diagnosing",
          "--reason",
          "triaged from signal",
          "--json",
        ],
        { cwd },
      ),
    );
    const stageResultFile = await writeStageResultFixture(cwd, {
      schema_version: 1,
      stage: "diagnosing",
      outcome: "completed",
      summary: "Diagnosis recommends codifying a durable fix.",
      recommendations: [
        {
          kind: "transition",
          to: "fixing_or_codifying",
        },
      ],
    });
    await expectSuccessful(
      runOpenLoop(
        [
          "stage",
          "result",
          "submit",
          "loop-20260612-status-agenda",
          "--file",
          stageResultFile,
          "--json",
        ],
        { cwd },
      ),
    );

    const status = parseJsonEnvelope(
      await runOpenLoop(["status", "--json"], { cwd }),
    );
    const agenda = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd }),
    );
    const counts = status.data.counts as { agenda_entries: number };
    const agendaData = agenda.data as { entries: unknown[] };

    expect(agendaData.entries).toHaveLength(1);
    expect(counts.agenda_entries).toBe(agendaData.entries.length);
  });

  test("validate --check backend reports deterministic backend issue codes", async () => {
    async function validateAfter(
      mutate: (cwd: string) => Promise<void>,
    ): Promise<JsonEnvelope> {
      const cwd = await tempDir();
      await expectSuccessful(
        runOpenLoop(["init", "--backend", "workspace"], { cwd }),
      );
      await mutate(cwd);
      return parseJsonEnvelope(
        await runOpenLoop(["validate", "--check", "backend", "--json"], {
          cwd,
        }),
      );
    }

    const unsupported = await validateAfter(async (cwd) => {
      await writeFile(
        join(cwd, ".openloop", "config.json"),
        `${JSON.stringify(
          {
            schema_version: 1,
            backend: {
              type: "git",
            },
          },
          null,
          2,
        )}\n`,
        "utf8",
      );
    });
    expect(unsupported.data.valid).toBe(false);
    expect(issueCodes(unsupported)).toContain("backend_type_unsupported");

    const missingRoot = await validateAfter(async (cwd) => {
      await rm(join(cwd, ".openloop", "state"), {
        recursive: true,
        force: true,
      });
    });
    expect(missingRoot.data.valid).toBe(false);
    expect(issueCodes(missingRoot)).toContain("backend_state_root_missing");

    const missingDirectory = await validateAfter(async (cwd) => {
      await rm(join(cwd, ".openloop", "state", "signals"), {
        recursive: true,
        force: true,
      });
    });
    expect(missingDirectory.data.valid).toBe(false);
    expect(issueCodes(missingDirectory)).toContain("backend_structure_missing");

    const invalidEvents = await validateAfter(async (cwd) => {
      await writeFile(
        join(cwd, ".openloop", "state", "events.jsonl"),
        "not-json\n",
        "utf8",
      );
    });
    expect(invalidEvents.data.valid).toBe(false);
    expect(issueCodes(invalidEvents)).toContain("backend_event_log_invalid");

    const locked = await validateAfter(async (cwd) => {
      await writeFile(join(cwd, ".openloop", "state", "lock"), "{}\n", "utf8");
    });
    expect(locked.data.valid).toBe(false);
    expect(issueCodes(locked)).toContain("backend_lock_unavailable");
  });

  test("initializes user backend state under OPENLOOP_HOME and reports backend metadata", async () => {
    const cwd = await tempDir();
    const openloopHome = await tempDir();
    const env = { OPENLOOP_HOME: openloopHome };

    const init = parseJsonEnvelope(
      await runOpenLoop(["init", "--backend", "user", "--json"], {
        cwd,
        env,
      }),
    );
    const projectId = String((init.data.project as Record<string, unknown>).id);
    const expectedStateRoot = join(
      openloopHome,
      "workbenches",
      projectId,
      "state",
    );

    expect(init.meta.workbench.backend).toBe("user");
    expect(init.meta.workbench.anchor).toBe(join(cwd, ".openloop"));
    expect(init.meta.workbench.state_root).toBe(expectedStateRoot);
    expect(init.data.backend).toMatchObject({
      type: "user",
      anchor: join(cwd, ".openloop"),
      state_root: expectedStateRoot,
      state_home: openloopHome,
      state_home_source: "OPENLOOP_HOME",
      locality: "user",
      shared: false,
      sync: {
        capable: false,
        status: "not_applicable",
      },
    });
    expect(await pathExists(join(cwd, ".openloop", "state"))).toBe(false);
    for (const path of expectedStatePaths(expectedStateRoot)) {
      await expect(stat(path)).resolves.toBeTruthy();
    }

    const nested = join(cwd, "nested", "runner");
    await mkdir(nested, { recursive: true });
    const status = parseJsonEnvelope(
      await runOpenLoop(["status", "--json"], { cwd: nested, env }),
    );
    expect(status.data.backend).toMatchObject({
      type: "user",
      state_root: expectedStateRoot,
      state_home: openloopHome,
      validated: true,
      sync: {
        capable: false,
        status: "not_applicable",
      },
    });

    const validateBackend = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "backend", "--json"], {
        cwd,
        env,
      }),
    );
    expect(validateBackend.data).toMatchObject({
      check: "backend",
      valid: true,
      blocking_issue_count: 0,
      issues: [],
      backend: {
        type: "user",
        state_root: expectedStateRoot,
        validated: true,
      },
    });

    const repeat = parseJsonEnvelope(
      await runOpenLoop(["init", "--backend", "user", "--json"], {
        cwd,
        env,
      }),
    );
    expect(repeat.data.created).toBe(false);

    const mismatch = await runOpenLoop(
      ["init", "--backend", "workspace", "--json"],
      { cwd, env },
    );
    const mismatchEnvelope = JSON.parse(mismatch.stdout) as JsonEnvelope;
    expect(mismatch.status).not.toBe(0);
    expect(mismatchEnvelope.error?.code).toBe("status_conflict");
  });

  test("OPENLOOP_HOME affects user backend storage but not workbench discovery", async () => {
    const cwd = await tempDir();
    const unrelated = await tempDir();
    const openloopHome = await tempDir();
    const env = { OPENLOOP_HOME: openloopHome };

    await expectSuccessful(
      runOpenLoop(["init", "--backend", "user"], { cwd, env }),
    );

    const missing = await runOpenLoop(["status", "--json"], {
      cwd: unrelated,
      env,
    });
    const missingEnvelope = JSON.parse(missing.stdout) as JsonEnvelope;
    expect(missing.status).not.toBe(0);
    expect(missingEnvelope.error?.code).toBe("workbench_not_found");
    expect(missingEnvelope.error?.suggested_commands).toContain(
      "openloop status --root <project-root> --json",
    );
    expect(missingEnvelope.error?.valid_values.root_inputs).toEqual([
      "--root",
      "OPENLOOP_ROOT",
      "current working directory",
    ]);

    const withRoot = parseJsonEnvelope(
      await runOpenLoop(["status", "--json"], {
        cwd: unrelated,
        env: {
          ...env,
          OPENLOOP_ROOT: cwd,
        },
      }),
    );
    expect(withRoot.meta.workbench.anchor).toBe(join(cwd, ".openloop"));
    expect(withRoot.meta.workbench.state_root).toContain(openloopHome);
  });

  test("git and custom backends remain unsupported in Stage 9", async () => {
    for (const backend of ["git", "custom"]) {
      const cwd = await tempDir();
      const result = await runOpenLoop(
        ["init", "--backend", backend, "--json"],
        { cwd },
      );
      const envelope = JSON.parse(result.stdout) as JsonEnvelope;

      expect(result.status).not.toBe(0);
      expect(envelope.error?.code).toBe("unsupported_backend");
      expect(envelope.error?.details.supported_backends).toEqual([
        "workspace",
        "user",
      ]);
      expect(envelope.error?.suggested_commands).toContain(
        "openloop init --backend workspace",
      );
      expect(envelope.error?.valid_values.backends as string[]).toContain(
        backend,
      );
    }
  });

  test("representative JSON envelopes match golden contract fixtures", async () => {
    const workspace = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd: workspace }),
    );

    await expectGoldenEnvelope(
      "status-workspace.json",
      parseJsonEnvelope(
        await runOpenLoop(["status", "--json"], { cwd: workspace }),
      ),
      { workspace },
    );

    const signalFile = await writeSignalFixture(workspace, {
      key: "signal-golden-contract",
      summary: "Golden contract should pin signal add JSON.",
      source: {
        kind: "test",
        ref: "golden",
      },
      dedupe_key: "golden:signal",
    });
    await expectGoldenEnvelope(
      "signal-add-workspace.json",
      parseJsonEnvelope(
        await runOpenLoop(
          [
            "signal",
            "add",
            "--file",
            signalFile,
            "--idempotency-key",
            "golden-signal-001",
            "--json",
          ],
          { cwd: workspace },
        ),
      ),
      { workspace },
    );

    const userWorkspace = await tempDir();
    const openloopHome = await tempDir();
    const env = { OPENLOOP_HOME: openloopHome };
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "user"], {
        cwd: userWorkspace,
        env,
      }),
    );
    await expectGoldenEnvelope(
      "validate-backend-user.json",
      parseJsonEnvelope(
        await runOpenLoop(["validate", "--check", "backend", "--json"], {
          cwd: userWorkspace,
          env,
        }),
      ),
      { workspace: userWorkspace, openloopHome },
    );

    const unsupportedWorkspace = await tempDir();
    const unsupported = await runOpenLoop(
      ["init", "--backend", "git", "--json"],
      { cwd: unsupportedWorkspace },
    );
    expect(unsupported.status).not.toBe(0);
    await expectGoldenEnvelope(
      "unsupported-backend-error.json",
      JSON.parse(unsupported.stdout) as unknown,
      { workspace: unsupportedWorkspace },
    );
  });

  test("--root and OPENLOOP_ROOT resolve workbenches, with --root taking precedence", async () => {
    const envRoot = await tempDir();
    const flagRoot = await tempDir();
    const unrelated = await tempDir();

    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd: envRoot }),
    );
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd: flagRoot }),
    );

    const envOnly = parseJsonEnvelope(
      await runOpenLoop(["status", "--json"], {
        cwd: unrelated,
        env: { OPENLOOP_ROOT: envRoot },
      }),
    );
    expect(envOnly.meta.workbench.anchor).toBe(join(envRoot, ".openloop"));

    const flagWins = parseJsonEnvelope(
      await runOpenLoop(["status", "--root", flagRoot, "--json"], {
        cwd: unrelated,
        env: { OPENLOOP_ROOT: envRoot },
      }),
    );
    expect(flagWins.meta.workbench.anchor).toBe(join(flagRoot, ".openloop"));
  });
});
