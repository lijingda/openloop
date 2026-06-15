import {
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { z } from "zod";

import { OpenLoopError } from "../domain/errors.js";
import type { WorkbenchMeta } from "../domain/response.js";
import { artifactProjectionSchema } from "../domain/schemas/artifact.js";
import { evidenceProjectionSchema } from "../domain/schemas/evidence.js";
import { loopEventSchema } from "../domain/schemas/event.js";
import { itemRelationProjectionSchema } from "../domain/schemas/item_relation.js";
import { itemProjectionSchema } from "../domain/schemas/item.js";
import { signalProjectionSchema } from "../domain/schemas/signal.js";
import { stageResultProjectionSchema } from "../domain/schemas/stage_result.js";
import { configSchema, projectSchema } from "../domain/schemas/workbench.js";
import { readJsonFile, writeJsonAtomic } from "../io/json_file.js";
import { writeTextAtomic } from "../io/text_file.js";
import {
  resolveAnchorForCommand,
  type RootInputs,
} from "../storage/discovery.js";
import { readEvents } from "../storage/event_log.js";
import { withWorkbenchLock } from "../storage/lock.js";
import {
  loadWorkbench,
  toWorkbenchMeta,
  type WorkbenchContext,
} from "../storage/workbench.js";
import {
  validateWorkbench,
  type ValidationIssue,
} from "./validate_workbench.js";

const PORTABLE_FORMAT = "openloop.portable_state";
const PORTABLE_FORMAT_VERSION = 1;

const projectionCollectionSchema = z.enum([
  "signals",
  "items",
  "relations",
  "evidence",
  "artifacts",
  "stage-results",
]);

const generatedCollectionSchema = z.enum(["context-packs", "reports"]);

const portableCountsSchema = z.object({
  events: z.number().int().nonnegative(),
  signals: z.number().int().nonnegative(),
  items: z.number().int().nonnegative(),
  relations: z.number().int().nonnegative().default(0),
  evidence: z.number().int().nonnegative(),
  artifacts: z.number().int().nonnegative(),
  stage_results: z.number().int().nonnegative(),
  context_packs: z.number().int().nonnegative(),
  reports: z.number().int().nonnegative(),
  idempotency_records: z.number().int().nonnegative(),
});

const schemaVersionsSchema = z.object({
  project: z.literal(1),
  config: z.literal(1),
  event: z.literal(1),
  signal: z.literal(1),
  item: z.literal(1),
  item_relation: z.literal(1).default(1),
  evidence: z.literal(1),
  artifact: z.literal(1),
  stage_result: z.literal(1),
  idempotency: z.literal(1),
});

const portableSourceSchema = z.object({
  project_id: z.string().regex(/^proj_[0-9A-HJKMNP-TV-Z]{26}$/),
  project_name: z.string().min(1),
  backend: z.string().min(1),
  anchor: z.string().min(1).optional(),
  state_root: z.string().min(1).optional(),
});

const manifestRecordSchema = z.object({
  record_type: z.literal("manifest"),
  format: z.literal(PORTABLE_FORMAT),
  format_version: z.literal(PORTABLE_FORMAT_VERSION),
  generated_at: z.string().datetime(),
  source: portableSourceSchema,
  schema_versions: schemaVersionsSchema,
  counts: portableCountsSchema,
  record_count: z.number().int().positive().optional(),
});

const looseManifestRecordSchema = z.object({
  record_type: z.literal("manifest"),
  format: z.string(),
  format_version: z.number().int(),
});

const projectRecordSchema = z.object({
  record_type: z.literal("project"),
  value: projectSchema,
});

const configRecordSchema = z.object({
  record_type: z.literal("config"),
  value: configSchema,
});

const eventRecordSchema = z.object({
  record_type: z.literal("event"),
  sequence: z.number().int().nonnegative(),
  value: loopEventSchema,
});

const projectionRecordSchema = z.object({
  record_type: z.literal("projection"),
  collection: projectionCollectionSchema,
  path: z.string().min(1),
  value: z.unknown(),
});

const generatedStateRecordSchema = z.object({
  record_type: z.literal("generated_state"),
  collection: generatedCollectionSchema,
  path: z.string().min(1),
  encoding: z.literal("utf8"),
  content: z.string(),
});

const idempotencyValueSchema = z
  .object({
    schema_version: z.literal(1),
    key: z.string().min(1),
    command: z.string().min(1),
    request_fingerprint: z.string().min(1),
    event_id: z
      .string()
      .regex(/^evt_[0-9A-HJKMNP-TV-Z]{26}$/)
      .optional(),
    response_data: z.unknown(),
    created_at: z.string().datetime(),
  })
  .passthrough();

const idempotencyRecordSchema = z.object({
  record_type: z.literal("idempotency"),
  path: z.string().min(1),
  value: idempotencyValueSchema,
});

type ProjectionCollection = z.infer<typeof projectionCollectionSchema>;
type GeneratedCollection = z.infer<typeof generatedCollectionSchema>;
type PortableCounts = z.infer<typeof portableCountsSchema>;
type ManifestRecord = z.infer<typeof manifestRecordSchema>;
type ProjectRecord = z.infer<typeof projectRecordSchema>;
type ConfigRecord = z.infer<typeof configRecordSchema>;
type EventRecord = z.infer<typeof eventRecordSchema>;
type ProjectionRecord = z.infer<typeof projectionRecordSchema>;
type GeneratedStateRecord = z.infer<typeof generatedStateRecordSchema>;
type IdempotencyRecord = z.infer<typeof idempotencyRecordSchema>;
type PortableDataRecord =
  | ProjectRecord
  | ConfigRecord
  | EventRecord
  | ProjectionRecord
  | GeneratedStateRecord
  | IdempotencyRecord;
type PortableRecord = ManifestRecord | PortableDataRecord;

type ParsedPortablePackage = {
  manifest: ManifestRecord;
  project: ProjectRecord["value"];
  config: ConfigRecord["value"];
  events: EventRecord[];
  projections: ProjectionRecord[];
  generatedState: GeneratedStateRecord[];
  idempotency: IdempotencyRecord[];
  recordCount: number;
};

type DestinationConflict = {
  code: string;
  message: string;
  path?: string;
  details?: Record<string, unknown>;
};

type ImportPlan = {
  importable: boolean;
  destinationEmpty: boolean;
  conflicts: DestinationConflict[];
  recordsToWrite: number;
};

export type PortableCommandResult<T> = {
  data: T;
  workbench: WorkbenchMeta;
};

export type ExportData = {
  export: {
    path: string;
    format: typeof PORTABLE_FORMAT;
    format_version: typeof PORTABLE_FORMAT_VERSION;
    generated_at: string;
    record_count: number;
    bytes: number;
  };
  source: ManifestRecord["source"];
  counts: PortableCounts;
  validation: {
    valid: boolean;
    blocking_issue_count: number;
    issues: ValidationIssue[];
  };
  suggested_commands: string[];
};

export type ImportData = {
  dry_run: boolean;
  importable?: boolean;
  imported?: boolean;
  package: {
    format: typeof PORTABLE_FORMAT;
    format_version: typeof PORTABLE_FORMAT_VERSION;
    source_project_id: string;
    source_backend: string;
    record_count: number;
    counts: PortableCounts;
  };
  destination: {
    project_id: string;
    backend: string;
    state_root: string;
    empty?: boolean;
    conflicts?: DestinationConflict[];
  };
  validation: {
    package_valid?: boolean;
    valid?: boolean;
    issues: ValidationIssue[] | DestinationConflict[];
  };
  plan?: {
    will_write: boolean;
    records_to_write: number;
    state_root: string;
  };
  written?: {
    events: number;
    projections: number;
    generated_state: number;
    idempotency_records: number;
  };
  suggested_commands: string[];
};

export async function exportWorkbench(input: {
  roots: RootInputs;
  out?: string;
}): Promise<PortableCommandResult<ExportData>> {
  const out = input.out?.trim();
  if (!out) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "export requires --out.",
      details: { required_option: "--out" },
      suggestedCommands: [
        "openloop export --out openloop-export.jsonl --json",
        "openloop validate --check all --json",
      ],
    });
  }

  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const validation = (
    await validateWorkbench({ roots: input.roots, check: "all" })
  ).data;
  const blockingIssues = validation.issues.filter(
    (issue) => issue.severity === "error",
  );

  if (blockingIssues.length > 0) {
    throw new OpenLoopError({
      code: "consistency_error",
      message: "Cannot export an invalid OpenLoop workbench.",
      details: { issues: blockingIssues },
      suggestedCommands: [
        "openloop validate --check all --json",
        "openloop status --json",
      ],
    });
  }

  const outputPath = resolve(input.roots.cwd, out);
  const generatedAt = new Date().toISOString();
  const dataRecords = await buildExportDataRecords(context);
  const counts = countPortableRecords(dataRecords);
  const manifest: ManifestRecord = {
    record_type: "manifest",
    format: PORTABLE_FORMAT,
    format_version: PORTABLE_FORMAT_VERSION,
    generated_at: generatedAt,
    source: {
      project_id: context.project.id,
      project_name: context.project.name,
      backend: context.backend,
      anchor: context.anchor,
      state_root: context.stateRoot,
    },
    schema_versions: {
      project: 1,
      config: 1,
      event: 1,
      signal: 1,
      item: 1,
      item_relation: 1,
      evidence: 1,
      artifact: 1,
      stage_result: 1,
      idempotency: 1,
    },
    counts,
    record_count: dataRecords.length + 1,
  };
  const records: PortableRecord[] = [manifest, ...dataRecords];
  const content = `${records.map((record) => JSON.stringify(record)).join("\n")}\n`;

  await writeTextAtomic(outputPath, content);
  const outputStat = await stat(outputPath);

  return {
    data: {
      export: {
        path: outputPath,
        format: PORTABLE_FORMAT,
        format_version: PORTABLE_FORMAT_VERSION,
        generated_at: generatedAt,
        record_count: records.length,
        bytes: outputStat.size,
      },
      source: manifest.source,
      counts,
      validation: {
        valid: validation.valid,
        blocking_issue_count: blockingIssues.length,
        issues: validation.issues,
      },
      suggested_commands: [
        `openloop import --file ${outputPath} --dry-run --json`,
        "openloop validate --check all --json",
      ],
    },
    workbench: toWorkbenchMeta(context),
  };
}

