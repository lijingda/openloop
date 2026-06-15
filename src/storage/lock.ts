import { open, unlink } from "node:fs/promises";
import { hostname } from "node:os";

import { OpenLoopError } from "../domain/errors.js";
import { makeId } from "../domain/ids.js";

export type LockContext = {
  operationId: string;
};

export async function withWorkbenchLock<T>(
  lockPath: string,
  command: string,
  operation: (context: LockContext) => Promise<T>,
): Promise<T> {
  const operationId = makeId("op");
  const lockMetadata = {
    operation_id: operationId,
    command,
    pid: process.pid,
    hostname: hostname(),
    created_at: new Date().toISOString(),
  };

  let acquired = false;

  try {
    const handle = await open(lockPath, "wx");
    acquired = true;
    await handle.writeFile(
      `${JSON.stringify(lockMetadata, null, 2)}\n`,
      "utf8",
    );
    await handle.close();

    return await operation({ operationId });
  } catch (error) {
    const code =
      typeof error === "object" && error && "code" in error
        ? error.code
        : undefined;
    if (code === "EEXIST") {
      throw new OpenLoopError({
        code: "lock_timeout",
        message: "OpenLoop workbench lock is already held.",
        details: { lock_path: lockPath },
      });
    }

    throw error;
  } finally {
    if (acquired) {
      await unlink(lockPath).catch(() => undefined);
    }
  }
}
