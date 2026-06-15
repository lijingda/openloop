export type OpenLoopErrorCode =
  | "workbench_not_found"
  | "invalid_input"
  | "schema_invalid"
  | "unknown_selector"
  | "ambiguous_selector"
  | "invalid_transition"
  | "status_conflict"
  | "idempotency_conflict"
  | "dedupe_conflict"
  | "lock_timeout"
  | "pending_transaction"
  | "consistency_error"
  | "backend_error"
  | "unsupported_backend"
  | "permission_denied"
  | "internal_error";

export type ErrorDetails = Record<string, unknown>;
export type ErrorValidValues = Record<string, unknown>;

export class OpenLoopError extends Error {
  readonly code: OpenLoopErrorCode;
  readonly details: ErrorDetails;
  readonly candidates: unknown[];
  readonly suggestedCommands: string[];
  readonly validValues: ErrorValidValues;
  readonly exitCode: number;

  constructor(input: {
    code: OpenLoopErrorCode;
    message: string;
    details?: ErrorDetails;
    candidates?: unknown[];
    suggestedCommands?: string[];
    validValues?: ErrorValidValues;
    exitCode?: number;
  }) {
    super(input.message);
    this.name = "OpenLoopError";
    this.code = input.code;
    this.details = input.details ?? {};
    this.candidates = input.candidates ?? [];
    this.suggestedCommands = input.suggestedCommands ?? [];
    this.validValues = input.validValues ?? {};
    this.exitCode = input.exitCode ?? 1;
  }
}

export function toOpenLoopError(error: unknown): OpenLoopError {
  if (error instanceof OpenLoopError) {
    return error;
  }

  if (error instanceof Error) {
    return new OpenLoopError({
      code: "internal_error",
      message: error.message,
    });
  }

  return new OpenLoopError({
    code: "internal_error",
    message: "An unknown internal error occurred.",
  });
}
