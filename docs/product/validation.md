# Validation Design

## Purpose

`openloop validate` checks whether the workbench is structurally safe and internally consistent. It should help agents detect corruption, schema drift, unsafe selectors, lifecycle errors, and incomplete writes.

## Checks

Validation should support named checks:

```bash
openloop validate --check structure
openloop validate --check backend
openloop validate --check schema
openloop validate --check references
openloop validate --check lifecycle
openloop validate --check consistency
openloop validate --check all
```

`all` runs every check. The default can be `all`.

## Check Categories

### Structure

Verifies the project anchor and active state layout:

- `.openloop/project.json`;
- `.openloop/config.json`;
- configured or discovered active state root;
- `<state-root>/events.jsonl`;
- object directories under `<state-root>`;
- transaction directory under `<state-root>`;
- report and context-pack directories under `<state-root>`.

### Backend

Verifies the configured state backend can be used by OpenLoop:

- backend configuration is present;
- built-in backend type is known;
- custom backend command can be executed;
- backend command output is valid JSON;
- backend protocol version is supported;
- configured backend can resolve or materialize an active state root;
- required locking, atomic write, or sync capability is available for the backend mode;
- backend revision metadata is present when needed for conflict detection.

Backend validation checks protocol usability. It does not certify backend security, implementation quality, or semantic correctness.

Missing backend configuration is an error. OpenLoop should not assume a default backend during validation, initialization, or mutation commands.

### Schema

Verifies object shape, required fields, field types, schema versions, known enums, and timestamp format.

### References

Verifies links between objects:

- item to signal references;
- item relation source and target references;
- item relation evidence references;
- evidence to item references;
- stage result to item references;
- stage result to evidence references;
- artifact paths;
- evidence to artifact references;
- latest event ids;
- latest stage result pointers.

### Lifecycle

Verifies status/stage consistency and transition history where available.

Examples:

- stage is known;
- status is known;
- closed item has a close event;
- projection does not claim a transition that is absent from the event log.

### Consistency

Verifies event/projection agreement, operation journal state, duplicate ids, duplicate keys, and idempotency-key conflicts.

## Output Shape

Human output should be concise. JSON output should follow `json-api.md` and remain stable and actionable.

Example:

```json
{
  "ok": true,
  "data": {
    "valid": false,
    "checks": [
      "structure",
      "backend",
      "schema",
      "references",
      "lifecycle",
      "consistency"
    ],
    "issues": [
      {
        "severity": "error",
        "code": "projection_event_mismatch",
        "path": "<state-root>/items/item_01JZ.json",
        "object_id": "item_01JZ",
        "message": "Item projection references last_event_id evt_2, but latest item event is evt_3.",
        "suggestion": "Inspect pending transactions and rerun validation after repair."
      }
    ]
  },
  "meta": {
    "schema_version": 1,
    "command": "validate"
  },
  "warnings": []
}
```

Validation findings are command data when the command successfully inspects the workbench. Fatal command failures, such as an unreadable root or invalid CLI input, should use the JSON API error envelope.

## Mutation Gate

Mutating commands should run the minimum necessary validation before writing. If the workbench has pending transactions or known consistency errors, mutation should fail rather than adding more state on top of a bad base.

Import commands should provide a non-mutating dry-run validation path. The dry run should validate export package format, schema compatibility, event/projection consistency, project identity expectations, artifact references where practical, destination backend readiness, and conflicts with existing active state before any import mutation occurs.
