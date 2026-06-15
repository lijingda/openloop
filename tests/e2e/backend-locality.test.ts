import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  expectSuccessful,
  parseJsonEnvelope,
  pathExists,
  readEventsAtStateRoot,
  runOpenLoop,
  tempDir,
  writeSignalFixture,
} from "../support/workbench.js";

describe("backend locality e2e", () => {
  test("user backend resolves from nested and explicit roots without writing workspace state", async () => {
    const workspace = await tempDir();
    const nested = join(workspace, "packages", "api");
    const runnerCwd = await tempDir();
    const wrongRoot = await tempDir();
    const openloopHome = await tempDir();
    const env = { OPENLOOP_HOME: openloopHome };
    await mkdir(nested, { recursive: true });

    await expectSuccessful(
      runOpenLoop(["init", "--backend", "user"], { cwd: workspace, env }),
    );
    const workspaceStatus = parseJsonEnvelope(
      await runOpenLoop(["status", "--json"], { cwd: workspace, env }),
    );
    const stateRoot = workspaceStatus.meta.workbench.state_root as string;
    expect(stateRoot).toContain(openloopHome);
    expect(await pathExists(join(workspace, ".openloop", "state"))).toBe(false);

    const nestedStatus = parseJsonEnvelope(
      await runOpenLoop(["status", "--json"], { cwd: nested, env }),
    );
    expect(nestedStatus.meta.workbench.anchor).toBe(
      join(workspace, ".openloop"),
    );
    expect(nestedStatus.meta.workbench.state_root).toBe(stateRoot);

    const signalFile = await writeSignalFixture(workspace, {
      key: "signal-20260615-backend-locality",
      summary: "Nested CLI invocation should write to the user backend root.",
      source: {
        kind: "monitor",
        ref: "monitors/backend-locality.json",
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
          "backend-locality-signal-001",
          "--json",
        ],
        { cwd: nested, env },
      ),
    );
    const signalAddData = signalAdd.data as SignalAddData;
    await expect(
      stat(join(stateRoot, "signals", `${signalAddData.signal.id}.json`)),
    ).resolves.toBeTruthy();
    expect(await pathExists(join(workspace, ".openloop", "state"))).toBe(false);

    const envRootStatus = parseJsonEnvelope(
      await runOpenLoop(["status", "--json"], {
        cwd: runnerCwd,
        env: { ...env, OPENLOOP_ROOT: workspace },
      }),
    );
    expect(envRootStatus.meta.workbench.anchor).toBe(
      join(workspace, ".openloop"),
    );
    expect(envRootStatus.meta.workbench.state_root).toBe(stateRoot);

    const explicitRootStatus = parseJsonEnvelope(
      await runOpenLoop(["status", "--root", workspace, "--json"], {
        cwd: runnerCwd,
        env: { ...env, OPENLOOP_ROOT: wrongRoot },
      }),
    );
    expect(explicitRootStatus.meta.workbench.anchor).toBe(
      join(workspace, ".openloop"),
    );
    expect(explicitRootStatus.meta.workbench.state_root).toBe(stateRoot);

    const replay = parseJsonEnvelope(
      await runOpenLoop(
        [
          "signal",
          "add",
          "--file",
          signalFile,
          "--idempotency-key",
          "backend-locality-signal-001",
          "--json",
        ],
        { cwd: runnerCwd, env: { ...env, OPENLOOP_ROOT: workspace } },
      ),
    );
    expect(replay.meta.event_id).toBe(signalAdd.meta.event_id);
    expect(replay.meta.idempotent_replay).toBe(true);
    expect(
      (await readEventsAtStateRoot(stateRoot)).filter(
        (event) => event.kind === "signal.add",
      ),
    ).toHaveLength(1);
  });
});

type SignalAddData = {
  signal: {
    id: string;
  };
};
