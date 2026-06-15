import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { ZodType } from "zod";

import { OpenLoopError } from "../domain/errors.js";
import { readJsonFile, writeJsonAtomic } from "../io/json_file.js";

export async function writeProjection(
  path: string,
  projection: unknown,
): Promise<void> {
  await writeJsonAtomic(path, projection);
}

export async function readProjection<T>(
  path: string,
  schema: ZodType<T>,
): Promise<T> {
  const parsed = schema.safeParse(await readJsonFile(path));
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "schema_invalid",
      message: "Projection file does not match its schema.",
      details: { path, issues: parsed.error.issues },
    });
  }

  return parsed.data;
}

export async function readProjectionDirectory<T>(
  directory: string,
  schema: ZodType<T>,
): Promise<T[]> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }

  const projections: T[] = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) {
      continue;
    }

    projections.push(await readProjection(join(directory, entry.name), schema));
  }

  return projections;
}
