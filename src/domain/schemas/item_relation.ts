import { z } from "zod";

import { stableKeySchema, timestampSchema } from "./support_record.js";

export const itemRelationKindSchema = z.enum([
  "depends_on",
  "part_of",
  "relates_to",
  "supersedes",
]);

export const itemRelationStatusSchema = z.enum([
  "active",
  "satisfied",
  "waived",
  "removed",
]);

export const itemRelationProjectionSchema = z.object({
  schema_version: z.literal(1),
  id: z.string().regex(/^rel_[0-9A-HJKMNP-TV-Z]{26}$/),
  key: stableKeySchema,
  kind: itemRelationKindSchema,
  source_item_id: z.string().regex(/^item_[0-9A-HJKMNP-TV-Z]{26}$/),
  source_item_key: stableKeySchema,
  target_item_id: z.string().regex(/^item_[0-9A-HJKMNP-TV-Z]{26}$/),
  target_item_key: stableKeySchema,
  status: itemRelationStatusSchema,
  reason: z.string().min(1),
  status_reason: z.string().min(1).optional(),
  evidence_ids: z.array(z.string().regex(/^ev_[0-9A-HJKMNP-TV-Z]{26}$/)),
  created_at: timestampSchema,
  updated_at: timestampSchema,
  last_event_id: z.string().regex(/^evt_[0-9A-HJKMNP-TV-Z]{26}$/),
  revision: z.number().int().positive(),
  metadata: z.record(z.unknown()).optional(),
  extensions: z.record(z.unknown()).optional(),
});

export type ItemRelationKind = z.infer<typeof itemRelationKindSchema>;
export type ItemRelationProjection = z.infer<
  typeof itemRelationProjectionSchema
>;
export type ItemRelationStatus = z.infer<typeof itemRelationStatusSchema>;
