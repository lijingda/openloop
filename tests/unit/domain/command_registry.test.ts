import { readFile } from "node:fs/promises";

import { describe, expect, test } from "vitest";

import {
  contractForKind,
  contractKinds,
  type ContractKind,
} from "../../../src/app/contract_service.js";
import {
  COMMAND_CONTRACTS,
  findCommandContract,
} from "../../../src/domain/command_registry.js";
import { artifactInputSchema } from "../../../src/domain/schemas/artifact.js";
import { evidenceInputSchema } from "../../../src/domain/schemas/evidence.js";
import { itemInputSchema } from "../../../src/domain/schemas/item.js";
import { signalInputSchema } from "../../../src/domain/schemas/signal.js";
import { stageResultInputSchema } from "../../../src/domain/schemas/stage_result.js";

describe("command registry", () => {
  test("registers every command executed by the CLI", async () => {
    const cliSource = await readFile(
      new URL("../../../src/cli.ts", import.meta.url),
      "utf8",
    );
    const executedIds = Array.from(
      cliSource.matchAll(/execute\(\s*["']([^"']+)["']/g),
      (match) => match[1],
    ).sort();
    const registeredIds = COMMAND_CONTRACTS.map(
      (contract) => contract.id,
    ).sort();

    expect(registeredIds).toEqual(executedIds);
  });

  test("keeps command ids and command prefixes unique", () => {
    const ids = COMMAND_CONTRACTS.map((contract) => contract.id);
    const prefixes = COMMAND_CONTRACTS.map(
      (contract) => contract.command_prefix,
    );

    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });

  test("enforces mutation and read-surface invariants", () => {
    for (const contract of COMMAND_CONTRACTS) {
      if (contract.category === "mutation") {
        expect(contract.mutates_state).toBe(true);
        expect(contract.writes_event).toBe(true);
        expect(contract.supports_idempotency).toBe(true);
        expect(contract.safe).toBe(false);
        expect(contract.workbench).toBe("required");
      }

      if (contract.writes_event) {
        expect(contract.supports_idempotency).toBe(true);
      }

      if (
        contract.category === "read" ||
        contract.category === "preflight" ||
        contract.category === "introspection"
      ) {
        expect(contract.safe).toBe(true);
        expect(contract.writes_event).toBe(false);
      }
    }
  });

  test("uses the longest matching command prefix", () => {
    expect(
      findCommandContract(
        "openloop stage result submit item-a --file stage-result.json --json",
      )?.id,
    ).toBe("stage.result.submit");
  });

  test("does not match partial command words", () => {
    expect(findCommandContract("openloop item listfoo --json")).toBeNull();
  });

  test("declares only supported input contract kinds", () => {
    const supportedKinds = new Set<string>(contractKinds);

    for (const contract of COMMAND_CONTRACTS) {
      if (contract.input_contract) {
        expect(supportedKinds.has(contract.input_contract)).toBe(true);
      }
    }
  });

  test.each(contractKinds)(
    "keeps the %s minimal input contract schema-backed",
    (kind) => {
      const stage = kind === "stage-result" ? "diagnosing" : null;
      const contract = contractForKind(kind, stage);
      const result = schemaForKind(kind).safeParse(
        contract.minimal_accepted_object,
      );

      expect(result.success).toBe(true);
    },
  );
});

function schemaForKind(kind: ContractKind) {
  switch (kind) {
    case "signal":
      return signalInputSchema;
    case "item":
      return itemInputSchema;
    case "stage-result":
      return stageResultInputSchema;
    case "evidence":
      return evidenceInputSchema;
    case "artifact":
      return artifactInputSchema;
  }
}
