import { spawn } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";

const repositoryRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const openloopBin = join(repositoryRoot, "bin/openloop.js");
const goldenFixtureRoot = join(repositoryRoot, "tests", "fixtures", "golden");

export type CliResult = {
  status: number | null;
  stdout: string;
  stderr: string;
};

export type JsonEnvelope = {
  ok: boolean;
  data: Record<string, unknown>;
  error?: {
    code: string;
    message: string;
    details: Record<string, unknown>;
    candidates: unknown[];
    suggested_commands: string[];
    valid_values: Record<string, unknown>;
  };
  meta: {
    command?: string;
    event_id?: string;
    idempotency_key?: string;
    idempotent_replay?: boolean;
    workbench?: {
      backend?: string;
      anchor?: string;
      state_root?: string;
    };
  };
};

export type GoldenNormalizeOptions = {
  workspace: string;
  openloopHome?: string;
};

export type EventRecord = {
  id: string;
  kind: string;
  object_type: string;
  object_id: string;
  object_key: string;
  idempotency_key: string | null;
};

export type PortablePackageRecord = {
  record_type?: string;
  collection?: string;
  path?: string;
  value?: unknown;
  [key: string]: unknown;
};

export type ProjectionSnapshot = Array<{
  path: string;
  content: string;
  mtimeMs: number;
}>;

type ProjectionDirectory =
  | "signals"
  | "items"
  | "relations"
  | "stage-results"
  | "evidence"
  | "artifacts";

export function expectedWorkbenchPaths(root: string): string[] {
  const anchor = join(root, ".openloop");
  return [
    join(anchor, "project.json"),
    join(anchor, "config.json"),
    ...expectedStatePaths(join(anchor, "state")),
  ];
}

export function expectedStatePaths(stateRoot: string): string[] {
  return [
    stateRoot,
    join(stateRoot, "events.jsonl"),
    join(stateRoot, "signals"),
    join(stateRoot, "items"),
    join(stateRoot, "relations"),
    join(stateRoot, "evidence"),
    join(stateRoot, "artifacts"),
    join(stateRoot, "stage-results"),
    join(stateRoot, "context-packs"),
    join(stateRoot, "reports"),
    join(stateRoot, "transactions"),
    join(stateRoot, "idempotency"),
  ];
}

export async function tempDir(): Promise<string> {
  return realpath(await mkdtemp(join(tmpdir(), "openloop-test-")));
}

export function runOpenLoop(
  args: string[],
  options: { cwd: string; env?: Record<string, string> },
): Promise<CliResult> {
  return new Promise((resolveResult, reject) => {
    const child = spawn(process.execPath, [openloopBin, ...args], {
      cwd: options.cwd,
      env: {
        ...process.env,
        ...options.env,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (status) => {
      resolveResult({ status, stdout, stderr });
    });
  });
}

export async function expectSuccessful(
  resultPromise: Promise<CliResult>,
): Promise<void> {
  const result = await resultPromise;
  expect(result.status, result.stderr).toBe(0);
}

export function parseJsonEnvelope(result: CliResult): JsonEnvelope {
  expect(result.status, result.stderr).toBe(0);
  const envelope = JSON.parse(result.stdout) as JsonEnvelope;
  if (envelope.ok) {
    expectSuggestedCommandsHaveNextActions(envelope.data, "data");
  }
  return envelope;
}

export async function expectGoldenEnvelope(
  fixtureName: string,
  value: unknown,
  options: GoldenNormalizeOptions,
): Promise<void> {
  const expected = JSON.parse(
    await readFile(join(goldenFixtureRoot, fixtureName), "utf8"),
  ) as unknown;

  expect(normalizeGoldenValue(value, options)).toEqual(expected);
}

export function normalizeGoldenValue(
  value: unknown,
  options: GoldenNormalizeOptions,
): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => normalizeGoldenValue(entry, options));
  }

  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key,
        normalizeGoldenValue(entry, options),
      ]),
    );
  }

  if (typeof value === "string") {
    return normalizeGoldenString(value, options);
  }

  return value;
}