export async function importWorkbench(input: {
  roots: RootInputs;
  file?: string;
  dryRun?: boolean;
}): Promise<PortableCommandResult<ImportData>> {
  const file = input.file?.trim();
  if (!file) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "import requires --file.",
      details: { required_option: "--file" },
      suggestedCommands: [
        "openloop import --file openloop-export.jsonl --dry-run --json",
        "openloop status --json",
      ],
    });
  }

  const packagePath = resolve(input.roots.cwd, file);
  const portablePackage = await readPortablePackage(packagePath);
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const initialPlan = await buildImportPlan(context, portablePackage);

  if (input.dryRun) {
    return {
      data: toDryRunData(context, portablePackage, initialPlan, packagePath),
      workbench: toWorkbenchMeta(context),
    };
  }

  if (!initialPlan.importable) {
    throwImportConflicts(initialPlan.conflicts);
  }

  const paths = context.paths;

  return {
    data: await withWorkbenchLock(paths.lockFile, "import", async () => {
      const lockedPlan = await buildImportPlan(context, portablePackage);
      if (!lockedPlan.importable) {
        throwImportConflicts(lockedPlan.conflicts);
      }

      return applyImport(context, input.roots, portablePackage);
    }),
    workbench: toWorkbenchMeta(context),
  };
}

