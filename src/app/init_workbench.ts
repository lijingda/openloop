import { mkdir, stat, writeFile } from "node:fs/promises";
import { basename } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import { makeId } from "../domain/ids.js";
import type { WorkbenchMeta } from "../domain/response.js";
import {
  normalizeWorkflowProfile,
  parseWorkflowProfile,
} from "../domain/stage.js";
import type { ImplementedBackendType } from "../storage/backend.js";
import type {
  OpenLoopConfig,
  OpenLoopProject,
} from "../domain/schemas/workbench.js";
import { backendTypeSchema } from "../domain/schemas/workbench.js";
import { writeJsonAtomic } from "../io/json_file.js";
import { resolveAnchorForInit, type RootInputs } from "../storage/discovery.js";
import type { LoopEvent } from "../storage/event_log.js";
import { runMutation } from "../storage/mutation_runner.js";
import { workbenchPaths } from "../storage/paths.js";
import { loadWorkbench, toWorkbenchMeta } from "../storage/workbench.js";
import { validateResolvedWorkbench } from "./validate_workbench.js";

export type InitWorkbenchData = {
  initialized: true;
  created: boolean;
  project: {
    id: string;
    name: string;
  };
  backend: {
    type: ImplementedBackendType;
    anchor: string;
    state_root: string;
    state_home?: string;
    state_home_source?: "default" | "OPENLOOP_HOME";
    locality: "workspace" | "user" | "shared" | "custom";
    shared: boolean;
    sync: {
      capable: boolean;
      status: string;
    };
  };
  workflow_profile: NonNullable<OpenLoopConfig["workflow_profile"]>;
  created_paths: string[];
};

export type InitWorkbenchResult = {
  data: InitWorkbenchData;
  workbench: WorkbenchMeta;
  eventId?: string;
};

