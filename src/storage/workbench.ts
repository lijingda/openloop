import { dirname } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import type { WorkbenchMeta } from "../domain/response.js";
import {
  configSchema,
  type OpenLoopConfig,
  type OpenLoopProject,
  projectSchema,
} from "../domain/schemas/workbench.js";
import { readJsonFile } from "../io/json_file.js";
import {
  resolveConfiguredBackend,
  type BackendMetadata,
  type ImplementedBackendType,
} from "./backend.js";
import type { AnchorResolution } from "./discovery.js";
import { workbenchPaths, type WorkbenchPaths } from "./paths.js";

export type WorkbenchContext = {
  projectRoot: string;
  anchor: string;
  stateRoot: string;
  project: OpenLoopProject;
  config: OpenLoopConfig;
  backend: ImplementedBackendType;
  backendMetadata: BackendMetadata;
  paths: WorkbenchPaths;
};

export async function loadWorkbench(
  resolution: AnchorResolution,
): Promise<WorkbenchContext> {
  const paths = workbenchPaths(resolution.anchor);
  const project = await readProject(paths.projectFile);
  const config = await readConfig(paths.configFile);
  const backend = resolveConfiguredBackend({
    resolution,
    project,
    config,
  });
  const resolvedPaths = workbenchPaths(resolution.anchor, backend.stateRoot);

  return {
    projectRoot: dirname(paths.anchor),
    anchor: paths.anchor,
    stateRoot: backend.stateRoot,
    project,
    config,
    backend: backend.type,
    backendMetadata: backend.metadata,
    paths: resolvedPaths,
  };
}

export function toWorkbenchMeta(context: WorkbenchContext): WorkbenchMeta {
  return {
    project_id: context.project.id,
    backend: context.backend,
    anchor: context.anchor,
    state_root: context.stateRoot,
  };
}

async function readProject(path: string): Promise<OpenLoopProject> {
  let raw: unknown;

  try {
    raw = await readJsonFile(path);
  } catch (error) {
    throw new OpenLoopError({
      code: "workbench_not_found",
      message: "OpenLoop project.json was not found or could not be read.",
      details: {
        path,
        cause: error instanceof Error ? error.message : String(error),
      },
      suggestedCommands: [
        "openloop init --backend workspace",
        "openloop init --backend user",
        "openloop status --root <project-root> --json",
      ],
    });
  }

  const parsed = projectSchema.safeParse(raw);
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "schema_invalid",
      message: "OpenLoop project.json is invalid.",
      details: { path, issues: parsed.error.issues },
      suggestedCommands: ["openloop validate --check all --json"],
    });
  }

  return parsed.data;
}

async function readConfig(path: string): Promise<OpenLoopConfig> {
  let raw: unknown;

  try {
    raw = await readJsonFile(path);
  } catch (error) {
    throw new OpenLoopError({
      code: "backend_error",
      message:
        "OpenLoop backend configuration is missing. Backend configuration is required.",
      details: {
        path,
        cause: error instanceof Error ? error.message : String(error),
      },
      suggestedCommands: [
        "openloop init --backend workspace",
        "openloop init --backend user",
        "openloop validate --check backend --json",
      ],
      validValues: { backends: ["workspace", "user", "git", "custom"] },
    });
  }

  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "schema_invalid",
      message: "OpenLoop config.json is invalid.",
      details: { path, issues: parsed.error.issues },
      suggestedCommands: ["openloop validate --check backend --json"],
      validValues: { backends: ["workspace", "user", "git", "custom"] },
    });
  }

  return parsed.data;
}
