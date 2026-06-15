import { z } from "zod";

export const stageClassSchema = z.enum([
  "intake",
  "understanding",
  "shaping",
  "changing",
  "validating",
  "operationalizing",
  "observing",
]);

export const workflowProfileSchema = z.enum([
  "loop.standard",
  "coding.standard",
  "coding.bugfix",
  "coding.feature",
  "coding.refactor",
  "coding.hotfix",
  "coding.experiment",
]);

export const DEFAULT_WORKFLOW_PROFILE = "coding.standard" as const;

export type StageClass = z.infer<typeof stageClassSchema>;
export type WorkflowProfile = z.infer<typeof workflowProfileSchema>;
