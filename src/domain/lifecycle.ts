import { OpenLoopError } from "./errors.js";
import {
  allowedTransitionsFrom,
  isTransitionAllowed,
  normalizeWorkflowProfile,
} from "./stage.js";
import {
  closeDispositionSchema,
  itemStageSchema,
  type CloseDisposition,
  type ItemProjection,
  type ItemStage,
} from "./schemas/item.js";

export function parseItemStage(stage: string | undefined): ItemStage {
  if (!stage) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "Lifecycle transition requires a target stage.",
      details: {
        required_option: "--to",
        valid_stages: itemStageSchema.options,
      },
      suggestedCommands: ["openloop item show <id-or-key> --json"],
      validValues: { stages: itemStageSchema.options },
    });
  }

  const parsed = itemStageSchema.safeParse(stage);
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "Unknown lifecycle stage.",
      details: { stage, valid_stages: itemStageSchema.options },
      suggestedCommands: ["openloop item show <id-or-key> --json"],
      validValues: { stages: itemStageSchema.options },
    });
  }

  return parsed.data;
}

export function parseCloseDisposition(
  disposition: string | undefined,
): CloseDisposition {
  if (!disposition) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "item close requires a close disposition.",
      details: {
        required_option: "--disposition",
        valid_dispositions: closeDispositionSchema.options,
      },
      suggestedCommands: ["openloop item show <id-or-key> --json"],
      validValues: { close_dispositions: closeDispositionSchema.options },
    });
  }

  const parsed = closeDispositionSchema.safeParse(disposition);
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: "Unknown close disposition.",
      details: {
        disposition,
        valid_dispositions: closeDispositionSchema.options,
      },
      suggestedCommands: ["openloop item show <id-or-key> --json"],
      validValues: { close_dispositions: closeDispositionSchema.options },
    });
  }

  return parsed.data;
}

export function assertReason(
  reason: string | undefined,
  command: string,
): string {
  const normalized = reason?.trim();
  if (!normalized) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: `${command} requires a non-empty reason.`,
      details: { required_option: "--reason" },
      suggestedCommands: ["openloop item show <id-or-key> --json"],
    });
  }

  return normalized;
}

export function assertCanTransitionStage(
  item: ItemProjection,
  target: ItemStage,
): void {
  if (item.status !== "open") {
    throw new OpenLoopError({
      code: "status_conflict",
      message: "Only open items can transition lifecycle stage.",
      details: {
        item_key: item.key,
        status: item.status,
        current_stage: item.stage,
        target_stage: target,
      },
      suggestedCommands: [
        `openloop item show ${item.key} --json`,
        `openloop item reopen ${item.key} --reason <reason> --json`,
      ],
      validValues: { statuses: ["open"] },
    });
  }

  const workflowProfile = normalizeWorkflowProfile(item.workflow_profile);

  if (!isTransitionAllowed(item.stage, target, workflowProfile)) {
    throw new OpenLoopError({
      code: "invalid_transition",
      message: "Lifecycle transition is not structurally allowed.",
      details: {
        item_key: item.key,
        workflow_profile: workflowProfile,
        from: item.stage,
        to: target,
        allowed_transitions: allowedTransitionsFrom(
          item.stage,
          workflowProfile,
        ).map((transition) => transition.to),
      },
      suggestedCommands: [
        `openloop item show ${item.key} --json`,
        `openloop stage result show ${item.key} --latest --json`,
      ],
      validValues: {
        stages: itemStageSchema.options,
        allowed_next_stages: allowedTransitionsFrom(
          item.stage,
          workflowProfile,
        ).map((transition) => transition.to),
      },
    });
  }
}

export function assertCanBlock(item: ItemProjection): void {
  if (item.status !== "open") {
    throw new OpenLoopError({
      code: "status_conflict",
      message: "Only open items can be blocked.",
      details: { item_key: item.key, status: item.status },
      suggestedCommands: [
        `openloop item show ${item.key} --json`,
        `openloop item reopen ${item.key} --reason <reason> --json`,
      ],
      validValues: { statuses: ["open"] },
    });
  }
}

export function assertCanReopen(item: ItemProjection): void {
  if (item.status !== "blocked" && item.status !== "closed") {
    throw new OpenLoopError({
      code: "status_conflict",
      message: "Only blocked or closed items can be reopened.",
      details: { item_key: item.key, status: item.status },
      suggestedCommands: [`openloop item show ${item.key} --json`],
      validValues: { statuses: ["blocked", "closed"] },
    });
  }
}

export function assertCanClose(item: ItemProjection): void {
  if (item.status !== "open" && item.status !== "blocked") {
    throw new OpenLoopError({
      code: "status_conflict",
      message: "Only open or blocked items can be closed.",
      details: { item_key: item.key, status: item.status },
      suggestedCommands: [`openloop item show ${item.key} --json`],
      validValues: {
        statuses: ["open", "blocked"],
        close_dispositions: closeDispositionSchema.options,
      },
    });
  }
}

export function assertCanAttachToItem(
  item: ItemProjection,
  attachmentKind: "evidence" | "artifact" | "stage_result",
): void {
  if (item.status === "closed") {
    throw new OpenLoopError({
      code: "status_conflict",
      message:
        "Closed items cannot accept new evidence, artifacts, or stage results. Reopen the item first.",
      details: {
        item_key: item.key,
        status: item.status,
        attachment_kind: attachmentKind,
        suggested_commands: [
          `openloop item reopen ${item.key} --reason <reason>`,
        ],
      },
      suggestedCommands: [
        `openloop item show ${item.key} --json`,
        `openloop item reopen ${item.key} --reason <reason> --json`,
      ],
      validValues: { statuses: ["open", "blocked"] },
    });
  }
}