async function buildExportDataRecords(
  context: WorkbenchContext,
): Promise<PortableDataRecord[]> {
  const events = await readEvents(context.stateRoot);
  const records: PortableDataRecord[] = [
    {
      record_type: "project",
      value: projectSchema.parse(await readJsonFile(context.paths.projectFile)),
    },
    {
      record_type: "config",
      value: configSchema.parse(await readJsonFile(context.paths.configFile)),
    },
    ...events.map(
      (event, index): EventRecord => ({
        record_type: "event",
        sequence: index,
        value: event,
      }),
    ),
  ];

  records.push(
    ...(await readProjectionRecords(context.stateRoot, "signals")),
    ...(await readProjectionRecords(context.stateRoot, "items")),
    ...(await readProjectionRecords(context.stateRoot, "relations")),
    ...(await readProjectionRecords(context.stateRoot, "evidence")),
    ...(await readProjectionRecords(context.stateRoot, "artifacts")),
    ...(await readProjectionRecords(context.stateRoot, "stage-results")),
    ...(await readGeneratedStateRecords(context.stateRoot, "context-packs")),
    ...(await readGeneratedStateRecords(context.stateRoot, "reports")),
    ...(await readIdempotencyPackageRecords(context.stateRoot)),
  );

  return records;
}

async function readProjectionRecords(
  stateRoot: string,
  collection: ProjectionCollection,
): Promise<ProjectionRecord[]> {
  const directory = join(stateRoot, collection);
  const entries = await listDirectoryFiles(directory, false);
  const records: ProjectionRecord[] = [];

  for (const entry of entries.filter((path) => path.endsWith(".json")).sort()) {
    const value = await readJsonFile(join(directory, entry));
    validateProjectionValue(collection, value, entry);
    records.push({
      record_type: "projection",
      collection,
      path: toPortablePath(collection, entry),
      value,
    });
  }

  return records;
}

async function readGeneratedStateRecords(
  stateRoot: string,
  collection: GeneratedCollection,
): Promise<GeneratedStateRecord[]> {
  const directory = join(stateRoot, collection);
  const entries = await listDirectoryFiles(directory, true);
  const records: GeneratedStateRecord[] = [];

  for (const entry of entries.sort()) {
    records.push({
      record_type: "generated_state",
      collection,
      path: toPortablePath(collection, entry),
      encoding: "utf8",
      content: await readFile(join(directory, fromPortablePath(entry)), "utf8"),
    });
  }

  return records;
}

