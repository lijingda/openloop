import type { NextActionKind } from "./next_action.js";

export type CommandCategory =
  | "read"
  | "mutation"
  | "preflight"
  | "introspection"
  | "portable"
  | "workbench";

export type WorkbenchRequirement = "required" | "optional" | "none";

export type InputContractKind =
  | "signal"
  | "item"
  | "stage-result"
  | "evidence"
  | "artifact";

export type CommandContract = {
  id: string;
  command_prefix: string;
  category: CommandCategory;
  workbench: WorkbenchRequirement;
  mutates_state: boolean;
  writes_event: boolean;
  supports_idempotency: boolean;
  safe: boolean;
  requires_decision: boolean;
  next_action: {
    kind: NextActionKind;
    label: string;
  };
  input_contract?: InputContractKind;
};

export const COMMAND_CONTRACTS = [
  command({
    id: "init",
    command_prefix: "openloop init",
    category: "workbench",
    workbench: "none",
    mutates_state: true,
    safe: false,
    next_action: { kind: "init", label: "Initialize workbench" },
  }),
  command({
    id: "status",
    command_prefix: "openloop status",
    category: "read",
    safe: true,
    next_action: { kind: "inspect", label: "Inspect workbench status" },
  }),
  command({
    id: "validate",
    command_prefix: "openloop validate",
    category: "read",
    safe: true,
    next_action: { kind: "validate", label: "Validate workbench state" },
  }),
  command({
    id: "contract.show",
    command_prefix: "openloop contract show",
    category: "introspection",
    workbench: "none",
    safe: true,
    next_action: { kind: "show_contract", label: "Show input contract" },
  }),
  command({
    id: "check.input.signal",
    command_prefix: "openloop check input signal",
    category: "preflight",
    safe: true,
    next_action: { kind: "check_input", label: "Check signal input" },
    input_contract: "signal",
  }),
  command({
    id: "check.input.item",
    command_prefix: "openloop check input item",
    category: "preflight",
    safe: true,
    next_action: { kind: "check_input", label: "Check item input" },
    input_contract: "item",
  }),
  command({
    id: "check.input.stage-result",
    command_prefix: "openloop check input stage-result",
    category: "preflight",
    safe: true,
    next_action: { kind: "check_input", label: "Check stage result input" },
    input_contract: "stage-result",
  }),
  command({
    id: "check.input.evidence",
    command_prefix: "openloop check input evidence",
    category: "preflight",
    safe: true,
    next_action: { kind: "check_input", label: "Check evidence input" },
    input_contract: "evidence",
  }),
  command({
    id: "check.input.artifact",
    command_prefix: "openloop check input artifact",
    category: "preflight",
    safe: true,
    next_action: { kind: "check_input", label: "Check artifact input" },
    input_contract: "artifact",
  }),
  command({
    id: "export",
    command_prefix: "openloop export",
    category: "portable",
    safe: true,
    next_action: { kind: "export", label: "Export workbench state" },
  }),
  command({
    id: "import",
    command_prefix: "openloop import",
    category: "portable",
    mutates_state: true,
    safe: false,
    requires_decision: true,
    next_action: { kind: "import", label: "Import workbench state" },
  }),
  command({
    id: "agenda.list",
    command_prefix: "openloop agenda list",
    category: "read",
    safe: true,
    next_action: { kind: "list", label: "List agenda entries" },
  }),
  command({
    id: "agenda.show",
    command_prefix: "openloop agenda show",
    category: "read",
    safe: true,
    next_action: { kind: "inspect", label: "Inspect agenda entry" },
  }),
  command({
    id: "report.open",
    command_prefix: "openloop report open",
    category: "read",
    safe: true,
    next_action: { kind: "inspect", label: "Inspect open report" },
  }),
  command({
    id: "stage.prepare",
    command_prefix: "openloop stage prepare",
    category: "read",
    safe: true,
    next_action: { kind: "prepare_stage", label: "Prepare stage context" },
  }),
  mutation({
    id: "stage.result.submit",
    command_prefix: "openloop stage result submit",
    next_action: { kind: "submit_stage_result", label: "Submit stage result" },
    input_contract: "stage-result",
  }),
  command({
    id: "stage.result.show",
    command_prefix: "openloop stage result show",
    category: "read",
    safe: true,
    next_action: { kind: "inspect", label: "Inspect stage result" },
  }),
  mutation({
    id: "signal.add",
    command_prefix: "openloop signal add",
    requires_decision: false,
    next_action: { kind: "mutate", label: "Add signal" },
    input_contract: "signal",
  }),
  command({
    id: "signal.list",
    command_prefix: "openloop signal list",
    category: "read",
    safe: true,
    next_action: { kind: "list", label: "List signals" },
  }),
  command({
    id: "signal.search",
    command_prefix: "openloop signal search",
    category: "read",
    safe: true,
    next_action: { kind: "search", label: "Search signals" },
  }),
  command({
    id: "signal.show",
    command_prefix: "openloop signal show",
    category: "read",
    safe: true,
    next_action: { kind: "inspect", label: "Inspect signal" },
  }),
  mutation({
    id: "signal.link",
    command_prefix: "openloop signal link",
    next_action: { kind: "mutate", label: "Update signal disposition" },
  }),
  mutation({
    id: "signal.ignore",
    command_prefix: "openloop signal ignore",
    next_action: { kind: "mutate", label: "Update signal disposition" },
  }),
  mutation({
    id: "signal.mark-duplicate",
    command_prefix: "openloop signal mark-duplicate",
    next_action: { kind: "mutate", label: "Update signal disposition" },
  }),
  mutation({
    id: "signal.supersede",
    command_prefix: "openloop signal supersede",
    next_action: { kind: "mutate", label: "Update signal disposition" },
  }),
  mutation({
    id: "evidence.add",
    command_prefix: "openloop evidence add",
    requires_decision: false,
    next_action: { kind: "add_evidence", label: "Add evidence" },
    input_contract: "evidence",
  }),
  command({
    id: "evidence.list",
    command_prefix: "openloop evidence list",
    category: "read",
    safe: true,
    next_action: { kind: "list", label: "List evidence" },
  }),
  command({
    id: "evidence.show",
    command_prefix: "openloop evidence show",
    category: "read",
    safe: true,
    next_action: { kind: "inspect", label: "Inspect evidence" },
  }),
  mutation({
    id: "artifact.add",
    command_prefix: "openloop artifact add",
    requires_decision: false,
    next_action: { kind: "add_artifact", label: "Add artifact" },
    input_contract: "artifact",
  }),
  command({
    id: "artifact.list",
    command_prefix: "openloop artifact list",
    category: "read",
    safe: true,
    next_action: { kind: "list", label: "List artifacts" },
  }),
  command({
    id: "artifact.show",
    command_prefix: "openloop artifact show",
    category: "read",
    safe: true,
    next_action: { kind: "inspect", label: "Inspect artifact" },
  }),
  mutation({
    id: "item.create",
    command_prefix: "openloop item create",
    next_action: { kind: "mutate", label: "Create loop item" },
    input_contract: "item",
  }),
  command({
    id: "item.list",
    command_prefix: "openloop item list",
    category: "read",
    safe: true,
    next_action: { kind: "list", label: "List loop items" },
  }),
  command({
    id: "item.search",
    command_prefix: "openloop item search",
    category: "read",
    safe: true,
    next_action: { kind: "search", label: "Search loop items" },
  }),
  command({
    id: "item.show",
    command_prefix: "openloop item show",
    category: "read",
    safe: true,
    next_action: { kind: "inspect", label: "Inspect loop item" },
  }),
  mutation({
    id: "item.transition",
    command_prefix: "openloop item transition",
    next_action: { kind: "transition", label: "Transition loop item" },
  }),
  mutation({
    id: "item.block",
    command_prefix: "openloop item block",
    next_action: { kind: "block", label: "Block loop item" },
  }),
  mutation({
    id: "item.reopen",
    command_prefix: "openloop item reopen",
    next_action: { kind: "reopen", label: "Reopen loop item" },
  }),
  mutation({
    id: "item.close",
    command_prefix: "openloop item close",
    next_action: { kind: "close", label: "Close loop item" },
  }),
  mutation({
    id: "item.relation.add",
    command_prefix: "openloop item relation add",
    next_action: { kind: "mutate", label: "Add item relation" },
  }),
  command({
    id: "item.relation.list",
    command_prefix: "openloop item relation list",
    category: "read",
    safe: true,
    next_action: { kind: "list", label: "List item relations" },
  }),
  mutation({
    id: "item.relation.satisfy",
    command_prefix: "openloop item relation satisfy",
    next_action: { kind: "mutate", label: "Satisfy item relation" },
  }),
  mutation({
    id: "item.relation.waive",
    command_prefix: "openloop item relation waive",
    next_action: { kind: "mutate", label: "Waive item relation" },
  }),
  mutation({
    id: "item.relation.remove",
    command_prefix: "openloop item relation remove",
    next_action: { kind: "mutate", label: "Remove item relation" },
  }),
] as const satisfies readonly CommandContract[];

