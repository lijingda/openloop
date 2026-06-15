import { join } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import {
  itemProjectionSchema,
  type ItemProjection,
} from "../domain/schemas/item.js";
import { readProjectionDirectory } from "./projections.js";

export async function readItems(stateRoot: string): Promise<ItemProjection[]> {
  return readProjectionDirectory(
    join(stateRoot, "items"),
    itemProjectionSchema,
  );
}

export async function resolveItem(
  stateRoot: string,
  selector: string,
): Promise<ItemProjection> {
  const items = await readItems(stateRoot);
  const matches = items.filter(
    (item) => item.id === selector || item.key === selector,
  );

  if (matches.length === 1) {
    return matches[0] as ItemProjection;
  }

  if (matches.length > 1) {
    throw new OpenLoopError({
      code: "ambiguous_selector",
      message: "Multiple items matched selector.",
      details: { selector },
      candidates: matches.map(toItemCandidate),
      suggestedCommands: [
        `openloop item search "${selector}" --json`,
        "openloop item show <exact-id-or-key> --json",
      ],
      validValues: { selectors: ["id", "key"] },
    });
  }

  throw new OpenLoopError({
    code: "unknown_selector",
    message: "No item matched selector.",
    details: { selector, object_type: "item" },
    suggestedCommands: [
      `openloop item search "${selector}" --json`,
      "openloop agenda list --json",
    ],
    validValues: { selectors: ["id", "key"] },
  });
}

export function itemPath(stateRoot: string, id: string): string {
  return join(stateRoot, "items", `${id}.json`);
}

function toItemCandidate(item: ItemProjection) {
  return {
    key: item.key,
    id: item.id,
    name: item.name,
    summary: item.summary,
    stage: item.stage,
    status: item.status,
    tags: item.tags,
    updated_at: item.updated_at,
  };
}
