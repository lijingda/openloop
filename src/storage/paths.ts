import { join } from "node:path";

export const ANCHOR_DIRECTORIES = ["snapshots", "exports"] as const;

export const STATE_DIRECTORIES = [
  "signals",
  "items",
  "relations",
  "evidence",
  "artifacts",
  "stage-results",
  "context-packs",
  "reports",
  "transactions",
  "idempotency",
] as const;

export type WorkbenchPaths = ReturnType<typeof workbenchPaths>;

export function workbenchPaths(anchor: string, resolvedStateRoot?: string) {
  const stateRoot = resolvedStateRoot ?? join(anchor, "state");

  return {
    anchor,
    stateRoot,
    projectFile: join(anchor, "project.json"),
    configFile: join(anchor, "config.json"),
    eventsFile: join(stateRoot, "events.jsonl"),
    lockFile: join(stateRoot, "lock"),
    transactionsDir: join(stateRoot, "transactions"),
    anchorDirectories: ANCHOR_DIRECTORIES.map((name) => join(anchor, name)),
    stateDirectories: STATE_DIRECTORIES.map((name) => join(stateRoot, name)),
  };
}
