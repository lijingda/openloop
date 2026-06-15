import { z } from "zod";

import {
  checksumSchema,
  producerSchema,
  recordMetadataSchema,
  stableKeySchema,
  supportRefSchema,
  timestampSchema,
} from "./support_record.js";

export const evidenceKindSchema = z.enum([
  "note",
  "file",
  "url",
  "command",
  "metric",
  "review",
  "external_object",
  "report",
  "artifact_ref",
]);

export const evidenceStatusSchema = z.enum([
  "unknown",
  "passed",
  "failed",
  "blocked",
  "informational",
]);

export const evidenceInputSchema = z
  .object({
    schema_version: z.literal(1).optional(),
    key: stableKeySchema.optional(),
    kind: evidenceKindSchema,
    summary: z.string().min(1),
    ref: supportRefSchema.optional(),
    status: evidenceStatusSchema.optional(),
    created_at: timestampSchema.optional(),
    producer: producerSchema.optional(),
    checksum: checksumSchema.nullable().optional(),
    metadata: recordMetadataSchema.optional(),
    extensions: recordMetadataSchema.optional(),
  })
  .strict();

export const evidenceProjectionSchema = z.object({
  schema_version: z.literal(1),
  id: z.string().regex(/^ev_[0-9A-HJKMNP-TV-Z]{26}$/),
  key: stableKeySchema,
  item_id: z.string().regex(/^item_[0-9A-HJKMNP-TV-Z]{26}$/),
  item_key: z.string().min(1),
  kind: evidenceKindSchema,
  summary: z.string().min(1),
  ref: supportRefSchema.nullable(),
  status: evidenceStatusSchema,
  producer: producerSchema.nullable(),
  checksum: checksumSchema.nullable(),
  metadata: recordMetadataSchema,
  extensions: recordMetadataSchema,
  created_at: timestampSchema,
  updated_at: timestampSchema,
  last_event_id: z.string().regex(/^evt_[0-9A-HJKMNP-TV-Z]{26}$/),
  revision: z.number().int().positive(),
});

export type EvidenceInput = z.infer<typeof evidenceInputSchema>;
export type EvidenceKind = z.infer<typeof evidenceKindSchema>;
export type EvidenceProjection = z.infer<typeof evidenceProjectionSchema>;
export type EvidenceStatus = z.infer<typeof evidenceStatusSchema>;
