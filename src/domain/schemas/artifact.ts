import { z } from "zod";

import {
  checksumSchema,
  recordMetadataSchema,
  stableKeySchema,
  supportRefSchema,
  timestampSchema,
} from "./support_record.js";

export const artifactKindSchema = z.enum([
  "file",
  "url",
  "log",
  "screenshot",
  "report",
  "trace",
  "document",
  "spreadsheet",
  "patch",
  "external_object",
  "other",
]);

export const artifactInputSchema = z
  .object({
    schema_version: z.literal(1).optional(),
    key: stableKeySchema.optional(),
    kind: artifactKindSchema,
    summary: z.string().min(1),
    ref: supportRefSchema,
    media_type: z.string().min(1).optional(),
    size_bytes: z.number().int().nonnegative().optional(),
    checksum: checksumSchema.nullable().optional(),
    created_at: timestampSchema.optional(),
    metadata: recordMetadataSchema.optional(),
    extensions: recordMetadataSchema.optional(),
  })
  .strict();

export const artifactProjectionSchema = z.object({
  schema_version: z.literal(1),
  id: z.string().regex(/^art_[0-9A-HJKMNP-TV-Z]{26}$/),
  key: stableKeySchema,
  item_id: z.string().regex(/^item_[0-9A-HJKMNP-TV-Z]{26}$/),
  item_key: z.string().min(1),
  kind: artifactKindSchema,
  summary: z.string().min(1),
  ref: supportRefSchema,
  media_type: z.string().min(1).nullable(),
  size_bytes: z.number().int().nonnegative().nullable(),
  checksum: checksumSchema.nullable(),
  metadata: recordMetadataSchema,
  extensions: recordMetadataSchema,
  created_at: timestampSchema,
  updated_at: timestampSchema,
  last_event_id: z.string().regex(/^evt_[0-9A-HJKMNP-TV-Z]{26}$/),
  revision: z.number().int().positive(),
});

export type ArtifactInput = z.infer<typeof artifactInputSchema>;
export type ArtifactKind = z.infer<typeof artifactKindSchema>;
export type ArtifactProjection = z.infer<typeof artifactProjectionSchema>;