async function readIdempotencyPackageRecords(
  stateRoot: string,
): Promise<IdempotencyRecord[]> {
  const directory = join(stateRoot, "idempotency");
  const entries = await listDirectoryFiles(directory, false);
  const records: IdempotencyRecord[] = [];

  for (const entry of entries.filter((path) => path.endsWith(".json")).sort()) {
    const value = idempotencyValueSchema.parse(
      await readJsonFile(join(directory, entry)),
    );
    records.push({
      record_type: "idempotency",
      path: toPortablePath("idempotency", entry),
      value,
    });
  }

  return records;
}

async function readPortablePackage(
  path: string,
): Promise<ParsedPortablePackage> {
  let content: string;
  try {
    content = await readFile(path, "utf8");
  } catch (error) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "Import package could not be read.",
      details: {
        path,
        cause: error instanceof Error ? error.message : String(error),
      },
      suggestedCommands: [
        `openloop import --file ${path} --dry-run --json`,
        "openloop status --json",
      ],
    });
  }

  const lines = content
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    throw new OpenLoopError({
      code: "schema_invalid",
      message: "Import package is empty.",
      details: { path },
      suggestedCommands: [
        "openloop export --out openloop-export.jsonl --json",
        `openloop import --file ${path} --dry-run --json`,
      ],
    });
  }

  const rawRecords = lines.map((line, index) => parsePackageLine(line, index));
  const looseManifest = looseManifestRecordSchema.safeParse(rawRecords[0]);
  if (!looseManifest.success) {
    throw new OpenLoopError({
      code: "schema_invalid",
      message: "First import package record must be a manifest.",
      details: { path, line: 1, issues: looseManifest.error.issues },
      suggestedCommands: [
        "openloop export --out openloop-export.jsonl --json",
        `openloop import --file ${path} --dry-run --json`,
      ],
      validValues: {
        portable_format: PORTABLE_FORMAT,
        portable_format_version: PORTABLE_FORMAT_VERSION,
      },
    });
  }

  if (
    looseManifest.data.format !== PORTABLE_FORMAT ||
    looseManifest.data.format_version !== PORTABLE_FORMAT_VERSION
  ) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "Unsupported OpenLoop export package format or version.",
      details: {
        format: looseManifest.data.format,
        format_version: looseManifest.data.format_version,
        supported_format: PORTABLE_FORMAT,
        supported_format_version: PORTABLE_FORMAT_VERSION,
      },
      suggestedCommands: [
        "openloop export --out openloop-export.jsonl --json",
        `openloop import --file ${path} --dry-run --json`,
      ],
      validValues: {
        portable_format: PORTABLE_FORMAT,
        portable_format_version: PORTABLE_FORMAT_VERSION,
      },
    });
  }

  const manifest = parseRecord<ManifestRecord>(
    manifestRecordSchema,
    rawRecords[0],
    path,
    1,
  );
  const events: EventRecord[] = [];
  const projections: ProjectionRecord[] = [];
  const generatedState: GeneratedStateRecord[] = [];
  const idempotency: IdempotencyRecord[] = [];
  let project: ProjectRecord["value"] | undefined;
  let config: ConfigRecord["value"] | undefined;

  for (const [index, rawRecord] of rawRecords.slice(1).entries()) {
    const line = index + 2;
    const recordType = recordTypeOf(rawRecord);

    switch (recordType) {
      case "project":
        if (project) {
          throwPackageSchemaError(
            path,
            line,
            "Package contains duplicate project record.",
          );
        }
        project = parseRecord(projectRecordSchema, rawRecord, path, line).value;
        break;
      case "config":
        if (config) {
          throwPackageSchemaError(
            path,
            line,
            "Package contains duplicate config record.",
          );
        }
        config = parseRecord(configRecordSchema, rawRecord, path, line).value;
        break;
      case "event": {
        const record = parseRecord(eventRecordSchema, rawRecord, path, line);
        events.push(record);
        break;
      }
      case "projection": {
        const record = parseRecord(
          projectionRecordSchema,
          rawRecord,
          path,
          line,
        );
        assertPortablePath(record.path, record.collection, path, line);
        validateProjectionValue(record.collection, record.value, record.path);
        projections.push(record);
        break;
      }
      case "generated_state": {
        const record = parseRecord(
          generatedStateRecordSchema,
          rawRecord,
          path,
          line,
        );
        assertPortablePath(record.path, record.collection, path, line);
        generatedState.push(record);
        break;
      }
      case "idempotency": {
        const record = parseRecord(
          idempotencyRecordSchema,
          rawRecord,
          path,
          line,
        );
        assertPortablePath(record.path, "idempotency", path, line);
        idempotency.push(record);
        break;
      }
      default:
        throwPackageSchemaError(
          path,
          line,
          `Unknown export package record type: ${recordType ?? "<missing>"}.`,
        );
    }
  }

  if (!project) {
    throwPackageSchemaError(path, 0, "Package is missing a project record.");
  }
  if (!config) {
    throwPackageSchemaError(path, 0, "Package is missing a config record.");
  }

  const parsedPackage: ParsedPortablePackage = {
    manifest,
    project,
    config,
    events: events.sort((a, b) => a.sequence - b.sequence),
    projections,
    generatedState,
    idempotency,
    recordCount: rawRecords.length,
  };

  validatePortablePackage(parsedPackage, path);
  return parsedPackage;
}

