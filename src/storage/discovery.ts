import { stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

import { OpenLoopError } from "../domain/errors.js";

export type RootSource = "flag" | "env" | "walk" | "default";

export type RootInputs = {
  cwd: string;
  rootFlag?: string;
  envRoot?: string;
  envHome?: string;
};

export type AnchorResolution = {
  projectRoot: string;
  anchor: string;
  source: RootSource;
  discovery: {
    cwd: string;
    root?: string;
    env_root?: string;
    env_home?: string;
  };
};

export async function resolveAnchorForCommand(
  inputs: RootInputs,
): Promise<AnchorResolution> {
  if (inputs.rootFlag) {
    return rootToAnchor(inputs.cwd, inputs.rootFlag, "flag", inputs);
  }

  if (inputs.envRoot) {
    return rootToAnchor(inputs.cwd, inputs.envRoot, "env", inputs);
  }

  const anchor = await walkForAnchor(inputs.cwd);
  if (!anchor) {
    throw new OpenLoopError({
      code: "workbench_not_found",
      message:
        "OpenLoop workbench not found. Run openloop init --backend workspace or pass --root.",
      details: discoveryDetails(inputs),
      suggestedCommands: [
        "openloop init --backend workspace",
        "openloop init --backend user",
        "openloop status --root <project-root> --json",
      ],
      validValues: {
        root_inputs: ["--root", "OPENLOOP_ROOT", "current working directory"],
        backends: ["workspace", "user", "git", "custom"],
      },
    });
  }

  return {
    projectRoot: dirname(anchor),
    anchor,
    source: "walk",
    discovery: discoveryDetails(inputs),
  };
}

export function resolveAnchorForInit(inputs: RootInputs): AnchorResolution {
  if (inputs.rootFlag) {
    return rootToAnchor(inputs.cwd, inputs.rootFlag, "flag", inputs);
  }

  if (inputs.envRoot) {
    return rootToAnchor(inputs.cwd, inputs.envRoot, "env", inputs);
  }

  return rootToAnchor(inputs.cwd, inputs.cwd, "default", inputs);
}

function rootToAnchor(
  cwd: string,
  rootInput: string,
  source: RootSource,
  inputs: RootInputs,
): AnchorResolution {
  const absoluteRoot = resolve(cwd, rootInput);
  const anchor =
    basename(absoluteRoot) === ".openloop"
      ? absoluteRoot
      : join(absoluteRoot, ".openloop");

  return {
    projectRoot: dirname(anchor),
    anchor,
    source,
    discovery: discoveryDetails(inputs),
  };
}

async function walkForAnchor(cwd: string): Promise<string | undefined> {
  let current = resolve(cwd);

  while (true) {
    const candidate = join(current, ".openloop");
    if (await isDirectory(candidate)) {
      return candidate;
    }

    const parent = dirname(current);
    if (parent === current) {
      return undefined;
    }

    current = parent;
  }
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

function discoveryDetails(inputs: RootInputs): AnchorResolution["discovery"] {
  return {
    cwd: inputs.cwd,
    ...(inputs.rootFlag ? { root: inputs.rootFlag } : {}),
    ...(inputs.envRoot ? { env_root: inputs.envRoot } : {}),
    ...(inputs.envHome ? { env_home: inputs.envHome } : {}),
  };
}
