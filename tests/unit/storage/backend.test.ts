import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";

import { OpenLoopError } from "../../../src/domain/errors.js";
import type {
  OpenLoopConfig,
  OpenLoopProject,
} from "../../../src/domain/schemas/workbench.js";
import { resolveConfiguredBackend } from "../../../src/storage/backend.js";
import type { AnchorResolution } from "../../../src/storage/discovery.js";

const project: OpenLoopProject = {
  schema_version: 1,
  id: "proj_01ARZ3NDEKTSV4RRFFQ69G5FAV",
  name: "Backend unit project",
  created_at: "2026-06-15T00:00:00.000Z",
};

describe("storage backend resolution", () => {
  test("workspace backend stores state under the project anchor", () => {
    const projectRoot = resolve("repo", "project");
    const resolution = anchorResolution(projectRoot, projectRoot);
    const anchor = join(projectRoot, ".openloop");
    const stateRoot = join(anchor, "state");

    expect(
      resolveConfiguredBackend({
        resolution,
        project,
        config: config("workspace"),
      }),
    ).toEqual({
      type: "workspace",
      stateRoot,
      metadata: {
        type: "workspace",
        anchor,
        state_root: stateRoot,
        locality: "workspace",
        shared: false,
        sync: {
          capable: false,
          status: "not_applicable",
        },
      },
    });
  });

  test("user backend scopes state under OPENLOOP_HOME and project id", () => {
    const projectRoot = resolve("repo", "project");
    const runnerCwd = resolve("runner");
    const resolution = anchorResolution(projectRoot, runnerCwd, {
      env_home: "custom-openloop-home",
    });
    const expectedHome = resolve(runnerCwd, "custom-openloop-home");
    const expectedStateRoot = join(
      expectedHome,
      "workbenches",
      project.id,
      "state",
    );

    expect(
      resolveConfiguredBackend({
        resolution,
        project,
        config: config("user"),
      }),
    ).toEqual({
      type: "user",
      stateRoot: expectedStateRoot,
      metadata: {
        type: "user",
        anchor: join(projectRoot, ".openloop"),
        state_root: expectedStateRoot,
        state_home: expectedHome,
        state_home_source: "OPENLOOP_HOME",
        locality: "user",
        shared: false,
        sync: {
          capable: false,
          status: "not_applicable",
        },
      },
    });
  });

  test("git and custom backends fail closed with deterministic guidance", () => {
    const projectRoot = resolve("repo", "project");
    const resolution = anchorResolution(projectRoot, projectRoot);

    for (const backend of ["git", "custom"] as const) {
      const error = expectOpenLoopError(() =>
        resolveConfiguredBackend({
          resolution,
          project,
          config: config(backend),
        }),
      );

      expect(error.code).toBe("unsupported_backend");
      expect(error.details).toEqual({
        configured_backend: backend,
        implemented_backends: ["workspace", "user"],
        later_backends: ["git", "custom"],
      });
    }
  });
});

function anchorResolution(
  projectRoot: string,
  cwd: string,
  discovery: Partial<AnchorResolution["discovery"]> = {},
): AnchorResolution {
  return {
    projectRoot,
    anchor: join(projectRoot, ".openloop"),
    source: "walk",
    discovery: {
      cwd,
      ...discovery,
    },
  };
}

function config(backend: OpenLoopConfig["backend"]["type"]): OpenLoopConfig {
  return {
    schema_version: 1,
    backend: {
      type: backend,
    },
  };
}

function expectOpenLoopError(action: () => unknown): OpenLoopError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(OpenLoopError);
    return error as OpenLoopError;
  }

  throw new Error("Expected OpenLoopError.");
}
