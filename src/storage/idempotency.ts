import { createHash } from "node:crypto";
import { join } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import { readJsonFile, writeJsonAtomic } from "../io/json_file.js";

export type IdempotencyRecord<T> = {
  schema_version: 1;
  key: string;
  command: string;
  request_fingerprint: string;
  event_id?: string;
  response_data: T;
  created_at: string;
};

export type IdempotencyReplay<T> = {
  data: T;
  eventId?: string;
};

export async function readIdempotencyRecord<T>(input: {
  stateRoot: string;
  key: string;
  command: string;
  requestFingerprint: string;
}): Promise<IdempotencyReplay<T> | undefined> {
  const path = idempotencyRecordPath(input.stateRoot, input.key);

  let raw: unknown;
  try {
    raw = await readJsonFile(path);
  } catch {
    return undefined;
  }

  const record = raw as Partial<IdempotencyRecord<T>>;
  if (
    record.key !== input.key ||
    record.command !== input.command ||
    typeof record.request_fingerprint !== "string"
  ) {
    throw new OpenLoopError({
      code: "idempotency_conflict",
      message: "Idempotency record is malformed or belongs to another command.",
      details: {
        idempotency_key: input.key,
        command: input.command,
        path,
      },
      suggestedCommands: [
        "openloop validate --check consistency --json",
        "openloop status --json",
      ],
    });
  }

  if (record.request_fingerprint !== input.requestFingerprint) {
    throw new OpenLoopError({
      code: "idempotency_conflict",
      message:
        "Idempotency key was already used with a different request fingerprint.",
      details: {
        idempotency_key: input.key,
        command: input.command,
        prior_request_fingerprint: record.request_fingerprint,
        current_request_fingerprint: input.requestFingerprint,
      },
      suggestedCommands: [
        "openloop status --json",
        "openloop validate --check consistency --json",
      ],
    });
  }

  return {
    data: record.response_data as T,
    ...(typeof record.event_id === "string"
      ? { eventId: record.event_id }
      : {}),
  };
}

export async function writeIdempotencyRecord<T>(input: {
  stateRoot: string;
  key: string;
  command: string;
  requestFingerprint: string;
  eventId?: string;
  data: T;
}): Promise<void> {
  const record: IdempotencyRecord<T> = {
    schema_version: 1,
    key: input.key,
    command: input.command,
    request_fingerprint: input.requestFingerprint,
    response_data: input.data,
    created_at: new Date().toISOString(),
    ...(input.eventId ? { event_id: input.eventId } : {}),
  };

  await writeJsonAtomic(
    idempotencyRecordPath(input.stateRoot, input.key),
    record,
  );
}

function idempotencyRecordPath(stateRoot: string, key: string): string {
  const digest = createHash("sha256").update(key).digest("hex");
  return join(stateRoot, "idempotency", `${digest}.json`);
}
