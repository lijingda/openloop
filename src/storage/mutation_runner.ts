import { readdir, unlink } from "node:fs/promises";
import { join } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import { writeJsonAtomic } from "../io/json_file.js";
import { assertProjectionEventsExist } from "./consistency.js";
import { appendEvent, type LoopEvent } from "./event_log.js";
import {
  readIdempotencyRecord,
  writeIdempotencyRecord,
} from "./idempotency.js";
import { withWorkbenchLock } from "./lock.js";
import type { WorkbenchContext } from "./workbench.js";

export type MutationApplyResult<T> = {
  data: T;
  event?: LoopEvent;
  projections?: Array<{
    path: string;
    value: unknown;
  }>;
};

export type MutationResult<T> = {
  data: T;
  eventId?: string;
  idempotentReplay: boolean;
};

export async function runMutation<T>(
  context: WorkbenchContext,
  command: string,
  apply: (input: { operationId: string }) => Promise<MutationApplyResult<T>>,
  options: {
    idempotencyKey?: string;
    requestFingerprint?: string;
  } = {},
): Promise<MutationResult<T>> {
  const paths = context.paths;

  return withWorkbenchLock(paths.lockFile, command, async ({ operationId }) => {
    await assertNoPendingTransactions(paths.transactionsDir);
    await assertProjectionEventsExist(context.stateRoot);

    if (options.idempotencyKey) {
      if (!options.requestFingerprint) {
        throw new OpenLoopError({
          code: "internal_error",
          message: "Idempotent mutations require a request fingerprint.",
          details: { command },
        });
      }

      const replay = await readIdempotencyRecord<T>({
        stateRoot: context.stateRoot,
        key: options.idempotencyKey,
        command,
        requestFingerprint: options.requestFingerprint,
      });

      if (replay) {
        return {
          data: replay.data,
          idempotentReplay: true,
          ...(replay.eventId ? { eventId: replay.eventId } : {}),
        };
      }
    }

    const transactionPath = join(
      paths.transactionsDir,
      `${operationId}.pending.json`,
    );
    await writeJsonAtomic(transactionPath, {
      schema_version: 1,
      operation_id: operationId,
      command,
      ...(options.idempotencyKey
        ? { idempotency_key: options.idempotencyKey }
        : {}),
      ...(options.requestFingerprint
        ? { request_fingerprint: options.requestFingerprint }
        : {}),
      created_at: new Date().toISOString(),
    });

    let durableWritesStarted = false;

    try {
      const result = await apply({ operationId });
      for (const projection of result.projections ?? []) {
        durableWritesStarted = true;
        await writeJsonAtomic(projection.path, projection.value);
      }

      if (result.event) {
        durableWritesStarted = true;
        await appendEvent(context.stateRoot, result.event);
      }

      if (options.idempotencyKey && options.requestFingerprint) {
        durableWritesStarted = true;
        await writeIdempotencyRecord({
          stateRoot: context.stateRoot,
          key: options.idempotencyKey,
          command,
          requestFingerprint: options.requestFingerprint,
          ...(result.event?.id ? { eventId: result.event.id } : {}),
          data: result.data,
        });
      }

      await unlink(transactionPath);

      return {
        data: result.data,
        idempotentReplay: false,
        ...(result.event?.id ? { eventId: result.event.id } : {}),
      };
    } catch (error) {
      if (!durableWritesStarted) {
        await unlink(transactionPath).catch(() => undefined);
      }
      throw error;
    }
  });
}

async function assertNoPendingTransactions(
  transactionsDir: string,
): Promise<void> {
  let entries: string[];

  try {
    entries = await readdir(transactionsDir);
  } catch {
    return;
  }

  const pending = entries.filter((entry) => entry.endsWith(".pending.json"));
  if (pending.length > 0) {
    throw new OpenLoopError({
      code: "pending_transaction",
      message:
        "OpenLoop has a pending transaction. Run openloop validate --check all.",
      details: { transactions_dir: transactionsDir, pending },
      suggestedCommands: [
        "openloop validate --check all --json",
        "openloop status --json",
      ],
    });
  }
}