export function normalizeGoldenString(
  value: string,
  options: GoldenNormalizeOptions,
): string {
  let normalized = value;
  const pathReplacements = [
    { value: options.openloopHome, placeholder: "<openloop-home>" },
    { value: options.workspace, placeholder: "<workspace>" },
  ]
    .filter(
      (replacement): replacement is { value: string; placeholder: string } =>
        Boolean(replacement.value),
    )
    .sort((left, right) => right.value.length - left.value.length);

  for (const replacement of pathReplacements) {
    normalized = normalized
      .split(replacement.value)
      .join(replacement.placeholder);
  }

  if (
    normalized.includes("<workspace>") ||
    normalized.includes("<openloop-home>")
  ) {
    normalized = normalized.replace(/\\/g, "/");
  }

  normalized = normalized
    .split(basename(options.workspace))
    .join("<project-name>")
    .replace(/\bproj_[0-9A-HJKMNP-TV-Z]{26}\b/g, "<project-id>")
    .replace(/\bevt_[0-9A-HJKMNP-TV-Z]{26}\b/g, "<event-id>")
    .replace(/\bsig_[0-9A-HJKMNP-TV-Z]{26}\b/g, "<signal-id>")
    .replace(/\bitem_[0-9A-HJKMNP-TV-Z]{26}\b/g, "<item-id>")
    .replace(/\brel_[0-9A-HJKMNP-TV-Z]{26}\b/g, "<relation-id>")
    .replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\b/g, "<timestamp>");

  return normalized;
}

export function issueCodes(envelope: JsonEnvelope): string[] {
  const issues = Array.isArray(envelope.data.issues)
    ? envelope.data.issues
    : [];
  return issues
    .map((issue) =>
      isRecord(issue) && typeof issue.code === "string" ? issue.code : null,
    )
    .filter((code): code is string => Boolean(code));
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function expectSuggestedCommandsHaveNextActions(
  value: unknown,
  path: string,
): void {
  if (Array.isArray(value)) {
    value.forEach((entry, index) =>
      expectSuggestedCommandsHaveNextActions(entry, `${path}[${index}]`),
    );
    return;
  }

  if (!isRecord(value)) {
    return;
  }

  if (isStringArray(value.suggested_commands)) {
    expect(
      Array.isArray(value.next_actions),
      `${path}.next_actions should exist beside suggested_commands`,
    ).toBe(true);
    const actions = Array.isArray(value.next_actions) ? value.next_actions : [];
    const actionCommands = actions.map((action, index) => {
      expect(isRecord(action), `${path}.next_actions[${index}]`).toBe(true);
      if (!isRecord(action)) {
        return null;
      }
      expect(typeof action.kind, `${path}.next_actions[${index}].kind`).toBe(
        "string",
      );
      expect(typeof action.label, `${path}.next_actions[${index}].label`).toBe(
        "string",
      );
      expect(
        typeof action.command,
        `${path}.next_actions[${index}].command`,
      ).toBe("string");
      expect(typeof action.safe, `${path}.next_actions[${index}].safe`).toBe(
        "boolean",
      );
      expect(
        typeof action.requires_decision,
        `${path}.next_actions[${index}].requires_decision`,
      ).toBe("boolean");
      expect(
        isStringArray(action.missing_input),
        `${path}.next_actions[${index}].missing_input`,
      ).toBe(true);
      return action.command;
    });

    for (const command of value.suggested_commands) {
      expect(actionCommands, `${path}.next_actions commands`).toContain(
        command,
      );
    }
  }

  for (const [key, entry] of Object.entries(value)) {
    expectSuggestedCommandsHaveNextActions(entry, `${path}.${key}`);
  }
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((entry) => typeof entry === "string")
  );
}

export async function writeSignalFixture(
  cwd: string,
  signal: Record<string, unknown>,
): Promise<string> {
  return writeJsonFixture(cwd, "signal.json", signal);
}

export async function writeItemFixture(
  cwd: string,
  item: Record<string, unknown>,
): Promise<string> {
  return writeJsonFixture(cwd, "item.json", item);
}

export async function writeStageResultFixture(
  cwd: string,
  stageResult: Record<string, unknown>,
): Promise<string> {
  return writeJsonFixture(cwd, "stage-result.json", stageResult);
}

export async function writeEvidenceFixture(
  cwd: string,
  evidence: Record<string, unknown>,
): Promise<string> {
  return writeJsonFixture(cwd, "evidence.json", evidence);
}

export async function writeArtifactFixture(
  cwd: string,
  artifact: Record<string, unknown>,
): Promise<string> {
  return writeJsonFixture(cwd, "artifact.json", artifact);
}

export async function readEvents(cwd: string): Promise<EventRecord[]> {
  return readEventsAtStateRoot(join(cwd, ".openloop", "state"));
}

export async function readEventsAtStateRoot(
  stateRoot: string,
): Promise<EventRecord[]> {
  const content = await readFile(join(stateRoot, "events.jsonl"), "utf8");

  return content
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as EventRecord);
}

