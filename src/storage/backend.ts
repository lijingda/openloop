import { homedir } from "node:os";
import { join, resolve } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import type {
  BackendType,
  OpenLoopConfig,
  OpenLoopProject,
} from "../domain/schemas/workbench.js";
import type { AnchorResolution } from "./discovery.js";

export type ImplementedBackendType = "workspace" | "user";
export type BackendLocality = "workspace" | "user" | "shared" | "custom";
export type SyncStatus =
  | "not_applicable"
  | "clean"
  | "pull_required"
  | "push_required"
  | "conflict"
  | "unknown";

export type BackendMetadata = {
  type: ImplementedBackendType;
  anchor: string;
  state_root: string;
  locality: BackendLocality;
  shared: boolean;
  sync: {
    capable: boolean;
    status: SyncStatus;
  };
  state_home?: string;
  state_home_source?: "default" | "OPENLOOP_HOME";
};

export type ResolvedBackend = {
  type: ImplementedBackendType;
  stateRoot: string;
  metadata: BackendMetadata;
};

export function resolveConfiguredBackend(input: {
  resolution: AnchorResolution;
  project: OpenLoopProject;
  config: OpenLoopConfig;
}): ResolvedBackend {
  switch (input.config.backend.type) {
    case "workspace":
      return resolveWorkspaceBackend(input.resolution.anchor);
    case "user":
      return resolveUserBackend(input.resolution, input.project);
    case "git":
    case "custom":
      throw unsupportedBackend(input.config.backend.type);
  }
}

export function isImplementedBackend(
  backendType: BackendType,
): backendType is ImplementedBackendType {
  return backendType === "workspace" || backendType === "user";
}

export function unsupportedBackend(backendType: BackendType): OpenLoopError {
  return new OpenLoopError({
    code: "unsupported_backend",
    message:
      "Only workspace and user backends are implemented. git and custom backends are later scope.",
    details: {
      configured_backend: backendType,
      implemented_backends: ["workspace", "user"],
      later_backends: ["git", "custom"],
    },
    suggestedCommands: [
      "openloop init --backend workspace",
      "openloop init --backend user",
      "openloop validate --check backend --json",
    ],
    validValues: { backends: ["workspace", "user", "git", "custom"] },
  });
}

function resolveWorkspaceBackend(anchor: string): ResolvedBackend {
  const stateRoot = join(anchor, "state");
  return {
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
  };
}

function resolveUserBackend(
  resolution: AnchorResolution,
  project: OpenLoopProject,
): ResolvedBackend {
  const home = resolveOpenLoopHome(resolution);
  const stateRoot = join(home.path, "workbenches", project.id, "state");

  return {
    type: "user",
    stateRoot,
    metadata: {
      type: "user",
      anchor: resolution.anchor,
      state_root: stateRoot,
      state_home: home.path,
      state_home_source: home.source,
      locality: "user",
      shared: false,
      sync: {
        capable: false,
        status: "not_applicable",
      },
    },
  };
}

function resolveOpenLoopHome(resolution: AnchorResolution): {
  path: string;
  source: "default" | "OPENLOOP_HOME";
} {
  if (resolution.discovery.env_home) {
    return {
      path: resolve(resolution.discovery.cwd, resolution.discovery.env_home),
      source: "OPENLOOP_HOME",
    };
  }

  return {
    path: join(homedir(), ".openloop"),
    source: "default",
  };
}
