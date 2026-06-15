import type { OpenLoopError } from "./errors.js";
import { ensureNextActionsForSuggestedCommands } from "./next_action.js";

export const JSON_SCHEMA_VERSION = 1;

export type Warning = Record<string, unknown>;

export type WorkbenchMeta = {
  project_id: string;
  backend: string;
  anchor: string;
  state_root: string;
};

export type ResponseMeta = {
  schema_version: number;
  command: string;
  workbench?: WorkbenchMeta;
  event_id?: string;
  idempotency_key?: string;
  idempotent_replay?: boolean;
};

export type JsonSuccess<T> = {
  ok: true;
  data: T;
  meta: ResponseMeta;
  warnings: Warning[];
};

export type JsonFailure = {
  ok: false;
  error: {
    code: OpenLoopError["code"];
    message: string;
    details: Record<string, unknown>;
    candidates: unknown[];
    suggested_commands: string[];
    valid_values: Record<string, unknown>;
  };
  meta: Partial<ResponseMeta> & {
    schema_version: number;
    command: string;
  };
  warnings: Warning[];
};

export function successEnvelope<T>(input: {
  command: string;
  data: T;
  workbench?: WorkbenchMeta;
  eventId?: string;
  idempotencyKey?: string;
  idempotentReplay?: boolean;
  warnings?: Warning[];
}): JsonSuccess<T> {
  return {
    ok: true,
    data: ensureNextActionsForSuggestedCommands(input.data),
    meta: {
      schema_version: JSON_SCHEMA_VERSION,
      command: input.command,
      ...(input.workbench ? { workbench: input.workbench } : {}),
      ...(input.eventId ? { event_id: input.eventId } : {}),
      ...(input.idempotencyKey
        ? { idempotency_key: input.idempotencyKey }
        : {}),
      ...(input.idempotentReplay === undefined
        ? {}
        : { idempotent_replay: input.idempotentReplay }),
    },
    warnings: input.warnings ?? [],
  };
}

export function failureEnvelope(input: {
  command: string;
  error: OpenLoopError;
  workbench?: WorkbenchMeta;
  warnings?: Warning[];
}): JsonFailure {
  return {
    ok: false,
    error: {
      code: input.error.code,
      message: input.error.message,
      details: input.error.details,
      candidates: input.error.candidates,
      suggested_commands: input.error.suggestedCommands,
      valid_values: input.error.validValues,
    },
    meta: {
      schema_version: JSON_SCHEMA_VERSION,
      command: input.command,
      ...(input.workbench ? { workbench: input.workbench } : {}),
    },
    warnings: input.warnings ?? [],
  };
}
