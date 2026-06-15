import { join } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import {
  artifactProjectionSchema,
  type ArtifactProjection,
} from "../domain/schemas/artifact.js";
import { readProjectionDirectory } from "./projections.js";

export async function readArtifacts(
  stateRoot: string,
): Promise<ArtifactProjection[]> {
  return readProjectionDirectory(
    join(stateRoot, "artifacts"),
    artifactProjectionSchema,
  );
}

export async function readArtifactsForItem(
  stateRoot: string,
  itemId: string,
): Promise<ArtifactProjection[]> {
  return (await readArtifacts(stateRoot))
    .filter((artifact) => artifact.item_id === itemId)
    .sort(compareArtifactsDesc);
}

export async function resolveArtifact(
  stateRoot: string,
  selector: string,
): Promise<ArtifactProjection> {
  const artifacts = await readArtifacts(stateRoot);
  const matches = artifacts.filter(
    (artifact) => artifact.id === selector || artifact.key === selector,
  );

  if (matches.length === 1) {
    return matches[0] as ArtifactProjection;
  }

  if (matches.length > 1) {
    throw new OpenLoopError({
      code: "ambiguous_selector",
      message: "Multiple artifacts matched selector.",
      details: { selector },
      candidates: matches.map(toArtifactCandidate),
      suggestedCommands: [
        "openloop artifact show <exact-id-or-key> --json",
        "openloop item show <item-id-or-key> --json",
      ],
      validValues: { selectors: ["id", "key"] },
    });
  }

  throw new OpenLoopError({
    code: "unknown_selector",
    message: "No artifact matched selector.",
    details: { selector, object_type: "artifact" },
    suggestedCommands: [
      "openloop artifact list <item-id-or-key> --json",
      "openloop item show <item-id-or-key> --json",
    ],
    validValues: { selectors: ["id", "key"] },
  });
}

export function artifactPath(stateRoot: string, id: string): string {
  return join(stateRoot, "artifacts", `${id}.json`);
}

export function compareArtifactsDesc(
  a: ArtifactProjection,
  b: ArtifactProjection,
): number {
  return b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id);
}

function toArtifactCandidate(artifact: ArtifactProjection) {
  return {
    key: artifact.key,
    id: artifact.id,
    item_key: artifact.item_key,
    kind: artifact.kind,
    summary: artifact.summary,
    created_at: artifact.created_at,
  };
}
