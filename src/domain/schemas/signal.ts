import { z } from "zod";

export const signalDispositionSchema = z.enum([
  "unprocessed",
  "linked",
  "ignored",
  "duplicate",
  "superseded",
]);

export const signalSourceSchema = z.object({
  kind: z.string().min(1),
  ref: z.string().min(1),
});

export const signalDispositionReferenceSchema = z.object({
  type: z.enum(["signal", "item"]),
  id: z.string().regex(/^(sig|item)_[0-9A-HJKMNP-TV-Z]{26}$/),
  key: z.string().min(1),
  summary: z.string().min(1).optional(),
});

export const signalDispositionRecordSchema = z.object({
  disposition: signalDispositionSchema,
  reason: z.string().min(1),
  event_id: z.string().regex(/^evt_[0-9A-HJKMNP-TV-Z]{26}$/),
  created_at: z.string().datetime(),
  reference: signalDispositionReferenceSchema.optional(),
});

export const signalInputSchema = z.object({
  key: z
    .string()
    .min(1)
    .regex(/^[a-z0-9][a-z0-9-]*[a-z0-9]$/)
    .optional(),
  summary: z.string().min(1),
  source: signalSourceSchema.optional(),
  dedupe_key: z.string().min(1).optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const signalProjectionSchema = z.object({
  schema_version: z.literal(1),
  id: z.string().regex(/^sig_[0-9A-HJKMNP-TV-Z]{26}$/),
  key: z.string().min(1),
  summary: z.string().min(1),
  source: signalSourceSchema.optional(),
  dedupe_key: z.string().min(1).optional(),
  disposition: signalDispositionSchema,
  linked_item_ids: z.array(z.string()),
  disposition_history: z.array(signalDispositionRecordSchema).optional(),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
  last_event_id: z.string().regex(/^evt_[0-9A-HJKMNP-TV-Z]{26}$/),
  revision: z.number().int().positive(),
  metadata: z.record(z.unknown()).optional(),
});

export type SignalDisposition = z.infer<typeof signalDispositionSchema>;
export type SignalDispositionRecord = z.infer<
  typeof signalDispositionRecordSchema
>;
export type SignalInput = z.infer<typeof signalInputSchema>;
export type SignalProjection = z.infer<typeof signalProjectionSchema>;
