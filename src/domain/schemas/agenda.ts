import { z } from "zod";

export const agendaKindSchema = z.enum([
  "validation_blocker",
  "unprocessed_signal",
  "monitoring_recurrence",
  "blocked_item",
  "dependency_blocker",
  "stage_ready",
  "stale_item",
  "stage_work",
  "open_item",
]);

export type AgendaKind = z.infer<typeof agendaKindSchema>;