export type CommandId = (typeof COMMAND_CONTRACTS)[number]["id"];

const CONTRACTS_BY_ID = new Map(
  COMMAND_CONTRACTS.map((contract) => [contract.id, contract]),
);

const CONTRACTS_BY_PREFIX_LENGTH = [...COMMAND_CONTRACTS].sort(
  (left, right) => right.command_prefix.length - left.command_prefix.length,
);

export function commandContractForId(id: string): CommandContract | null {
  return CONTRACTS_BY_ID.get(id) ?? null;
}

export function findCommandContract(command: string): CommandContract | null {
  return (
    CONTRACTS_BY_PREFIX_LENGTH.find((contract) =>
      commandMatchesPrefix(command, contract.command_prefix),
    ) ?? null
  );
}

export function assertRegisteredCommandId(id: string): void {
  if (!commandContractForId(id)) {
    throw new Error(`Command ${id} is missing from command registry.`);
  }
}

function command(
  input: Pick<
    CommandContract,
    "id" | "command_prefix" | "category" | "safe" | "next_action"
  > &
    Partial<
      Pick<
        CommandContract,
        | "workbench"
        | "mutates_state"
        | "writes_event"
        | "supports_idempotency"
        | "requires_decision"
        | "input_contract"
      >
    >,
): CommandContract {
  return {
    workbench: "required",
    mutates_state: false,
    writes_event: false,
    supports_idempotency: false,
    requires_decision: false,
    ...input,
  };
}

function mutation(
  input: Pick<CommandContract, "id" | "command_prefix" | "next_action"> &
    Partial<Pick<CommandContract, "requires_decision" | "input_contract">>,
): CommandContract {
  return command({
    category: "mutation",
    mutates_state: true,
    writes_event: true,
    supports_idempotency: true,
    safe: false,
    requires_decision: true,
    ...input,
  });
}

function commandMatchesPrefix(command: string, prefix: string): boolean {
  return command === prefix || command.startsWith(`${prefix} `);
}
