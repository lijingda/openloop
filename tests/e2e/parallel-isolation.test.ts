import { stat } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  expectSuccessful,
  parseJsonEnvelope,
  readEventsAtStateRoot,
  runOpenLoop,
  tempDir,
  writeSignalFixture,
} from "../support/workbench.js";

describe("parallel workbench isolation e2e", () => {
  test("keeps concurrent user-backend projects isolated even with matching keys", async () => {
    const [left, right] = await Promise.all([
      exerciseIsolatedUserBackend("left"),
      exerciseIsolatedUserBackend("right"),
    ]);

    expect(left.cwd).not.toBe(right.cwd);
    expect(left.openloopHome).not.toBe(right.openloopHome);
    expect(left.stateRoot).not.toBe(right.stateRoot);
    expect(left.signalId).not.toBe(right.signalId);
    expect(left.eventId).not.toBe(right.eventId);
    expect(left.signalKeys).toEqual(["signal-20260615-parallel-isolation"]);
    expect(right.signalKeys).toEqual(["signal-20260615-parallel-isolation"]);
  });
});

async function exerciseIsolatedUserBackend(label: string): Promise<{
  cwd: string;
  openloopHome: string;
  stateRoot: string;
  signalId: string;
  eventId: string;
  signalKeys: string[];
}> {
  const cwd = await tempDir();
  const openloopHome = await tempDir();
  const env = { OPENLOOP_HOME: openloopHome };

  await expectSuccessful(
    runOpenLoop(["init", "--backend", "user"], { cwd, env }),
  );
  const signalFile = await writeSignalFixture(cwd, {
    key: "signal-20260615-parallel-isolation",
    summary: `Concurrent project ${label} should keep state isolated.`,
    source: {
      kind: "monitor",
      ref: `monitors/${label}.json`,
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
        "parallel-signal-001",
        "--json",
      ],
      { cwd, env },
    ),
  );
  const signalAddData = signalAdd.data as SignalAddData;
  const stateRoot = signalAdd.meta.workbench.state_root as string;
  await expect(
    stat(join(stateRoot, "signals", `${signalAddData.signal.id}.json`)),
  ).resolves.toBeTruthy();

  const replay = parseJsonEnvelope(
    await runOpenLoop(
      [
        "signal",
        "add",
        "--file",
        signalFile,
        "--idempotency-key",
        "parallel-signal-001",
        "--json",
      ],
      { cwd, env },
    ),
  );
  expect(replay.meta.event_id).toBe(signalAdd.meta.event_id);
  expect(replay.meta.idempotent_replay).toBe(true);

  const events = await readEventsAtStateRoot(stateRoot);
  expect(events.filter((event) => event.kind === "signal.add")).toHaveLength(1);

  return {
    cwd,
    openloopHome,
    stateRoot,
    signalId: signalAddData.signal.id,
    eventId: signalAdd.meta.event_id as string,
    signalKeys: events
      .filter((event) => event.kind === "signal.add")
      .map((event) => event.object_key),
  };
}

type SignalAddData = {
  signal: {
    id: string;
  };
};
