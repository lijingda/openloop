import { join } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import {
  itemRelationProjectionSchema,
  type ItemRelationProjection,
  type ItemRelationStatus,
} from "../domain/schemas/item_relation.js";
import { readProjectionDirectory } from "./projections.js";

export type ItemRelationDirection = "incoming" | "outgoing" | "all";

export async function readItemRelations(
  stateRoot: string,
): Promise<ItemRelationProjection[]> {
  return readProjectionDirectory(
    join(stateRoot, "relations"),
    itemRelationProjectionSchema,
  );
}

export async function readItemRelationsForItem(
  stateRoot: string,
  itemId: string,
  input: {
    direction?: ItemRelationDirection;
    status?: ItemRelationStatus | "all";
  } = {},
): Promise<ItemRelationProjection[]> {
  const direction = input.direction ?? "all";
  const status = input.status ?? "all";

  return (await readItemRelations(stateRoot))
    .filter((relation) => {
      if (direction === "incoming") {
        return relation.target_item_id === itemId;
      }
      if (direction === "outgoing") {
        return relation.source_item_id === itemId;
      }

      return (
        relation.source_item_id === itemId || relation.target_item_id === itemId
      );
    })
    .filter((relation) =>
      status === "all" ? true : relation.status === status,
    )
    .sort(compareRelationsDesc);
}

export async function readActiveDependsOnRelationsForItem(
  stateRoot: string,
  itemId: string,
): Promise<ItemRelationProjection[]> {
  return (
    await readItemRelationsForItem(stateRoot, itemId, {
      direction: "outgoing",
      status: "active",
    })
  ).filter((relation) => relation.kind === "depends_on");
}

export async function resolveItemRelation(
  stateRoot: string,
  selector: string,
): Promise<ItemRelationProjection> {
  const relations = await readItemRelations(stateRoot);
  const matches = relations.filter(
    (relation) => relation.id === selector || relation.key === selector,
  );

  if (matches.length === 1) {
    return matches[0] as ItemRelationProjection;
  }

  if (matches.length > 1) {
    throw new OpenLoopError({
      code: "ambiguous_selector",
      message: "Multiple item relations matched selector.",
      details: { selector },
      candidates: matches.map(toRelationCandidate),
      suggestedCommands: [
        "openloop item relation list <item-id-or-key> --json",
        "openloop item relation satisfy <exact-id-or-key> --reason <reason> --json",
      ],
      validValues: { selectors: ["id", "key"] },
    });
  }

  throw new OpenLoopError({
    code: "unknown_selector",
    message: "No item relation matched selector.",
    details: { selector, object_type: "item_relation" },
    suggestedCommands: [
      "openloop item relation list <item-id-or-key> --json",
      "openloop agenda list --json",
    ],
    validValues: { selectors: ["id", "key"] },
  });
}

export function itemRelationPath(stateRoot: string, id: string): string {
  return join(stateRoot, "relations", `${id}.json`);
}

export function compareRelationsDesc(
  a: ItemRelationProjection,
  b: ItemRelationProjection,
): number {
  return b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id);
}

function toRelationCandidate(relation: ItemRelationProjection) {
  return {
    key: relation.key,
    id: relation.id,
    kind: relation.kind,
    status: relation.status,
    source_item_key: relation.source_item_key,
    target_item_key: relation.target_item_key,
    updated_at: relation.updated_at,
  };
}
