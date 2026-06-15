import { z } from "zod";

export const loopEventSchema = z.object({
  id: z.string().regex(/^evt_[0-9A-HJKMNP-TV-Z]{26}$/),
  kind: z.string().min(1),
  created_at: z.string().datetime(),
  object_type: z.string().min(1),
  object_id: z.string().min(1),
  object_key: z.string().min(1).nullable(),
  summary: z.string().min(1),
  before: z.unknown(),
  after: z.unknown(),
  idempotency_key: z.string().min(1).nullable(),
  request_fingerprint: z.string().min(1).nullable(),
});

export type LoopEventShape = z.infer<typeof loopEventSchema>;
