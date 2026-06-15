import { z } from "zod";

export const stableKeySchema = z
  .string()
  .min(1)
  .regex(/^[a-z0-9][a-z0-9-]*[a-z0-9]$/);

export const refTypeSchema = z.enum(["inline", "path", "url", "external"]);

export const supportRefSchema = z
  .object({
    type: refTypeSchema,
    uri: z.string().min(1).nullable().optional(),
    path: z.string().min(1).nullable().optional(),
    external: z.unknown().nullable().optional(),
  })
  .passthrough();

export const checksumSchema = z
  .object({
    algorithm: z.string().min(1),
    value: z.string().min(1),
  })
  .passthrough();

export const producerSchema = z
  .object({
    kind: z.string().min(1),
    name: z.string().min(1).optional(),
  })
  .passthrough();

export const recordMetadataSchema = z.record(z.unknown());

export const timestampSchema = z.string().datetime({ offset: true });