function parsePackageLine(line: string, index: number): unknown {
  try {
    return JSON.parse(line) as unknown;
  } catch (error) {
    throw new OpenLoopError({
      code: "schema_invalid",
      message: "Import package contains invalid JSONL.",
      details: {
        line: index + 1,
        cause: error instanceof Error ? error.message : String(error),
      },
      suggestedCommands: [
        "openloop export --out openloop-export.jsonl --json",
        "openloop import --file <package> --dry-run --json",
      ],
    });
  }
}

function parseRecord<T>(
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  value: unknown,
  path: string,
  line: number,
): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "schema_invalid",
      message: "Import package record is invalid.",
      details: { path, line, issues: parsed.error.issues },
      suggestedCommands: [
        `openloop import --file ${path} --dry-run --json`,
        "openloop validate --check all --json",
      ],
    });
  }

  return parsed.data;
}

function recordTypeOf(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }

  const candidate = value as Record<string, unknown>;
  return typeof candidate.record_type === "string"
    ? candidate.record_type
    : undefined;
}

function validatePortablePackage(
  portablePackage: ParsedPortablePackage,
  path: string,
): void {
  const issues: Array<Record<string, unknown>> = [];
  const actualCounts = countPortableRecords([
    { record_type: "project", value: portablePackage.project },
    { record_type: "config", value: portablePackage.config },
    ...portablePackage.events,
    ...portablePackage.projections,
    ...portablePackage.generatedState,
    ...portablePackage.idempotency,
  ]);

  if (
    portablePackage.project.id !== portablePackage.manifest.source.project_id
  ) {
    issues.push({
      code: "project_manifest_mismatch",
      message: "Project record id does not match manifest source project id.",
    });
  }

  if (portablePackage.manifest.record_count !== undefined) {
    const expectedRecordCount = portablePackage.recordCount;
    if (portablePackage.manifest.record_count !== expectedRecordCount) {
      issues.push({
        code: "record_count_mismatch",
        message: "Manifest record_count does not match package line count.",
        expected: portablePackage.manifest.record_count,
        actual: expectedRecordCount,
      });
    }
  }

  for (const key of Object.keys(actualCounts) as Array<keyof PortableCounts>) {
    if (portablePackage.manifest.counts[key] !== actualCounts[key]) {
      issues.push({
        code: "count_mismatch",
        field: key,
        expected: portablePackage.manifest.counts[key],
        actual: actualCounts[key],
      });
    }
  }

  for (const [index, event] of portablePackage.events.entries()) {
    if (event.sequence !== index) {
      issues.push({
        code: "event_sequence_gap",
        message: "Event records must have contiguous sequence values.",
        expected: index,
        actual: event.sequence,
      });
    }
  }

  issues.push(...validatePackageReferences(portablePackage));

  if (issues.length > 0) {
    throw new OpenLoopError({
      code: "schema_invalid",
      message: "Import package failed structural validation.",
      details: { path, issues },
    });
  }
}

