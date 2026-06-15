import { z } from "zod";

import { workflowProfileSchema } from "./workflow.js";

export const backendTypeSchema = z.enum(["workspace", "user", "git", "custom"]);

export const projectSchema = z.object({
  schema_version: z.literal(1),
  id: z.string().regex(/^proj_[0-9A-HJKMNP-TV-Z]{26}$/),
  name: z.string().min(1),
  created_at: z.string().datetime(),
});

export const configSchema = z.object({
  schema_version: z.literal(1),
  backend: z.object({
    type: backendTypeSchema,
  }),
  workflow_profile: workflowProfileSchema.optional(),
});

export type BackendType = z.infer<typeof backendTypeSchema>;
export type OpenLoopProject = z.infer<typeof projectSchema>;
export type OpenLoopConfig = z.infer<typeof configSchema>;
