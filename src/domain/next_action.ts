import { findCommandContract } from "./command_registry.js";

export type NextActionKind =
  | "inspect"
  | "list"
  | "search"
  | "prepare_stage"
  | "submit_stage_result"
  | "add_evidence"
  | "add_artifact"
  | "transition"
  | "block"
  | "close"
  | "reopen"
  | "validate"
  | "check_input"
  | "show_contract"
  | "export"
  | "import"
  | "init"
  | "mutate";

export type NextAction = {
  kind: NextActionKind;
  label: string;
  command: string;
  safe: boolean;
  requires_decision: boolean;
  missing_input: string[];
};

export type SuggestedCommandsWithNextActions = {
  suggested_commands: string[];
  next_actions: NextAction[];
};

type NextActionOverrides = Partial<
  Pick<NextAction, "kind" | "label" | "safe" | "requires_decision">
>;

export function commandToNextAction(
  command: string,
  overrides: NextActionOverrides = {},
): NextAction {
  const inferred = inferAction(command);

  return {
    kind: overrides.kind ?? inferred.kind,
    label: overrides.label ?? inferred.label,
    command,
    safe: overrides.safe ?? inferred.safe,
    requires_decision:
      overrides.requires_decision ?? inferred.requires_decision,
    missing_input: missingInputForCommand(command),
  };
}

export function commandsToNextActions(commands: string[]): NextAction[] {
  return Array.from(new Set(commands)).map((command) =>
    commandToNextAction(command),
  );
}

export function withNextActions(
  suggestedCommands: string[],
): SuggestedCommandsWithNextActions {
  return {
    suggested_commands: suggestedCommands,
    next_actions: commandsToNextActions(suggestedCommands),
  };
}

export function ensureNextActionsForSuggestedCommands<T>(value: T): T {
  return ensureNextActions(value) as T;
}

function inferAction(command: string): Omit<NextAction, "command"> {
  const contract = findCommandContract(command);
  if (contract) {
    return action(
      contract.next_action.kind,
      contract.next_action.label,
      contract.safe,
      contract.requires_decision,
    );
  }

  return action("inspect", "Run command", false, true);
}

function action(
  kind: NextActionKind,
  label: string,
  safe: boolean,
  requiresDecision: boolean,
): Omit<NextAction, "command"> {
  return {
    kind,
    label,
    safe,
    requires_decision: requiresDecision,
    missing_input: [],
  };
}

function missingInputForCommand(command: string): string[] {
  return Array.from(command.matchAll(/<([^>]+)>/g), (match) => match[1]).filter(
    (value): value is string => Boolean(value),
  );
}

function ensureNextActions(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(ensureNextActions);
  }

  if (!isRecord(value)) {
    return value;
  }

  const normalized = Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      ensureNextActions(entry),
    ]),
  );
  const suggestedCommands = stringArray(normalized.suggested_commands);
  if (!suggestedCommands) {
    return normalized;
  }

  return {
    ...normalized,
    next_actions: mergeNextActions(
      suggestedCommands,
      Array.isArray(normalized.next_actions)
        ? normalized.next_actions
        : undefined,
    ),
  };
}

function mergeNextActions(
  commands: string[],
  existing: unknown[] | undefined,
): NextAction[] {
  const existingByCommand = new Map<string, NextAction>();
  for (const actionCandidate of existing ?? []) {
    if (isNextAction(actionCandidate)) {
      existingByCommand.set(actionCandidate.command, actionCandidate);
    }
  }

  return Array.from(new Set(commands)).map((command) => {
    const existingAction = existingByCommand.get(command);
    return existingAction ?? commandToNextAction(command);
  });
}

function stringArray(value: unknown): string[] | null {
  return Array.isArray(value) &&
    value.every((entry) => typeof entry === "string")
    ? value
    : null;
}

function isNextAction(value: unknown): value is NextAction {
  return (
    isRecord(value) &&
    typeof value.kind === "string" &&
    typeof value.label === "string" &&
    typeof value.command === "string" &&
    typeof value.safe === "boolean" &&
    typeof value.requires_decision === "boolean" &&
    Array.isArray(value.missing_input) &&
    value.missing_input.every((entry) => typeof entry === "string")
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