function validatePackageReferences(
  portablePackage: ParsedPortablePackage,
): Array<Record<string, unknown>> {
  const issues: Array<Record<string, unknown>> = [];
  const eventIds = new Set(
    portablePackage.events.map((record) => record.value.id),
  );
  const signals = portablePackage.projections
    .filter((record) => record.collection === "signals")
    .map((record) => signalProjectionSchema.parse(record.value));
  const items = portablePackage.projections
    .filter((record) => record.collection === "items")
    .map((record) => itemProjectionSchema.parse(record.value));
  const evidence = portablePackage.projections
    .filter((record) => record.collection === "evidence")
    .map((record) => evidenceProjectionSchema.parse(record.value));
  const artifacts = portablePackage.projections
    .filter((record) => record.collection === "artifacts")
    .map((record) => artifactProjectionSchema.parse(record.value));
  const stageResults = portablePackage.projections
    .filter((record) => record.collection === "stage-results")
    .map((record) => stageResultProjectionSchema.parse(record.value));
  const relations = portablePackage.projections
    .filter((record) => record.collection === "relations")
    .map((record) => itemRelationProjectionSchema.parse(record.value));
  const signalsById = new Map(signals.map((signal) => [signal.id, signal]));
  const itemsById = new Map(items.map((item) => [item.id, item]));
  const evidenceById = new Map(
    evidence.map((evidenceRecord) => [evidenceRecord.id, evidenceRecord]),
  );

  for (const projection of [
    ...signals,
    ...items,
    ...relations,
    ...evidence,
    ...artifacts,
    ...stageResults,
  ]) {
    if (!eventIds.has(projection.last_event_id)) {
      issues.push({
        code: "missing_projection_event",
        object_id: projection.id,
        event_id: projection.last_event_id,
      });
    }
  }

  for (const signal of signals) {
    for (const itemId of signal.linked_item_ids) {
      const item = itemsById.get(itemId);
      if (!item || !item.linked_signal_ids.includes(signal.id)) {
        issues.push({
          code: "missing_bidirectional_signal_item_link",
          signal_id: signal.id,
          item_id: itemId,
        });
      }
    }

    for (const record of signal.disposition_history ?? []) {
      if (
        record.reference?.type === "signal" &&
        !signalsById.has(record.reference.id)
      ) {
        issues.push({
          code: "missing_signal_reference",
          signal_id: signal.id,
          reference_id: record.reference.id,
        });
      }
      if (
        record.reference?.type === "item" &&
        !itemsById.has(record.reference.id)
      ) {
        issues.push({
          code: "missing_item_reference",
          signal_id: signal.id,
          reference_id: record.reference.id,
        });
      }
    }
  }

  for (const item of items) {
    for (const signalId of item.linked_signal_ids) {
      const signal = signalsById.get(signalId);
      if (!signal || !signal.linked_item_ids.includes(item.id)) {
        issues.push({
          code: "missing_bidirectional_item_signal_link",
          item_id: item.id,
          signal_id: signalId,
        });
      }
    }
  }

  for (const record of [...evidence, ...artifacts, ...stageResults]) {
    if (!itemsById.has(record.item_id)) {
      issues.push({
        code: "missing_item_reference",
        object_id: record.id,
        item_id: record.item_id,
      });
    }
  }

  for (const relation of relations) {
    if (!itemsById.has(relation.source_item_id)) {
      issues.push({
        code: "missing_item_reference",
        object_id: relation.id,
        item_id: relation.source_item_id,
      });
    }
    if (!itemsById.has(relation.target_item_id)) {
      issues.push({
        code: "missing_item_reference",
        object_id: relation.id,
        item_id: relation.target_item_id,
      });
    }
    if (relation.source_item_id === relation.target_item_id) {
      issues.push({
        code: "self_item_relation",
        object_id: relation.id,
      });
    }

    for (const evidenceId of relation.evidence_ids) {
      const evidenceRecord = evidenceById.get(evidenceId);
      if (!evidenceRecord) {
        issues.push({
          code: "missing_evidence_reference",
          object_id: relation.id,
          evidence_id: evidenceId,
        });
        continue;
      }
      if (
        evidenceRecord.item_id !== relation.source_item_id &&
        evidenceRecord.item_id !== relation.target_item_id
      ) {
        issues.push({
          code: "relation_evidence_item_mismatch",
          object_id: relation.id,
          evidence_id: evidenceId,
        });
      }
    }
  }

  return issues;
}

async function buildImportPlan(
  context: Awaited<ReturnType<typeof loadWorkbench>>,
  portablePackage: ParsedPortablePackage,
): Promise<ImportPlan> {
  const conflicts: DestinationConflict[] = [];
  const destinationConflicts = await destinationStateConflicts(context);

  if (portablePackage.manifest.source.project_id !== context.project.id) {
    conflicts.push({
      code: "project_identity_mismatch",
      message:
        "Import package project id does not match destination project id.",
      details: {
        source_project_id: portablePackage.manifest.source.project_id,
        destination_project_id: context.project.id,
      },
    });
  }

  conflicts.push(...destinationConflicts);

  return {
    importable: conflicts.length === 0,
    destinationEmpty: destinationConflicts.length === 0,
    conflicts,
    recordsToWrite:
      portablePackage.events.length +
      portablePackage.projections.length +
      portablePackage.generatedState.length +
      portablePackage.idempotency.length,
  };
}

