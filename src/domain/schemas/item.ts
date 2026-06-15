import { z } from "zod";

import { workflowProfileSchema } from "./workflow.js";

export const itemStageSchema = z.enum([
  "triaging",
  "diagnosing",
  "shaping",
  "fixing_or_codifying",
  "verifying",
  "institutionalizing",
  "monitoring",
]);

export const itemStatusSchema = z.enum(["open", "blocked", "closed"]);

export const closeDispositionSchema = z.enum([
  "resolved",
  "duplicate",
  "not_actionable",
  "superseded",
  "accepted_risk",
  "externalized",
]);

export const itemBlockerSchema = z.object({
  reason: z.string().min(1),
  created_at: z.string().datetime(),
  event_id: z.string().regex(/^evt_[0-9A-HJKMNP-TV-Z]{26}$/),
});

export const itemCloseSchema = z.object({
  disposition: closeDispositionSchema,
  reason: z.string().min(1),
  closed_at: z.string().datetime(),
  event_id: z.string().regex(/^evt_[0-9A-HJKMNP-TV-Z]{26}$/),
});

export const itemInputSchema = z.object({
  key: z
    .string()
    .min(1)
    .regex(/^[a-z0-9][a-z0-9-]*[a-z0-9]$/)
    .optional(),
  name: z.string().min(1),
  summary: z.string().min(1),
  tags: z.array(z.string().min(1)).optional(),
  workflow_profile: workflowProfileSchema.optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const itemProjectionSchema = z.object({
  schema_version: z.literal(1),
  id: z.string().regex(/^item_[0-9A-HJKMNP-TV-Z]{26}$/),
  key: z.string().min(1),
  name: z.string().min(1),
  summary: z.string().min(1),
  tags: z.array(z.string().min(1)),
  workflow_profile: workflowProfileSchema.optional(),
  stage: itemStageSchema,
  status: itemStatusSchema,
  blockers: z.array(itemBlockerSchema).optional(),
  close: itemCloseSchema.optional(),
  linked_signal_ids: z.array(z.string().regex(/^sig_[0-9A-HJKMNP-TV-Z]{26}$/)),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
  last_event_id: z.string().regex(/^evt_[0-9A-HJKMNP-TV-Z]{26}$/),
  revision: z.number().int().positive(),
  metadata: z.record(z.unknown()).optional(),
});

export type ItemInput = z.infer<typeof itemInputSchema>;
export type ItemProjection = z.infer<typeof itemProjectionSchema>;
export type ItemStage = z.infer<typeof itemStageSchema>;
export type ItemStatus = z.infer<typeof itemStatusSchema>;
export type CloseDisposition = z.infer<typeof closeDispositionSchema>;
