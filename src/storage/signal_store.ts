import { join } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import {
  signalProjectionSchema,
  type SignalProjection,
} from "../domain/schemas/signal.js";
import { readProjectionDirectory } from "./projections.js";

export async function readSignals(
  stateRoot: string,
): Promise<SignalProjection[]> {
  return readProjectionDirectory(
    join(stateRoot, "signals"),
    signalProjectionSchema,
  );
}

export async function resolveSignal(
  stateRoot: string,
  selector: string,
): Promise<SignalProjection> {
  const signals = await readSignals(stateRoot);
  const matches = signals.filter(
    (signal) => signal.id === selector || signal.key === selector,
  );

  if (matches.length === 1) {
    return matches[0] as SignalProjection;
  }

  if (matches.length > 1) {
    throw new OpenLoopError({
      code: "ambiguous_selector",
      message: "Multiple signals matched selector.",
      details: { selector },
      candidates: matches.map(toSignalCandidate),
      suggestedCommands: [
        `openloop signal search "${selector}" --json`,
        "openloop signal show <exact-id-or-key> --json",
      ],
      validValues: { selectors: ["id", "key"] },
    });
  }

  throw new OpenLoopError({
    code: "unknown_selector",
    message: "No signal matched selector.",
    details: { selector, object_type: "signal" },
    suggestedCommands: [
      `openloop signal search "${selector}" --json`,
      "openloop agenda list --json",
    ],
    validValues: { selectors: ["id", "key"] },
  });
}

export function signalPath(stateRoot: string, id: string): string {
  return join(stateRoot, "signals", `${id}.json`);
}

function toSignalCandidate(signal: SignalProjection) {
  return {
    key: signal.key,
    id: signal.id,
    summary: signal.summary,
    disposition: signal.disposition,
    updated_at: signal.updated_at,
  };
}
