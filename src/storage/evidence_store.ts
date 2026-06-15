import { join } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import {
  evidenceProjectionSchema,
  type EvidenceProjection,
} from "../domain/schemas/evidence.js";
import { readProjectionDirectory } from "./projections.js";

export async function readEvidence(
  stateRoot: string,
): Promise<EvidenceProjection[]> {
  return readProjectionDirectory(
    join(stateRoot, "evidence"),
    evidenceProjectionSchema,
  );
}

export async function readEvidenceForItem(
  stateRoot: string,
  itemId: string,
): Promise<EvidenceProjection[]> {
  return (await readEvidence(stateRoot))
    .filter((evidence) => evidence.item_id === itemId)
    .sort(compareEvidenceDesc);
}

export async function resolveEvidence(
  stateRoot: string,
  selector: string,
): Promise<EvidenceProjection> {
  const evidenceRecords = await readEvidence(stateRoot);
  const matches = evidenceRecords.filter(
    (evidence) => evidence.id === selector || evidence.key === selector,
  );

  if (matches.length === 1) {
    return matches[0] as EvidenceProjection;
  }

  if (matches.length > 1) {
    throw new OpenLoopError({
      code: "ambiguous_selector",
      message: "Multiple evidence records matched selector.",
      details: { selector },
      candidates: matches.map(toEvidenceCandidate),
      suggestedCommands: [
        "openloop evidence show <exact-id-or-key> --json",
        "openloop item show <item-id-or-key> --json",
      ],
      validValues: { selectors: ["id", "key"] },
    });
  }

  throw new OpenLoopError({
    code: "unknown_selector",
    message: "No evidence record matched selector.",
    details: { selector, object_type: "evidence" },
    suggestedCommands: [
      "openloop evidence list <item-id-or-key> --json",
      "openloop item show <item-id-or-key> --json",
    ],
    validValues: { selectors: ["id", "key"] },
  });
}

export function evidencePath(stateRoot: string, id: string): string {
  return join(stateRoot, "evidence", `${id}.json`);
}

export function compareEvidenceDesc(
  a: EvidenceProjection,
  b: EvidenceProjection,
): number {
  return b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id);
}

function toEvidenceCandidate(evidence: EvidenceProjection) {
  return {
    key: evidence.key,
    id: evidence.id,
    item_key: evidence.item_key,
    kind: evidence.kind,
    status: evidence.status,
    summary: evidence.summary,
    created_at: evidence.created_at,
  };
}