export async function readOnlyJsonProjection<T>(
  cwd: string,
  directory: ProjectionDirectory,
): Promise<T> {
  const projectionDir = join(cwd, ".openloop", "state", directory);
  const entries = await readdir(projectionDir);
  const jsonFiles = entries.filter((entry) => entry.endsWith(".json"));
  expect(jsonFiles).toHaveLength(1);
  return JSON.parse(
    await readFile(join(projectionDir, jsonFiles[0] as string), "utf8"),
  ) as T;
}

export async function readJsonProjectionByKey<T>(
  cwd: string,
  directory: ProjectionDirectory,
  key: string,
): Promise<T> {
  const projectionDir = join(cwd, ".openloop", "state", directory);
  const entries = await readdir(projectionDir);

  for (const entry of entries.filter((candidate) =>
    candidate.endsWith(".json"),
  )) {
    const projection = JSON.parse(
      await readFile(join(projectionDir, entry), "utf8"),
    ) as Record<string, unknown>;
    if (projection.key === key) {
      return projection as T;
    }
  }

  throw new Error(`Projection with key ${key} not found in ${directory}.`);
}

export async function readPortablePackageRecords(
  path: string,
): Promise<PortablePackageRecord[]> {
  const content = await readFile(path, "utf8");
  return content
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as PortablePackageRecord);
}

export async function writePortablePackageRecords(
  path: string,
  records: PortablePackageRecord[],
): Promise<void> {
  await writeFile(
    path,
    `${records.map((record) => JSON.stringify(record)).join("\n")}\n`,
    "utf8",
  );
}

export async function overwriteProjectFromExport(
  cwd: string,
  records: PortablePackageRecord[],
): Promise<void> {
  const projectRecord = records.find(
    (record) => record.record_type === "project",
  );
  expect(projectRecord?.value).toBeDefined();
  await writeFile(
    join(cwd, ".openloop", "project.json"),
    `${JSON.stringify(projectRecord?.value, null, 2)}\n`,
    "utf8",
  );
}

export async function prepareUserStateLayoutFromProject(
  cwd: string,
  openloopHome: string,
): Promise<string> {
  const project = JSON.parse(
    await readFile(join(cwd, ".openloop", "project.json"), "utf8"),
  ) as { id: string };
  const stateRoot = join(openloopHome, "workbenches", project.id, "state");
  await mkdir(stateRoot, { recursive: true });
  for (const path of expectedStatePaths(stateRoot)) {
    if (path.endsWith("events.jsonl")) {
      if (!(await pathExists(path))) {
        await writeFile(path, "", "utf8");
      }
      continue;
    }
    await mkdir(path, { recursive: true });
  }
  return stateRoot;
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export async function countJsonFiles(directory: string): Promise<number> {
  const entries = await readdir(directory);
  return entries.filter((entry) => entry.endsWith(".json")).length;
}

export async function readOnlyDirectoryJsonCount(
  cwd: string,
  directory: ProjectionDirectory,
): Promise<number> {
  const entries = await readdir(join(cwd, ".openloop", "state", directory));
  return entries.filter((entry) => entry.endsWith(".json")).length;
}

export function requireAgendaEntry<
  T extends { kind: string; object_key: string | null },
>(agenda: { entries: T[] }, kind: string, objectKey?: string): T {
  const entry = agenda.entries.find(
    (candidate) =>
      candidate.kind === kind &&
      (objectKey ? candidate.object_key === objectKey : true),
  );

  expect(entry).toBeDefined();
  return entry as T;
}

export async function snapshotProjectionFiles(
  cwd: string,
): Promise<ProjectionSnapshot> {
  const directories = [
    "signals",
    "items",
    "relations",
    "stage-results",
    "evidence",
    "artifacts",
  ] as const;
  const snapshots: ProjectionSnapshot = [];

  for (const directory of directories) {
    const projectionDir = join(cwd, ".openloop", "state", directory);
    const entries = (await readdir(projectionDir))
      .filter((entry) => entry.endsWith(".json"))
      .sort();

    for (const entry of entries) {
      const path = join(projectionDir, entry);
      const fileStat = await stat(path);
      snapshots.push({
        path: `${directory}/${entry}`,
        content: await readFile(path, "utf8"),
        mtimeMs: fileStat.mtimeMs,
      });
    }
  }

  return snapshots;
}

async function writeJsonFixture(
  cwd: string,
  fileName: string,
  value: Record<string, unknown>,
): Promise<string> {
  const path = join(cwd, fileName);
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  return path;
}
