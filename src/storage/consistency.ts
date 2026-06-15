import { OpenLoopError } from "../domain/errors.js";
import type { ArtifactProjection } from "../domain/schemas/artifact.js";
import type { EvidenceProjection } from "../domain/schemas/evidence.js";
import type { ItemProjection } from "../domain/schemas/item.js";
import type { ItemRelationProjection } from "../domain/schemas/item_relation.js";
import type { SignalProjection } from "../domain/schemas/signal.js";
import type { StageResultProjection } from "../domain/schemas/stage_result.js";
import { readArtifacts } from "./artifact_store.js";
import { readEvidence } from "./evidence_store.js";
import { readItemRelations } from "./item_relation_store.js";
import { readEvents } from "./event_log.js";
import { readItems } from "./item_store.js";
import { readSignals } from "./signal_store.js";
import { readStageResults } from "./stage_result_store.js";

type ProjectionWithEvent =
  | SignalProjection
  | ItemProjection
  | ItemRelationProjection
  | StageResultProjection
  | EvidenceProjection
  | ArtifactProjection;

export async function assertProjectionEventsExist(
  stateRoot: string,
): Promise<void> {
  const eventIds = new Set(
    (await readEvents(stateRoot)).map((event) => event.id),
  );
  const projections: ProjectionWithEvent[] = [
    ...(await readSignals(stateRoot)),
    ...(await readItems(stateRoot)),
    ...(await readItemRelations(stateRoot)),
    ...(await readStageResults(stateRoot)),
    ...(await readEvidence(stateRoot)),
    ...(await readArtifacts(stateRoot)),
  ];
  const missing = projections.find(
    (projection) => !eventIds.has(projection.last_event_id),
  );

  if (!missing) {
    return;
  }

  throw new OpenLoopError({
    code: "consistency_error",
    message:
      "OpenLoop projections reference missing events. Run openloop validate --check consistency.",
    details: {
      object_id: missing.id,
      last_event_id: missing.last_event_id,
      suggested_commands: ["openloop validate --check consistency --json"],
    },
    suggestedCommands: [
      "openloop validate --check consistency --json",
      "openloop status --json",
    ],
  });
}
