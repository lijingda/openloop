import { mkdir, mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, expect, test } from "vitest";

import { OpenLoopError } from "../../../src/domain/errors.js";
import {
  resolveAnchorForCommand,
  resolveAnchorForInit,
} from "../../../src/storage/discovery.js";

describe("storage workbench discovery", () => {
  test("init resolves --root before OPENLOOP_ROOT and accepts .openloop anchors", async () => {
    const cwd = await tempDir();
    const explicitAnchor = join(cwd, "explicit", ".openloop");

    const resolution = resolveAnchorForInit({
      cwd,
      rootFlag: explicitAnchor,
      envRoot: join(cwd, "env-root"),
      envHome: join(cwd, "home"),
    });

    expect(resolution).toMatchObject({
      projectRoot: dirname(explicitAnchor),
      anchor: explicitAnchor,
      source: "flag",
      discovery: {
        cwd,
        root: explicitAnchor,
        env_root: join(cwd, "env-root"),
        env_home: join(cwd, "home"),
      },
    });
  });

  test("command discovery walks upward from nested directories", async () => {
    const workspace = await tempDir();
    const nested = join(workspace, "packages", "api", "src");
    const anchor = join(workspace, ".openloop");
    await mkdir(nested, { recursive: true });
    await mkdir(anchor);

    await expect(resolveAnchorForCommand({ cwd: nested })).resolves.toEqual({
      projectRoot: workspace,
      anchor,
      source: "walk",
      discovery: {
        cwd: nested,
      },
    });
  });

  test("command root overrides resolve relative to cwd without touching the filesystem", async () => {
    const cwd = await tempDir();

    await expect(
      resolveAnchorForCommand({
        cwd,
        rootFlag: "flag-root",
        envRoot: "env-root",
      }),
    ).resolves.toMatchObject({
      projectRoot: resolve(cwd, "flag-root"),
      anchor: join(resolve(cwd, "flag-root"), ".openloop"),
      source: "flag",
    });

    await expect(
      resolveAnchorForCommand({
        cwd,
        envRoot: "env-root",
      }),
    ).resolves.toMatchObject({
      projectRoot: resolve(cwd, "env-root"),
      anchor: join(resolve(cwd, "env-root"), ".openloop"),
      source: "env",
    });
  });

  test("missing command discovery reports deterministic workbench details", async () => {
    const cwd = await tempDir();

    const error = await expectOpenLoopRejection(
      resolveAnchorForCommand({
        cwd,
        envHome: "isolated-home",
      }),
    );

    expect(error.code).toBe("workbench_not_found");
    expect(error.details).toMatchObject({
      cwd,
      env_home: "isolated-home",
    });
  });
});

async function tempDir(): Promise<string> {
  return realpath(await mkdtemp(join(tmpdir(), "openloop-unit-")));
}

async function expectOpenLoopRejection(
  promise: Promise<unknown>,
): Promise<OpenLoopError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(OpenLoopError);
    return error as OpenLoopError;
  }

  throw new Error("Expected OpenLoopError rejection.");
}
