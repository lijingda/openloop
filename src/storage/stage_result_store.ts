import { join } from "node:path";

import {
  stageResultProjectionSchema,
  type StageResultProjection,
} from "../domain/schemas/stage_result.js";
import { readProjectionDirectory } from "./projections.js";

export async function readStageResults(
  stateRoot: string,
): Promise<StageResultProjection[]> {
  return readProjectionDirectory(
    join(stateRoot, "stage-results"),
    stageResultProjectionSchema,
  );
}

export function stageResultPath(stateRoot: string, id: string): string {
  return join(stateRoot, "stage-results", `${id}.json`);
}

export async function readLatestStageResult(
  stateRoot: string,
  itemId: string,
): Promise<StageResultProjection | null> {
  return latestStageResultForItem(await readStageResults(stateRoot), itemId);
}

export function latestStageResultForItem(
  stageResults: StageResultProjection[],
  itemId: string,
): StageResultProjection | null {
  return (
    stageResults
      .filter((stageResult) => stageResult.item_id === itemId)
      .sort(compareStageResultsDesc)[0] ?? null
  );
}

export function compareStageResultsDesc(
  a: StageResultProjection,
  b: StageResultProjection,
): number {
  return b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id);
}
