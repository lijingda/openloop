import { describe, expect, test } from "vitest";

import { COMMAND_CONTRACTS } from "../../../src/domain/command_registry.js";
import {
  commandToNextAction,
  ensureNextActionsForSuggestedCommands,
  withNextActions,
} from "../../../src/domain/next_action.js";

describe("next action contracts", () => {
  test.each(COMMAND_CONTRACTS)(
    "classifies $id from the command registry",
    (contract) => {
      const action = commandToNextAction(`${contract.command_prefix} --json`);

      expect(action.kind).toBe(contract.next_action.kind);
      expect(action.label).toBe(contract.next_action.label);
      expect(action.safe).toBe(contract.safe);
      expect(action.requires_decision).toBe(contract.requires_decision);
      expect(action.command).toBe(`${contract.command_prefix} --json`);
    },
  );

  test("extracts placeholder names as missing input", () => {
    expect(
      commandToNextAction(
        "openloop item transition <id-or-key> --to diagnosing --reason <reason>",
      ).missing_input,
    ).toEqual(["id-or-key", "reason"]);
  });

  test("shared helper keeps suggested commands and next actions in sync", () => {
    expect(withNextActions(["openloop agenda list --json"])).toEqual({
      suggested_commands: ["openloop agenda list --json"],
      next_actions: [
        {
          kind: "list",
          label: "List agenda entries",
          command: "openloop agenda list --json",
          safe: true,
          requires_decision: false,
          missing_input: [],
        },
      ],
    });
  });

  test("recursively fills missing next actions beside suggested commands", () => {
    const data = ensureNextActionsForSuggestedCommands({
      suggested_commands: ["openloop status --json"],
      nested: [
        {
          suggested_commands: ["openloop item show <id-or-key> --json"],
        },
      ],
    });

    expect(data.next_actions.map((action) => action.command)).toEqual([
      "openloop status --json",
    ]);
    expect(
      data.nested[0]?.next_actions.map((action) => action.command),
    ).toEqual(["openloop item show <id-or-key> --json"]);
  });
});