export async function initWorkbench(input: {
  roots: RootInputs;
  backend?: string;
  workflowProfile?: string;
}): Promise<InitWorkbenchResult> {
  if (!input.backend) {
    throw new OpenLoopError({
      code: "invalid_input",
      message:
        "backend is required. Use --backend workspace or --backend user. Later backend choices include git and custom.",
      details: {
        required_option: "--backend",
        supported_backends: ["workspace", "user"],
        later_backends: ["git", "custom"],
        discovery: input.roots,
      },
      suggestedCommands: [
        "openloop init --backend workspace",
        "openloop init --backend user",
      ],
      validValues: { backends: backendTypeSchema.options },
    });
  }

  const requestedBackend = parseImplementedBackend(input.backend);
  const requestedWorkflowProfile = input.workflowProfile
    ? parseWorkflowProfile(input.workflowProfile)
    : undefined;
  const workflowProfile = normalizeWorkflowProfile(requestedWorkflowProfile);

  if (!requestedBackend) {
    throw new OpenLoopError({
      code: "unsupported_backend",
      message:
        "Only --backend workspace and --backend user are implemented. git and custom backends are later scope.",
      details: {
        requested_backend: input.backend,
        supported_backends: ["workspace", "user"],
        later_backends: ["git", "custom"],
        discovery: input.roots,
      },
      suggestedCommands: [
        "openloop init --backend workspace",
        "openloop init --backend user",
      ],
      validValues: { backends: backendTypeSchema.options },
    });
  }

  const resolution = resolveAnchorForInit(input.roots);
  const paths = workbenchPaths(resolution.anchor);

  if (await pathExists(paths.anchor)) {
    const existingContext = await loadWorkbench(resolution);
    if (existingContext.backend !== requestedBackend) {
      throw new OpenLoopError({
        code: "status_conflict",
        message:
          "OpenLoop workbench already exists with a different backend. Export/import migration must be explicit.",
        details: {
          requested_backend: requestedBackend,
          configured_backend: existingContext.backend,
          suggested_commands: [
            "openloop export --out openloop-export.jsonl --json",
            `openloop init --backend ${existingContext.backend}`,
          ],
        },
        suggestedCommands: [
          "openloop export --out openloop-export.jsonl --json",
          "openloop import --file openloop-export.jsonl --dry-run --json",
          "openloop status --json",
        ],
        validValues: { backends: backendTypeSchema.options },
      });
    }
    const configuredWorkflowProfile = normalizeWorkflowProfile(
      existingContext.config.workflow_profile,
    );
    if (
      requestedWorkflowProfile &&
      configuredWorkflowProfile !== requestedWorkflowProfile
    ) {
      throw new OpenLoopError({
        code: "status_conflict",
        message:
          "OpenLoop workbench already exists with a different workflow profile.",
        details: {
          requested_workflow_profile: requestedWorkflowProfile,
          configured_workflow_profile: configuredWorkflowProfile,
        },
        suggestedCommands: [
          "openloop status --json",
          "openloop validate --check all --json",
        ],
      });
    }

    const validation = await validateResolvedWorkbench(existingContext);

    if (!validation.valid) {
      throw new OpenLoopError({
        code: "schema_invalid",
        message:
          "OpenLoop workbench already exists but is not valid. Run openloop validate --check all --json.",
        details: { issues: validation.issues },
        suggestedCommands: ["openloop validate --check all --json"],
      });
    }

    return {
      data: {
        initialized: true,
        created: false,
        project: {
          id: existingContext.project.id,
          name: existingContext.project.name,
        },
        backend: {
          ...existingContext.backendMetadata,
        },
        workflow_profile: configuredWorkflowProfile,
        created_paths: [],
      },
      workbench: toWorkbenchMeta(existingContext),
    };
  }

  const now = new Date().toISOString();
  const project: OpenLoopProject = {
    schema_version: 1,
    id: makeId("proj"),
    name: projectNameFromRoot(resolution.projectRoot),
    created_at: now,
  };
  const config: OpenLoopConfig = {
    schema_version: 1,
    backend: {
      type: requestedBackend,
    },
    workflow_profile: workflowProfile,
  };

  const createdPaths = await createAnchorLayout(paths);
  await writeJsonAtomic(paths.projectFile, project);
  await writeJsonAtomic(paths.configFile, config);
  createdPaths.push(paths.projectFile, paths.configFile);

  const context = await loadWorkbench(resolution);
  createdPaths.push(...(await createStateLayout(context.paths)));
  const mutation = await runMutation(context, "init", async () => {
    const event: LoopEvent = {
      id: makeId("evt"),
      kind: "workbench.init",
      created_at: new Date().toISOString(),
      object_type: "workbench",
      object_id: project.id,
      object_key: null,
      summary: `Initialized ${requestedBackend} backend workbench.`,
      before: null,
      after: {
        project_id: project.id,
        backend: requestedBackend,
        anchor: context.anchor,
        state_root: context.stateRoot,
      },
      idempotency_key: null,
      request_fingerprint: null,
    };

    return {
      data: {
        initialized: true as const,
        created: true,
        project: {
          id: project.id,
          name: project.name,
        },
        backend: {
          ...context.backendMetadata,
        },
        workflow_profile: workflowProfile,
        created_paths: createdPaths,
      },
      event,
    };
  });

  return {
    data: mutation.data,
    workbench: toWorkbenchMeta(context),
    ...(mutation.eventId ? { eventId: mutation.eventId } : {}),
  };
}

function parseImplementedBackend(
  backend: string,
): ImplementedBackendType | undefined {
  if (backend === "workspace" || backend === "user") {
    return backend;
  }

  return undefined;
}

async function createAnchorLayout(
  paths: ReturnType<typeof workbenchPaths>,
): Promise<string[]> {
  const createdPaths: string[] = [];

  await mkdir(paths.anchor, { recursive: true });
  createdPaths.push(paths.anchor);

  for (const directory of paths.anchorDirectories) {
    await mkdir(directory, { recursive: true });
    createdPaths.push(directory);
  }

  return createdPaths;
}

async function createStateLayout(
  paths: ReturnType<typeof workbenchPaths>,
): Promise<string[]> {
  const createdPaths: string[] = [];

  await mkdir(paths.stateRoot, { recursive: true });
  createdPaths.push(paths.stateRoot);

  for (const directory of paths.stateDirectories) {
    await mkdir(directory, { recursive: true });
    createdPaths.push(directory);
  }

  await writeFile(paths.eventsFile, "", { encoding: "utf8", flag: "wx" });
  createdPaths.push(paths.eventsFile);

  return createdPaths;
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

function projectNameFromRoot(projectRoot: string): string {
  return basename(projectRoot) || "openloop";
}
