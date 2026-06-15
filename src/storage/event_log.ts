import { appendFile, readFile } from "node:fs/promises";
import { join } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import {
  loopEventSchema,
  type LoopEventShape,
} from "../domain/schemas/event.js";

export type LoopEvent = LoopEventShape;

export async function appendEvent(
  stateRoot: string,
  event: LoopEvent,
): Promise<void> {
  await appendFile(
    join(stateRoot, "events.jsonl"),
    `${JSON.stringify(event)}\n`,
    "utf8",
  );
}

export async function readEvents(stateRoot: string): Promise<LoopEvent[]> {
  let content: string;

  try {
    content = await readFile(join(stateRoot, "events.jsonl"), "utf8");
  } catch {
    return [];
  }

  const events: LoopEvent[] = [];
  const lines = content
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  for (const [index, line] of lines.entries()) {
    let parsed: unknown;

    try {
      parsed = JSON.parse(line);
    } catch (error) {
      throw new OpenLoopError({
        code: "schema_invalid",
        message: "Event log contains invalid JSON.",
        details: {
          line: index + 1,
          cause: error instanceof Error ? error.message : String(error),
        },
      });
    }

    const event = loopEventSchema.safeParse(parsed);
    if (!event.success) {
      throw new OpenLoopError({
        code: "schema_invalid",
        message: "Event log entry does not match the OpenLoop event shape.",
        details: { line: index + 1, issues: event.error.issues },
      });
    }

    events.push(event.data);
  }

  return events;
}

export async function readLatestEvent(
  stateRoot: string,
): Promise<{ id: string; created_at: string } | null> {
  let content: string;

  try {
    content = await readFile(join(stateRoot, "events.jsonl"), "utf8");
  } catch {
    return null;
  }

  const lines = content
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const latest = lines.at(-1);
  if (!latest) {
    return null;
  }

  try {
    const parsed = JSON.parse(latest) as { id?: unknown; created_at?: unknown };
    if (
      typeof parsed.id === "string" &&
      typeof parsed.created_at === "string"
    ) {
      return { id: parsed.id, created_at: parsed.created_at };
    }
  } catch {
    return null;
  }

  return null;
}
