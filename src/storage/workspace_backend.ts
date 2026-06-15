import { join } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import type { BackendType } from "../domain/schemas/workbench.js";

export function resolveWorkspaceStateRoot(anchor: string): string {
  return join(anchor, "state");
}

export function assertWorkspaceBackend(backendType: BackendType): "workspace" {
  if (backendType !== "workspace") {
    throw new OpenLoopError({
      code: "unsupported_backend",
      message:
        "This operation requires the workspace backend. Use the general backend resolver for workspace or user backends.",
      details: {
        configured_backend: backendType,
        implemented_backends: ["workspace", "user"],
        later_backends: ["git", "custom"],
      },
      suggestedCommands: [
        "openloop status --json",
        "openloop validate --check backend --json",
      ],
      validValues: { backends: ["workspace"] },
    });
  }

  return "workspace";
}