async function destinationStateConflicts(
  context: Awaited<ReturnType<typeof loadWorkbench>>,
): Promise<DestinationConflict[]> {
  const conflicts: DestinationConflict[] = [];
  const events = await readEvents(context.stateRoot);

  if (
    events.length > 1 ||
    (events.length === 1 && events[0]?.kind !== "workbench.init")
  ) {
    conflicts.push({
      code: "non_empty_events",
      message:
        "Destination event log is not empty. Export current state before importing.",
      path: "events.jsonl",
    });
  }

  for (const directory of [
    "signals",
    "items",
    "relations",
    "evidence",
    "artifacts",
    "stage-results",
    "context-packs",
    "reports",
    "idempotency",
  ]) {
    const files = await listDirectoryFiles(
      join(context.stateRoot, directory),
      true,
    );
    if (files.length > 0) {
      conflicts.push({
        code: "non_empty_destination",
        message:
          "Destination active state is not empty. Restore and merge modes are later scope.",
        path: directory,
        details: { file_count: files.length },
      });
    }
  }

  const pending = (
    await listDirectoryFiles(join(context.stateRoot, "transactions"), false)
  ).filter((file) => file.endsWith(".pending.json"));
  if (pending.length > 0) {
    conflicts.push({
      code: "pending_transaction",
      message: "Destination has pending transactions.",
      path: "transactions",
      details: { pending },
    });
  }

  return conflicts;
}

async function applyImport(
  context: Awaited<ReturnType<typeof loadWorkbench>>,
  roots: RootInputs,
  portablePackage: ParsedPortablePackage,
): Promise<ImportData> {
  const paths = context.paths;
  const originalEvents = await readFile(paths.eventsFile, "utf8").catch(
    () => "",
  );
  const writtenPaths: string[] = [];

  try {
    await writeTextAtomic(
      paths.eventsFile,
      portablePackage.events
        .map((record) => JSON.stringify(record.value))
        .join("\n")
        .concat(portablePackage.events.length > 0 ? "\n" : ""),
    );

    for (const record of portablePackage.projections) {
      const outputPath = join(context.stateRoot, fromPortablePath(record.path));
      await writeJsonAtomic(outputPath, record.value);
      writtenPaths.push(outputPath);
    }

    for (const record of portablePackage.generatedState) {
      const outputPath = join(context.stateRoot, fromPortablePath(record.path));
      await writeTextAtomic(outputPath, record.content);
      writtenPaths.push(outputPath);
    }

    for (const record of portablePackage.idempotency) {
      const outputPath = join(context.stateRoot, fromPortablePath(record.path));
      await writeJsonAtomic(outputPath, record.value);
      writtenPaths.push(outputPath);
    }

    const validation = (
      await validateWorkbench({
        roots,
        check: "all",
        skipBackendLockCheck: true,
      })
    ).data;
    if (!validation.valid) {
      await cleanupImportWrites(writtenPaths, paths.eventsFile, originalEvents);
      throw new OpenLoopError({
        code: "consistency_error",
        message: "Imported state failed validation and was rolled back.",
        details: { issues: validation.issues },
      });
    }

    return {
      dry_run: false,
      imported: true,
      package: toPackageSummary(portablePackage),
      destination: {
        project_id: context.project.id,
        backend: context.backend,
        state_root: context.stateRoot,
      },
      written: {
        events: portablePackage.events.length,
        projections: portablePackage.projections.length,
        generated_state: portablePackage.generatedState.length,
        idempotency_records: portablePackage.idempotency.length,
      },
      validation: {
        valid: validation.valid,
        issues: validation.issues,
      },
      suggested_commands: [
        "openloop status --json",
        "openloop validate --check all --json",
        "openloop agenda list --json",
      ],
    };
  } catch (error) {
    await cleanupImportWrites(writtenPaths, paths.eventsFile, originalEvents);
    throw error;
  }
}

function toDryRunData(
  context: Awaited<ReturnType<typeof loadWorkbench>>,
  portablePackage: ParsedPortablePackage,
  plan: ImportPlan,
  packagePath: string,
): ImportData {
  return {
    dry_run: true,
    importable: plan.importable,
    package: toPackageSummary(portablePackage),
    destination: {
      project_id: context.project.id,
      backend: context.backend,
      state_root: context.stateRoot,
      empty: plan.destinationEmpty,
      conflicts: plan.conflicts,
    },
    validation: {
      package_valid: true,
      issues: [],
    },
    plan: {
      will_write: false,
      records_to_write: plan.recordsToWrite,
      state_root: context.stateRoot,
    },
    suggested_commands: [
      ...(plan.importable
        ? [`openloop import --file ${packagePath} --json`]
        : ["openloop export --out current-openloop-export.jsonl --json"]),
      "openloop validate --check all --json",
    ],
  };
}

