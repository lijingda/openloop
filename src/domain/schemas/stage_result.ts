import { z } from "zod";

import { closeDispositionSchema, itemStageSchema } from "./item.js";

export const stageResultOutcomeSchema = z.enum([
  "completed",
  "blocked",
  "failed",
  "skipped",
]);

export const stageResultRecommendationKindSchema = z.enum([
  "transition",
  "block",
  "close",
  "reopen",
  "link_signal",
  "none",
]);

export const stageResultRecommendationSchema = z
  .object({
    kind: stageResultRecommendationKindSchema,
    to: itemStageSchema.optional(),
    disposition: closeDispositionSchema.optional(),
    reason: z.string().min(1).optional(),
    signal: z.string().min(1).optional(),
  })
  .passthrough()
  .superRefine((recommendation, context) => {
    if (recommendation.kind === "transition" && !recommendation.to) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "transition recommendations require a target stage.",
        path: ["to"],
      });
    }
  });

export const stageResultInputSchema = z
  .object({
    schema_version: z.literal(1).optional(),
    stage: itemStageSchema,
    outcome: stageResultOutcomeSchema,
    summary: z.string().min(1),
    evidence: z.array(z.unknown()).optional(),
    artifacts: z.array(z.unknown()).optional(),
    blockers: z.array(z.unknown()).optional(),
    recommendations: z.array(stageResultRecommendationSchema).optional(),
    confidence: z.unknown().optional(),
    extensions: z.record(z.unknown()).optional(),
  })
  .strict();

export const stageResultProjectionSchema = z.object({
  schema_version: z.literal(1),
  id: z.string().regex(/^sr_[0-9A-HJKMNP-TV-Z]{26}$/),
  item_id: z.string().regex(/^item_[0-9A-HJKMNP-TV-Z]{26}$/),
  item_key: z.string().min(1),
  stage: itemStageSchema,
  outcome: stageResultOutcomeSchema,
  summary: z.string().min(1),
  evidence: z.array(z.unknown()),
  artifacts: z.array(z.unknown()),
  blockers: z.array(z.unknown()),
  recommendations: z.array(stageResultRecommendationSchema),
  confidence: z.unknown().optional(),
  extensions: z.record(z.unknown()),
  created_at: z.string().datetime(),
  last_event_id: z.string().regex(/^evt_[0-9A-HJKMNP-TV-Z]{26}$/),
  revision: z.number().int().positive(),
});

export type StageResultInput = z.infer<typeof stageResultInputSchema>;
export type StageResultOutcome = z.infer<typeof stageResultOutcomeSchema>;
export type StageResultProjection = z.infer<typeof stageResultProjectionSchema>;
export type StageResultRecommendation = z.infer<
  typeof stageResultRecommendationSchema
>;