function toPackageSummary(
  portablePackage: ParsedPortablePackage,
): ImportData["package"] {
  return {
    format: portablePackage.manifest.format,
    format_version: portablePackage.manifest.format_version,
    source_project_id: portablePackage.manifest.source.project_id,
    source_backend: portablePackage.manifest.source.backend,
    record_count: portablePackage.recordCount,
    counts: portablePackage.manifest.counts,
  };
}

function throwImportConflicts(conflicts: DestinationConflict[]): never {
  throw new OpenLoopError({
    code: "status_conflict",
    message: "Import cannot proceed safely.",
    details: { conflicts },
    suggestedCommands: [
      "openloop import --file <package> --dry-run --json",
      "openloop export --out destination-backup.openloop.jsonl --json",
      "openloop validate --check all --json",
    ],
  });
}

function throwPackageSchemaError(
  path: string,
  line: number,
  message: string,
): never {
  throw new OpenLoopError({
    code: "schema_invalid",
    message,
    details: { path, ...(line > 0 ? { line } : {}) },
    suggestedCommands: [
      `openloop import --file ${path} --dry-run --json`,
      "openloop export --out openloop-export.jsonl --json",
    ],
  });
}

function validateProjectionValue(
  collection: ProjectionCollection,
  value: unknown,
  path: string,
): void {
  const schema = projectionSchema(collection);
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "schema_invalid",
      message: "Projection record does not match its schema.",
      details: { collection, path, issues: parsed.error.issues },
      suggestedCommands: [
        "openloop import --file <package> --dry-run --json",
        "openloop validate --check all --json",
      ],
    });
  }
}

function projectionSchema(collection: ProjectionCollection) {
  switch (collection) {
    case "signals":
      return signalProjectionSchema;
    case "items":
      return itemProjectionSchema;
    case "relations":
      return itemRelationProjectionSchema;
    case "evidence":
      return evidenceProjectionSchema;
    case "artifacts":
      return artifactProjectionSchema;
    case "stage-results":
      return stageResultProjectionSchema;
  }
}

function countPortableRecords(records: PortableDataRecord[]): PortableCounts {
  return {
    events: records.filter((record) => record.record_type === "event").length,
    signals: countProjectionRecords(records, "signals"),
    items: countProjectionRecords(records, "items"),
    relations: countProjectionRecords(records, "relations"),
    evidence: countProjectionRecords(records, "evidence"),
    artifacts: countProjectionRecords(records, "artifacts"),
    stage_results: countProjectionRecords(records, "stage-results"),
    context_packs: countGeneratedRecords(records, "context-packs"),
    reports: countGeneratedRecords(records, "reports"),
    idempotency_records: records.filter(
      (record) => record.record_type === "idempotency",
    ).length,
  };
}

function countProjectionRecords(
  records: PortableDataRecord[],
  collection: ProjectionCollection,
): number {
  return records.filter(
    (record) =>
      record.record_type === "projection" && record.collection === collection,
  ).length;
}

function countGeneratedRecords(
  records: PortableDataRecord[],
  collection: GeneratedCollection,
): number {
  return records.filter(
    (record) =>
      record.record_type === "generated_state" &&
      record.collection === collection,
  ).length;
}

async function listDirectoryFiles(
  directory: string,
  recursive: boolean,
): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }

  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) {
      continue;
    }

    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (recursive) {
        for (const child of await listDirectoryFiles(fullPath, true)) {
          files.push(toPortablePath(entry.name, child));
        }
      }
      continue;
    }

    if (entry.isFile()) {
      files.push(entry.name);
    }
  }

  return files.sort();
}

function assertPortablePath(
  portablePath: string,
  expectedPrefix: string,
  packagePath: string,
  line: number,
): void {
  const parts = portablePath.split("/");
  const invalid =
    isAbsolute(portablePath) ||
    parts.length < 2 ||
    parts.some((part) => !part || part === "." || part === "..") ||
    parts[0] !== expectedPrefix;

  if (invalid) {
    throw new OpenLoopError({
      code: "schema_invalid",
      message: "Import package record path is invalid.",
      details: { package_path: packagePath, line, path: portablePath },
    });
  }
}

function toPortablePath(...parts: string[]): string {
  return parts
    .flatMap((part) => part.split(/[\\/]/u))
    .filter(Boolean)
    .join("/");
}

function fromPortablePath(portablePath: string): string {
  return portablePath.split("/").join(sep);
}

async function cleanupImportWrites(
  writtenPaths: string[],
  eventsFile: string,
  originalEvents: string,
): Promise<void> {
  for (const path of [...writtenPaths].reverse()) {
    await rm(path, { force: true }).catch(() => undefined);
  }
  await mkdir(dirname(eventsFile), { recursive: true });
  await writeFile(eventsFile, originalEvents, "utf8");
}
