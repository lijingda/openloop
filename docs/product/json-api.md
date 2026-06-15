# JSON API Contract

## Purpose

`--json` output is the primary agent interface. It should be treated as a versioned API, not merely a machine-readable rendering of human output.

This contract does not require a heavyweight IDL such as protobuf. JSON Schema or an equivalent checked schema is enough for the first implementation, as long as field names, envelopes, error codes, and versioning rules are explicit.

## Response Envelope

Every command that supports `--json` should return the same top-level shape.

Success:

```json
{
  "ok": true,
  "data": {},
  "meta": {
    "schema_version": 1,
    "command": "item.transition",
    "workbench": {
      "project_id": "proj_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
      "backend": "workspace",
      "anchor": "/repo/.openloop",
      "state_root": "/repo/.openloop/state"
    },
    "event_id": "evt_01JZ9R9B6P4A8M2N5Q7T0V3X9Y",
    "idempotency_key": "transition-001",
    "idempotent_replay": false
  },
  "warnings": []
}
```

Failure:

```json
{
  "ok": false,
  "error": {
    "code": "ambiguous_selector",
    "message": "Multiple items matched selector.",
    "details": {},
    "candidates": [],
    "suggested_commands": [
      "openloop item search \"reply drift\" --json",
      "openloop item show <exact-id-or-key> --json"
    ],
    "valid_values": {}
  },
  "meta": {
    "schema_version": 1,
    "command": "item.show",
    "workbench": {
      "project_id": "proj_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
      "backend": "workspace",
      "anchor": "/repo/.openloop",
      "state_root": "/repo/.openloop/state"
    }
  },
  "warnings": []
}
```

Human-readable output may vary, but JSON envelope fields must remain stable within a schema version.

Some static introspection commands, such as `contract.show`, do not need to resolve a workbench. Those success envelopes may omit `meta.workbench`. Commands that read or mutate workbench state should include it whenever resolution succeeds.

## Error Recovery Guidance

Structured errors are part of the agent API. They should reduce agent drift after a failed command by making the next safe read or corrective command obvious.

Every controlled error should include:

- `code`: stable machine-readable error code;
- `message`: concise human-readable failure summary;
- `details`: structural facts about what failed, such as missing option, rejected selector, current state, target state, path, or backend;
- `suggested_commands`: stable commands that let the agent inspect state or retry safely;
- `candidates`: candidate objects when a selector, search, or relationship failed due to ambiguity;
- `valid_values`: allowed enum values or accepted field names when input shape or vocabulary failed.

These fields are recovery hints, not semantic decisions. For example, an invalid lifecycle transition error can explain the current stage, target stage, allowed next transitions, and missing structural evidence, but it must not decide whether the work is truly ready to advance.

Schema errors should identify the invalid file or field path, include missing or rejected fields where practical, and point to the smallest stable contract that would be accepted. This should be generated from the same schema contract where possible so OpenLoop does not create a separate template-maintenance surface.

Selector errors should include exact candidate `id` and `key` values, lifecycle or disposition summaries, and a suggested read command. Mutating commands must still fail rather than applying fuzzy matches.

Backend, validation, import, and consistency errors should bias toward stopping normal work and suggesting inspection, validation, sync, dry-run, export, or restore commands before mutation continues.

## Metadata Rules

`meta.schema_version` is required for all JSON responses.

`meta.command` should be a stable command identifier such as:

```text
signal.add
signal.link
signal.ignore
signal.mark-duplicate
signal.supersede
item.create
item.transition
stage.prepare
stage.result.submit
evidence.add
evidence.list
evidence.show
artifact.add
artifact.list
artifact.show
agenda.list
agenda.show
export
import
report.open
status
validate
```

Mutation responses should include:

- `event_id` when a new mutation event was appended;
- `idempotency_key` when one was supplied;
- `idempotent_replay` as an explicit boolean.

Every JSON response for a command that successfully resolves a workbench must include `meta.workbench` with the resolved `project_id`, backend, anchor, and active state root. If a command fails before resolving a workbench, the error details should include the discovery inputs that were used, such as `--root`, `OPENLOOP_ROOT`, and the current directory when available.

Read responses should be recovery-oriented. When returning objects or agenda/report entries, include stable selectors plus enough context for a zero-background agent to decide the next safe read or mutation, such as name, summary, lifecycle state, disposition, linked object counts or keys, blockers, recent-event metadata, evidence references, and suggested follow-up commands where relevant.

## Next Actions

Read and recovery-oriented success responses should include `next_actions` alongside legacy `suggested_commands` where the next command choice matters for agent safety.

`suggested_commands` remains the compact compatibility surface:

```json
[
  "openloop item show loop-reply-drift --json",
  "openloop check input stage-result loop-reply-drift --file stage-result.json --json"
]
```

`next_actions` adds stable metadata without letting OpenLoop choose the semantic next step:

```json
[
  {
    "kind": "inspect",
    "label": "Inspect loop item",
    "command": "openloop item show loop-reply-drift --json",
    "safe": true,
    "requires_decision": false,
    "missing_input": []
  },
  {
    "kind": "check_input",
    "label": "Check input file",
    "command": "openloop check input stage-result loop-reply-drift --file stage-result.json --json",
    "safe": true,
    "requires_decision": false,
    "missing_input": []
  }
]
```

Stable fields:

- `kind`: broad command class such as `inspect`, `list`, `prepare_stage`, `check_input`, `show_contract`, `submit_stage_result`, `transition`, `block`, or `close`;
- `label`: short human-readable action name;
- `command`: executable command string, preserving placeholders where caller input is still required;
- `safe`: whether the action is safe to run as a read/preflight operation against OpenLoop state;
- `requires_decision`: whether the action represents an explicit semantic lifecycle or disposition decision;
- `missing_input`: placeholder names still present in the command, such as `id-or-key` or `reason`.

These fields are affordances for external agents. They must not encode hidden planning, model judgments, or automatic next-step selection.

Implementation harness expectations:

- Every public CLI command executed by the CLI must have a command registry entry that declares its command prefix, safety, decision requirement, workbench requirement, mutation/event behavior, next-action metadata, and input contract when applicable.
- Next-action classification should be driven by the command registry rather than scattered command-prefix conditionals.
- Services that return `suggested_commands` should use the shared next-action helper instead of hand-building parallel fields.
- The success-envelope path should fill missing `next_actions` beside any `suggested_commands` it sees, including nested recovery objects.
- Tests should compare CLI command ids against the command registry, verify registry invariants, verify schema-backed minimal input contracts, and keep a recursive JSON contract check so new recovery surfaces cannot silently omit `next_actions`.

## Backend Metadata

Workbench commands should keep `meta.workbench` compact and stable:

```json
{
  "project_id": "proj_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
  "backend": "user",
  "anchor": "/repo/.openloop",
  "state_root": "/home/alice/.openloop/workbenches/proj_01JZ9K3Q4T8M9A4QY7M5R1P0ZK/state"
}
```

Command-specific `data.backend` objects may include richer backend details:

```json
{
  "type": "user",
  "anchor": "/repo/.openloop",
  "state_root": "/home/alice/.openloop/workbenches/proj_01JZ9K3Q4T8M9A4QY7M5R1P0ZK/state",
  "state_home": "/home/alice/.openloop",
  "state_home_source": "default",
  "locality": "user",
  "shared": false,
  "validated": true,
  "sync": {
    "capable": false,
    "status": "not_applicable"
  }
}
```

Stable backend metadata fields:

- `type`: configured backend type, initially `workspace` or `user`;
- `anchor`: resolved `.openloop/` project anchor;
- `state_root`: resolved active state root used for reads and mutations;
- `state_home`: optional backend home or materialization base when useful, such
  as the `user` backend's OpenLoop home;
- `state_home_source`: optional source for `state_home`, such as `default` or
  `OPENLOOP_HOME`;
- `locality`: one of `workspace`, `user`, `shared`, or `custom`;
- `shared`: whether active state is intended to be shared across users or
  machines;
- `validated`: whether the backend check passed in this command response;
- `sync.capable`: whether this backend participates in explicit sync commands;
- `sync.status`: `not_applicable`, `clean`, `pull_required`, `push_required`,
  `conflict`, or `unknown`.

Stage 9 should set `sync.capable: false` and `sync.status: "not_applicable"`
for both `workspace` and `user`.

## Recovery Data Shapes

These are minimum JSON data shapes for zero-background recovery. Implementations may add fields, but they should not omit the stable selectors, summaries, state fields, and suggested commands that let agents continue safely.

`status --json` should summarize the resolved workbench and safe starting points:

```json
{
  "initialized": true,
  "project": {
    "id": "proj_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "name": "openloop"
  },
  "backend": {
    "type": "user",
    "anchor": "/repo/.openloop",
    "state_root": "/home/alice/.openloop/workbenches/proj_01JZ9K3Q4T8M9A4QY7M5R1P0ZK/state",
    "state_home": "/home/alice/.openloop",
    "state_home_source": "default",
    "locality": "user",
    "shared": false,
    "validated": true,
    "sync": {
      "capable": false,
      "status": "not_applicable"
    }
  },
  "counts": {
    "open_items": 4,
    "unprocessed_signals": 2,
    "blocked_items": 1,
    "agenda_entries": 5
  },
  "latest_event": {
    "id": "evt_01JZ9R9B6P4A8M2N5Q7T0V3X9Y",
    "created_at": "2026-06-11T14:30:00+08:00"
  },
  "validation": {
    "ok": true,
    "blocking_issue_count": 0
  },
  "suggested_commands": [
    "openloop agenda list --json",
    "openloop item list --open --json",
    "openloop signal list --disposition unprocessed --json"
  ],
  "next_actions": [
    {
      "kind": "list",
      "label": "List agenda entries",
      "command": "openloop agenda list --json",
      "safe": true,
      "requires_decision": false,
      "missing_input": []
    }
  ]
}
```

`validate --check backend --json` should return backend-specific validation
details without requiring agents to inspect files directly:

```json
{
  "check": "backend",
  "backend": {
    "type": "user",
    "anchor": "/repo/.openloop",
    "state_root": "/home/alice/.openloop/workbenches/proj_01JZ9K3Q4T8M9A4QY7M5R1P0ZK/state",
    "state_home": "/home/alice/.openloop",
    "state_home_source": "default",
    "locality": "user",
    "shared": false,
    "validated": true,
    "sync": {
      "capable": false,
      "status": "not_applicable"
    }
  },
  "valid": true,
  "blocking_issue_count": 0,
  "issues": [],
  "suggested_commands": [
    "openloop status --json",
    "openloop validate --check all --json"
  ]
}
```

Backend validation issues should use deterministic issue codes in
`data.issues[]` while the top-level error code remains one of the shared error
codes when the command itself cannot complete.

Initial backend issue codes:

```text
backend_config_missing
backend_type_unsupported
backend_state_root_missing
backend_state_root_unwritable
backend_structure_missing
backend_event_log_invalid
backend_lock_unavailable
backend_sync_required
backend_revision_conflict
```

`item list --json` should return recovery-ready item summaries:

```json
{
  "items": [
    {
      "key": "loop-20260611-reply-drift",
      "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
      "name": "Feishu reply target drift after thread steer",
      "summary": "Reply target may drift after thread-level steer interruption.",
      "tags": ["feishu", "thread", "reply-target", "steer"],
      "stage": "diagnosing",
      "status": "open",
      "linked_signal_count": 2,
      "blocker_count": 0,
      "latest_stage_result": {
        "stage": "diagnosing",
        "outcome": "completed",
        "created_at": "2026-06-11T14:30:00+08:00"
      },
      "updated_at": "2026-06-11T14:30:00+08:00",
      "suggested_commands": [
        "openloop item show loop-20260611-reply-drift --json",
        "openloop stage prepare loop-20260611-reply-drift --stage diagnosing --out context-pack.md"
      ]
    }
  ]
}
```

`item search --json` should return matching item summaries plus read-only recovery commands. Search is a candidate discovery surface; mutations still require exact `id` or `key` selectors.

```json
{
  "query": "reply target",
  "items": [
    {
      "key": "loop-20260611-reply-drift",
      "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
      "name": "Feishu reply target drift after thread steer",
      "summary": "Reply target may drift after thread-level steer interruption.",
      "tags": ["feishu", "thread", "reply-target", "steer"],
      "stage": "diagnosing",
      "status": "open",
      "linked_signal_count": 2,
      "blocker_count": 0,
      "latest_stage_result": null,
      "updated_at": "2026-06-11T14:30:00+08:00",
      "suggested_commands": [
        "openloop item show loop-20260611-reply-drift --json",
        "openloop stage prepare loop-20260611-reply-drift --stage diagnosing --out context-pack.md"
      ]
    }
  ],
  "suggested_commands": [
    "openloop agenda list --json",
    "openloop item show <id-or-key> --json"
  ]
}
```

`item show --json` should include the item plus enough linked state to continue without a prior chat:

```json
{
  "item": {
    "key": "loop-20260611-reply-drift",
    "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "name": "Feishu reply target drift after thread steer",
    "summary": "Reply target may drift after thread-level steer interruption.",
    "tags": ["feishu", "thread", "reply-target", "steer"],
    "stage": "diagnosing",
    "status": "open",
    "created_at": "2026-06-11T12:00:00+08:00",
    "updated_at": "2026-06-11T14:30:00+08:00"
  },
  "linked_signals": [
    {
      "key": "signal-20260611-reply-drift-001",
      "id": "sig_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
      "summary": "Daily quality report found reply target drift.",
      "disposition": "linked"
    }
  ],
  "blockers": [],
  "evidence": [
    {
      "key": "evidence-20260611-verify-regression",
      "id": "ev_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
      "item_id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
      "item_key": "loop-20260611-reply-drift",
      "kind": "command",
      "summary": "Regression check passed after updating reply target handling.",
      "status": "passed",
      "ref": {
        "type": "inline"
      },
      "created_at": "2026-06-11T14:30:00+08:00",
      "updated_at": "2026-06-11T14:30:00+08:00",
      "suggested_commands": [
        "openloop evidence show evidence-20260611-verify-regression --json",
        "openloop item show loop-20260611-reply-drift --json"
      ]
    }
  ],
  "artifacts": [
    {
      "key": "artifact-20260611-regression-log",
      "id": "art_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
      "item_id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
      "item_key": "loop-20260611-reply-drift",
      "kind": "log",
      "summary": "Regression command output.",
      "ref": {
        "type": "path",
        "path": "artifacts/regression.log"
      },
      "media_type": "text/plain",
      "size_bytes": 12400,
      "checksum": {
        "algorithm": "sha256",
        "value": "..."
      },
      "created_at": "2026-06-11T14:30:00+08:00",
      "updated_at": "2026-06-11T14:30:00+08:00",
      "suggested_commands": [
        "openloop artifact show artifact-20260611-regression-log --json",
        "openloop item show loop-20260611-reply-drift --json"
      ]
    }
  ],
  "latest_stage_result": null,
  "recent_events": [
    {
      "id": "evt_01JZ9R9B6P4A8M2N5Q7T0V3X9Y",
      "kind": "item.transition",
      "created_at": "2026-06-11T14:30:00+08:00",
      "summary": "Transitioned to diagnosing."
    }
  ],
  "suggested_commands": [
    "openloop stage prepare loop-20260611-reply-drift --stage diagnosing --out context-pack.md",
    "openloop stage result show loop-20260611-reply-drift --latest --json"
  ]
}
```

`evidence add --json` should return the created evidence detail, its owning
item summary, and the next safe read commands:

```json
{
  "evidence": {
    "key": "evidence-20260611-verify-regression",
    "id": "ev_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
    "item_id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "item_key": "loop-20260611-reply-drift",
    "kind": "command",
    "summary": "Regression check passed after updating reply target handling.",
    "status": "passed",
    "ref": {
      "type": "inline"
    },
    "producer": {
      "kind": "agent",
      "name": "external-agent"
    },
    "checksum": null,
    "metadata": {
      "command": "make check",
      "exit_code": 0,
      "cwd": "/repo"
    },
    "extensions": {},
    "created_at": "2026-06-11T14:30:00+08:00",
    "updated_at": "2026-06-11T14:30:00+08:00",
    "suggested_commands": [
      "openloop evidence show evidence-20260611-verify-regression --json",
      "openloop item show loop-20260611-reply-drift --json"
    ]
  },
  "item": {
    "key": "loop-20260611-reply-drift",
    "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "name": "Feishu reply target drift after thread steer",
    "summary": "Reply target may drift after thread-level steer interruption.",
    "stage": "diagnosing",
    "status": "open"
  },
  "suggested_commands": [
    "openloop evidence show evidence-20260611-verify-regression --json",
    "openloop item show loop-20260611-reply-drift --json"
  ]
}
```

`evidence list --json` should return evidence summaries for one item:

```json
{
  "item": {
    "key": "loop-20260611-reply-drift",
    "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "name": "Feishu reply target drift after thread steer",
    "summary": "Reply target may drift after thread-level steer interruption.",
    "stage": "diagnosing",
    "status": "open"
  },
  "evidence": [
    {
      "key": "evidence-20260611-verify-regression",
      "id": "ev_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
      "item_id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
      "item_key": "loop-20260611-reply-drift",
      "kind": "command",
      "summary": "Regression check passed after updating reply target handling.",
      "status": "passed",
      "ref": {
        "type": "inline"
      },
      "created_at": "2026-06-11T14:30:00+08:00",
      "updated_at": "2026-06-11T14:30:00+08:00",
      "suggested_commands": [
        "openloop evidence show evidence-20260611-verify-regression --json",
        "openloop item show loop-20260611-reply-drift --json"
      ]
    }
  ],
  "suggested_commands": [
    "openloop item show loop-20260611-reply-drift --json",
    "openloop evidence add loop-20260611-reply-drift --file evidence.json"
  ]
}
```

`evidence show --json` should return the evidence detail plus its owning item:

```json
{
  "evidence": {
    "key": "evidence-20260611-verify-regression",
    "id": "ev_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
    "item_id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "item_key": "loop-20260611-reply-drift",
    "kind": "command",
    "summary": "Regression check passed after updating reply target handling.",
    "status": "passed",
    "ref": {
      "type": "inline"
    },
    "producer": {
      "kind": "agent",
      "name": "external-agent"
    },
    "checksum": null,
    "metadata": {
      "command": "make check",
      "exit_code": 0,
      "cwd": "/repo"
    },
    "extensions": {},
    "created_at": "2026-06-11T14:30:00+08:00",
    "updated_at": "2026-06-11T14:30:00+08:00",
    "suggested_commands": [
      "openloop evidence show evidence-20260611-verify-regression --json",
      "openloop item show loop-20260611-reply-drift --json"
    ]
  },
  "item": {
    "key": "loop-20260611-reply-drift",
    "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "name": "Feishu reply target drift after thread steer",
    "summary": "Reply target may drift after thread-level steer interruption.",
    "stage": "diagnosing",
    "status": "open"
  },
  "suggested_commands": [
    "openloop item show loop-20260611-reply-drift --json",
    "openloop stage prepare loop-20260611-reply-drift --stage diagnosing --out context-pack.md"
  ]
}
```

`artifact add --json` should return the created artifact detail, its owning item
summary, and the next safe read commands:

```json
{
  "artifact": {
    "key": "artifact-20260611-regression-log",
    "id": "art_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
    "item_id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "item_key": "loop-20260611-reply-drift",
    "kind": "log",
    "summary": "Regression command output.",
    "ref": {
      "type": "path",
      "path": "artifacts/regression.log"
    },
    "media_type": "text/plain",
    "size_bytes": 12400,
    "checksum": {
      "algorithm": "sha256",
      "value": "..."
    },
    "metadata": {
      "command": "make check"
    },
    "extensions": {},
    "created_at": "2026-06-11T14:30:00+08:00",
    "updated_at": "2026-06-11T14:30:00+08:00",
    "suggested_commands": [
      "openloop artifact show artifact-20260611-regression-log --json",
      "openloop item show loop-20260611-reply-drift --json"
    ]
  },
  "item": {
    "key": "loop-20260611-reply-drift",
    "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "name": "Feishu reply target drift after thread steer",
    "summary": "Reply target may drift after thread-level steer interruption.",
    "stage": "diagnosing",
    "status": "open"
  },
  "suggested_commands": [
    "openloop artifact show artifact-20260611-regression-log --json",
    "openloop item show loop-20260611-reply-drift --json"
  ]
}
```

`artifact list --json` should return artifact summaries for one item:

```json
{
  "item": {
    "key": "loop-20260611-reply-drift",
    "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "name": "Feishu reply target drift after thread steer",
    "summary": "Reply target may drift after thread-level steer interruption.",
    "stage": "diagnosing",
    "status": "open"
  },
  "artifacts": [
    {
      "key": "artifact-20260611-regression-log",
      "id": "art_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
      "item_id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
      "item_key": "loop-20260611-reply-drift",
      "kind": "log",
      "summary": "Regression command output.",
      "ref": {
        "type": "path",
        "path": "artifacts/regression.log"
      },
      "media_type": "text/plain",
      "size_bytes": 12400,
      "checksum": {
        "algorithm": "sha256",
        "value": "..."
      },
      "created_at": "2026-06-11T14:30:00+08:00",
      "updated_at": "2026-06-11T14:30:00+08:00",
      "suggested_commands": [
        "openloop artifact show artifact-20260611-regression-log --json",
        "openloop item show loop-20260611-reply-drift --json"
      ]
    }
  ],
  "suggested_commands": [
    "openloop item show loop-20260611-reply-drift --json",
    "openloop artifact add loop-20260611-reply-drift --file artifact.json"
  ]
}
```

`artifact show --json` should return the artifact detail plus its owning item:

```json
{
  "artifact": {
    "key": "artifact-20260611-regression-log",
    "id": "art_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
    "item_id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "item_key": "loop-20260611-reply-drift",
    "kind": "log",
    "summary": "Regression command output.",
    "ref": {
      "type": "path",
      "path": "artifacts/regression.log"
    },
    "media_type": "text/plain",
    "size_bytes": 12400,
    "checksum": {
      "algorithm": "sha256",
      "value": "..."
    },
    "metadata": {
      "command": "make check"
    },
    "extensions": {},
    "created_at": "2026-06-11T14:30:00+08:00",
    "updated_at": "2026-06-11T14:30:00+08:00",
    "suggested_commands": [
      "openloop artifact show artifact-20260611-regression-log --json",
      "openloop item show loop-20260611-reply-drift --json"
    ]
  },
  "item": {
    "key": "loop-20260611-reply-drift",
    "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "name": "Feishu reply target drift after thread steer",
    "summary": "Reply target may drift after thread-level steer interruption.",
    "stage": "diagnosing",
    "status": "open"
  },
  "suggested_commands": [
    "openloop item show loop-20260611-reply-drift --json",
    "openloop stage prepare loop-20260611-reply-drift --stage diagnosing --out context-pack.md"
  ]
}
```

`signal list --json` should return signal summaries that preserve lineage and disposition:

```json
{
  "signals": [
    {
      "key": "signal-20260611-reply-drift-001",
      "id": "sig_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
      "summary": "Daily quality report found reply target drift.",
      "source": {
        "kind": "report",
        "ref": "reports/daily-2026-06-11.json"
      },
      "dedupe_key": "daily-report:reply-target-drift:2026-06-11",
      "disposition": "unprocessed",
      "linked_item_keys": [],
      "created_at": "2026-06-11T14:30:00+08:00",
      "updated_at": "2026-06-11T14:30:00+08:00",
      "suggested_commands": [
        "openloop signal show signal-20260611-reply-drift-001 --json",
        "openloop item create --from-signal signal-20260611-reply-drift-001 --file item.json"
      ]
    }
  ]
}
```

`signal search --json` should return matching signal summaries over stable stored text such as key, summary, source, and dedupe key:

```json
{
  "query": "reply target",
  "signals": [
    {
      "key": "signal-20260611-reply-drift-001",
      "id": "sig_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
      "summary": "Daily quality report found reply target drift.",
      "source": {
        "kind": "report",
        "ref": "reports/daily-2026-06-11.json"
      },
      "dedupe_key": "daily-report:reply-target-drift:2026-06-11",
      "disposition": "linked",
      "linked_item_keys": ["loop-20260611-reply-drift"],
      "created_at": "2026-06-11T14:30:00+08:00",
      "updated_at": "2026-06-11T14:30:00+08:00",
      "suggested_commands": [
        "openloop signal show signal-20260611-reply-drift-001 --json",
        "openloop item create --from-signal signal-20260611-reply-drift-001 --file item.json"
      ]
    }
  ],
  "suggested_commands": [
    "openloop agenda list --json",
    "openloop signal show <id-or-key> --json"
  ]
}
```

`signal show --json` should include disposition history and linked objects:

```json
{
  "signal": {
    "key": "signal-20260611-reply-drift-001",
    "id": "sig_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
    "summary": "Daily quality report found reply target drift.",
    "source": {
      "kind": "report",
      "ref": "reports/daily-2026-06-11.json"
    },
    "dedupe_key": "daily-report:reply-target-drift:2026-06-11",
    "disposition": "linked",
    "linked_item_keys": ["loop-20260611-reply-drift"],
    "created_at": "2026-06-11T14:30:00+08:00",
    "updated_at": "2026-06-11T14:30:00+08:00"
  },
  "linked_items": [
    {
      "key": "loop-20260611-reply-drift",
      "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
      "name": "Feishu reply target drift after thread steer",
      "summary": "Reply target may drift after thread-level steer interruption.",
      "stage": "diagnosing",
      "status": "open"
    }
  ],
  "disposition_events": [
    {
      "id": "evt_01JZ9R9B6P4A8M2N5Q7T0V3X9Y",
      "kind": "signal.link",
      "created_at": "2026-06-11T14:30:00+08:00",
      "summary": "Linked signal signal-20260611-reply-drift-001 to item loop-20260611-reply-drift."
    }
  ],
  "disposition_history": [
    {
      "disposition": "linked",
      "reason": "triaged into existing drift loop",
      "event_id": "evt_01JZ9R9B6P4A8M2N5Q7T0V3X9Y",
      "created_at": "2026-06-11T14:30:00+08:00",
      "reference": {
        "type": "item",
        "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
        "key": "loop-20260611-reply-drift",
        "summary": "Reply target may drift after thread-level steer interruption."
      }
    }
  ],
  "suggested_commands": [
    "openloop signal link signal-20260611-reply-drift-001 --item <id-or-key> --reason <reason>",
    "openloop signal ignore signal-20260611-reply-drift-001 --reason <reason>"
  ]
}
```

Signal disposition mutation commands should return a common recovery-oriented
shape. This applies to `signal link`, `signal ignore`,
`signal mark-duplicate`, and `signal supersede`.

`signal link --json` should return the updated signal, previous disposition,
linked item summary, and the disposition record that was appended to the signal
projection:

```json
{
  "signal": {
    "key": "signal-20260611-reply-drift-001",
    "id": "sig_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
    "summary": "Daily quality report found reply target drift.",
    "source": {
      "kind": "report",
      "ref": "reports/daily-2026-06-11.json"
    },
    "dedupe_key": "daily-report:reply-target-drift:2026-06-11",
    "disposition": "linked",
    "linked_item_keys": ["loop-20260611-reply-drift"],
    "created_at": "2026-06-11T14:30:00+08:00",
    "updated_at": "2026-06-11T14:35:00+08:00",
    "suggested_commands": [
      "openloop signal show signal-20260611-reply-drift-001 --json",
      "openloop item create --from-signal signal-20260611-reply-drift-001 --file item.json"
    ]
  },
  "previous": {
    "disposition": "unprocessed"
  },
  "linked_items": [
    {
      "key": "loop-20260611-reply-drift",
      "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
      "name": "Feishu reply target drift after thread steer",
      "summary": "Reply target may drift after thread-level steer interruption.",
      "stage": "diagnosing",
      "status": "open"
    }
  ],
  "disposition_event": {
    "disposition": "linked",
    "reason": "triaged into existing drift loop",
    "event_id": "evt_01JZ9R9B6P4A8M2N5Q7T0V3X9Y",
    "created_at": "2026-06-11T14:35:00+08:00",
    "reference": {
      "type": "item",
      "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
      "key": "loop-20260611-reply-drift",
      "summary": "Reply target may drift after thread-level steer interruption."
    }
  },
  "reason": "triaged into existing drift loop",
  "suggested_commands": [
    "openloop signal show signal-20260611-reply-drift-001 --json",
    "openloop item show loop-20260611-reply-drift --json",
    "openloop agenda list --json"
  ]
}
```

`signal ignore --json` uses the same shape, with no linked items and no
reference in the disposition event:

```json
{
  "signal": {
    "key": "signal-20260611-out-of-scope",
    "id": "sig_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
    "summary": "Report row is outside the current project boundary.",
    "disposition": "ignored",
    "linked_item_keys": [],
    "created_at": "2026-06-11T14:30:00+08:00",
    "updated_at": "2026-06-11T14:35:00+08:00",
    "suggested_commands": [
      "openloop signal show signal-20260611-out-of-scope --json",
      "openloop item create --from-signal signal-20260611-out-of-scope --file item.json"
    ]
  },
  "previous": {
    "disposition": "unprocessed"
  },
  "linked_items": [],
  "disposition_event": {
    "disposition": "ignored",
    "reason": "outside project scope",
    "event_id": "evt_01JZ9R9B6P4A8M2N5Q7T0V3X9Y",
    "created_at": "2026-06-11T14:35:00+08:00"
  },
  "reason": "outside project scope",
  "suggested_commands": [
    "openloop signal show signal-20260611-out-of-scope --json",
    "openloop agenda list --json"
  ]
}
```

`signal mark-duplicate --json` records the duplicate source as a signal
reference:

```json
{
  "signal": {
    "key": "signal-20260611-reply-drift-duplicate",
    "id": "sig_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
    "summary": "Second report row for the same reply target drift.",
    "disposition": "duplicate",
    "linked_item_keys": [],
    "created_at": "2026-06-11T14:30:00+08:00",
    "updated_at": "2026-06-11T14:35:00+08:00",
    "suggested_commands": [
      "openloop signal show signal-20260611-reply-drift-duplicate --json",
      "openloop item create --from-signal signal-20260611-reply-drift-duplicate --file item.json"
    ]
  },
  "previous": {
    "disposition": "unprocessed"
  },
  "linked_items": [],
  "disposition_event": {
    "disposition": "duplicate",
    "reason": "same upstream report row",
    "event_id": "evt_01JZ9R9B6P4A8M2N5Q7T0V3X9Y",
    "created_at": "2026-06-11T14:35:00+08:00",
    "reference": {
      "type": "signal",
      "id": "sig_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
      "key": "signal-20260611-reply-drift-001",
      "summary": "Daily quality report found reply target drift."
    }
  },
  "reason": "same upstream report row",
  "suggested_commands": [
    "openloop signal show signal-20260611-reply-drift-duplicate --json",
    "openloop agenda list --json"
  ]
}
```

`signal supersede --json` records the superseding signal or item reference:

```json
{
  "signal": {
    "key": "signal-20260611-reply-drift-narrow",
    "id": "sig_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
    "summary": "Narrow report row is covered by a broader loop item.",
    "disposition": "superseded",
    "linked_item_keys": [],
    "created_at": "2026-06-11T14:30:00+08:00",
    "updated_at": "2026-06-11T14:35:00+08:00",
    "suggested_commands": [
      "openloop signal show signal-20260611-reply-drift-narrow --json",
      "openloop item create --from-signal signal-20260611-reply-drift-narrow --file item.json"
    ]
  },
  "previous": {
    "disposition": "unprocessed"
  },
  "linked_items": [],
  "disposition_event": {
    "disposition": "superseded",
    "reason": "covered by broader loop item",
    "event_id": "evt_01JZ9R9B6P4A8M2N5Q7T0V3X9Y",
    "created_at": "2026-06-11T14:35:00+08:00",
    "reference": {
      "type": "item",
      "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
      "key": "loop-20260611-reply-drift",
      "summary": "Reply target may drift after thread-level steer interruption."
    }
  },
  "reason": "covered by broader loop item",
  "suggested_commands": [
    "openloop signal show signal-20260611-reply-drift-narrow --json",
    "openloop agenda list --json"
  ]
}
```

`agenda list --json` should return deterministic next-work entries. By default it returns actionable entries only; background `open_item` entries are included only when requested by `--include-background` or `--kind open_item`.

Initial kind vocabulary:

```text
validation_blocker
unprocessed_signal
monitoring_recurrence
blocked_item
stage_ready
stale_item
stage_work
open_item
```

```json
{
  "entries": [
    {
      "id": "agenda_01JZ9Q8Y7N2M4K6P0R3S5T7V9X",
      "kind": "stage_ready",
      "reason_code": "stage_result_recommends_transition",
      "object_type": "item",
      "object_key": "loop-20260611-reply-drift",
      "object_id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
      "summary": "Latest verifying result recommends institutionalizing.",
      "stage": "verifying",
      "status": "open",
      "actionable": true,
      "updated_at": "2026-06-11T14:30:00+08:00",
      "suggested_commands": [
        "openloop agenda show agenda_01JZ9Q8Y7N2M4K6P0R3S5T7V9X --json",
        "openloop stage result show loop-20260611-reply-drift --latest --json",
        "openloop item transition loop-20260611-reply-drift --to institutionalizing --reason <reason>"
      ]
    }
  ],
  "included_background": false,
  "ordering": ["kind_rank", "updated_at_desc", "id_asc"]
}
```

`agenda show --json` should expand the selected entry with enough referenced state for the next safe command:

```json
{
  "entry": {
    "id": "agenda_01JZ9Q8Y7N2M4K6P0R3S5T7V9X",
    "kind": "stage_ready",
    "reason_code": "stage_result_recommends_transition",
    "object_type": "item",
    "object_key": "loop-20260611-reply-drift",
    "object_id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "summary": "Latest verifying result recommends institutionalizing.",
    "actionable": true
  },
  "object_summary": {
    "type": "item",
    "key": "loop-20260611-reply-drift",
    "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "name": "Reply target drift",
    "stage": "verifying",
    "status": "open",
    "summary": "Reply target may drift after thread-level steer interruption.",
    "linked_signal_count": 1,
    "blocker_count": 0,
    "evidence_count": 2,
    "artifact_count": 1,
    "latest_stage_result_id": "sr_01JZ9Q8Y7N2M4K6P0R3S5T7V9X",
    "updated_at": "2026-06-11T14:30:00+08:00"
  },
  "blocking_reasons": [],
  "referenced_state": {
    "item": {
      "key": "loop-20260611-reply-drift",
      "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
      "name": "Reply target drift",
      "summary": "Reply target may drift after thread-level steer interruption.",
      "stage": "verifying",
      "status": "open",
      "linked_signal_count": 1,
      "blocker_count": 0,
      "evidence_count": 2,
      "artifact_count": 1,
      "latest_stage_result_id": "sr_01JZ9Q8Y7N2M4K6P0R3S5T7V9X"
    },
    "linked_signals": [
      {
        "key": "signal-20260611-reply-drift",
        "id": "sig_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
        "summary": "Daily report found reply target drift.",
        "disposition": "linked"
      }
    ],
    "blockers": [],
    "latest_stage_result": {
      "id": "sr_01JZ9Q8Y7N2M4K6P0R3S5T7V9X",
      "item_id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
      "item_key": "loop-20260611-reply-drift",
      "stage": "verifying",
      "outcome": "completed",
      "summary": "Verification supports institutionalizing the loop guard.",
      "recommendation_count": 1,
      "recommendations": [
        {
          "kind": "transition",
          "to": "institutionalizing"
        }
      ],
      "created_at": "2026-06-11T14:30:00+08:00"
    },
    "transition_recommendation": {
      "kind": "transition",
      "to": "institutionalizing"
    },
    "evidence": [
      {
        "key": "evidence-20260611-verification-log",
        "id": "ev_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
        "summary": "Verification command passed.",
        "status": "passed"
      }
    ],
    "artifacts": [
      {
        "key": "artifact-20260611-verification-report",
        "id": "art_01JZ9R6P4A8M2N5Q7T0V3X9Y2A",
        "summary": "Verification report.",
        "media_type": "application/json"
      }
    ],
    "evidence_count": 2,
    "artifact_count": 1
  },
  "suggested_commands": [
    "openloop agenda show agenda_01JZ9Q8Y7N2M4K6P0R3S5T7V9X --json",
    "openloop stage result show loop-20260611-reply-drift --latest --json",
    "openloop item show loop-20260611-reply-drift --json",
    "openloop item transition loop-20260611-reply-drift --to institutionalizing --reason <reason>"
  ]
}
```

If `<agenda-entry-id>` is unknown or stale, `agenda show --json` should fail with
`unknown_selector` and include current agenda entry candidates when they are
available.

`export --out <path> --json` should write a backend-agnostic JSONL package and
return a recovery-oriented summary:

```json
{
  "export": {
    "path": "/repo/.openloop/exports/openloop-export.jsonl",
    "format": "openloop.portable_state",
    "format_version": 1,
    "generated_at": "2026-06-14T10:30:00.000Z",
    "record_count": 42,
    "bytes": 18432
  },
  "source": {
    "project_id": "proj_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "project_name": "openloop",
    "backend": "workspace",
    "anchor": "/repo/.openloop",
    "state_root": "/repo/.openloop/state"
  },
  "counts": {
    "events": 8,
    "signals": 2,
    "items": 2,
    "evidence": 1,
    "artifacts": 1,
    "stage_results": 1,
    "context_packs": 1,
    "reports": 0,
    "idempotency_records": 4
  },
  "validation": {
    "valid": true,
    "blocking_issue_count": 0,
    "issues": []
  },
  "suggested_commands": [
    "openloop import --file /repo/.openloop/exports/openloop-export.jsonl --dry-run --json",
    "openloop validate --check all --json"
  ]
}
```

The portable export file is newline-delimited JSON. The first record is always a
manifest:

```json
{
  "record_type": "manifest",
  "format": "openloop.portable_state",
  "format_version": 1,
  "generated_at": "2026-06-14T10:30:00.000Z",
  "source": {
    "project_id": "proj_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "project_name": "openloop",
    "backend": "workspace"
  },
  "schema_versions": {
    "project": 1,
    "config": 1,
    "event": 1,
    "signal": 1,
    "item": 1,
    "evidence": 1,
    "artifact": 1,
    "stage_result": 1,
    "idempotency": 1
  },
  "counts": {
    "events": 8,
    "signals": 2,
    "items": 2,
    "evidence": 1,
    "artifacts": 1,
    "stage_results": 1,
    "context_packs": 1,
    "reports": 0,
    "idempotency_records": 4
  }
}
```

Subsequent export records should use stable `record_type` values:

```json
{ "record_type": "project", "value": { "schema_version": 1 } }
{ "record_type": "config", "value": { "schema_version": 1 } }
{ "record_type": "event", "sequence": 0, "value": { "id": "evt_..." } }
{
  "record_type": "projection",
  "collection": "items",
  "path": "items/item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK.json",
  "value": { "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK" }
}
{
  "record_type": "generated_state",
  "collection": "context-packs",
  "path": "context-packs/context-pack.md",
  "encoding": "utf8",
  "content": "# OpenLoop Context Pack\n"
}
{
  "record_type": "idempotency",
  "path": "idempotency/5f70bf18a0860070.json",
  "value": { "schema_version": 1 }
}
```

`import --file <path> --dry-run --json` should validate the package and report
the exact import plan without writing active state. Stage 8 import is
intentionally conservative: it is importable only when the destination is an
empty, explicitly configured workbench with matching project identity.

```json
{
  "dry_run": true,
  "importable": true,
  "package": {
    "format": "openloop.portable_state",
    "format_version": 1,
    "source_project_id": "proj_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "source_backend": "workspace",
    "record_count": 42,
    "counts": {
      "events": 8,
      "signals": 2,
      "items": 2,
      "evidence": 1,
      "artifacts": 1,
      "stage_results": 1,
      "context_packs": 1,
      "reports": 0,
      "idempotency_records": 4
    }
  },
  "destination": {
    "project_id": "proj_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "backend": "workspace",
    "empty": true,
    "conflicts": []
  },
  "validation": {
    "package_valid": true,
    "issues": []
  },
  "plan": {
    "will_write": false,
    "records_to_write": 40,
    "state_root": "/repo/.openloop/state"
  },
  "suggested_commands": [
    "openloop import --file /tmp/openloop-export.jsonl --json",
    "openloop validate --check all --json"
  ]
}
```

`import --file <path> --json` should write the package into the currently
configured backend only, then validate the imported state. Without an explicit
replace flag, it must not auto-initialize a backend, silently change backend
configuration, restore over existing active state, or merge active histories.

```json
{
  "dry_run": false,
  "imported": true,
  "package": {
    "format": "openloop.portable_state",
    "format_version": 1,
    "source_project_id": "proj_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "record_count": 42
  },
  "destination": {
    "project_id": "proj_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
    "backend": "workspace",
    "state_root": "/repo/.openloop/state"
  },
  "written": {
    "events": 8,
    "projections": 7,
    "generated_state": 1,
    "idempotency_records": 4
  },
  "validation": {
    "valid": true,
    "issues": []
  },
  "suggested_commands": [
    "openloop status --json",
    "openloop validate --check all --json",
    "openloop agenda list --json"
  ]
}
```

`import --file <path> --replace --dry-run --json` should validate the same
package contract and report a whole-state replacement plan without writing
active state. `import --file <path> --replace --json` should replace existing
active state atomically after validation. Replace mode should report the same
package, destination, written, validation, and suggested command fields as a
normal import, plus `mode: "replace"`.

Replace mode must not merge active histories, reconcile divergent event logs,
rewrite object ids, deduplicate semantic duplicates, or silently change backend
configuration. If the caller needs rollback, the safe workflow is to export the
current destination before replacing it.

Import errors should use existing stable error codes:

- malformed JSONL or invalid package records: `schema_invalid`;
- unsupported package format or version: `invalid_input`;
- project identity mismatch or non-empty destination conflicts:
  `status_conflict`;
- failed post-import validation: `consistency_error`.

## Error Codes

Errors should have stable codes. Initial categories:

```text
workbench_not_found
invalid_input
schema_invalid
unknown_selector
ambiguous_selector
invalid_transition
status_conflict
idempotency_conflict
dedupe_conflict
lock_timeout
pending_transaction
consistency_error
backend_error
unsupported_backend
permission_denied
internal_error
```

`message` is for humans and may improve over time. Agents should branch on `code` and structured `details`.

## Candidate Objects

Selector and search errors should include candidate objects with stable selectors:

```json
{
  "key": "loop-20260611-reply-drift",
  "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
  "name": "Feishu reply target drift after thread steer",
  "summary": "Reply target may drift after thread-level steer interruption.",
  "stage": "diagnosing",
  "status": "open",
  "tags": ["feishu", "thread", "reply-target", "steer"],
  "updated_at": "2026-06-11T14:30:00+08:00"
}
```

Candidate lists are suggestions for a later command. They must not cause a mutating command to proceed.

## Compatibility

Schema changes should be additive within a major `schema_version` where possible. Removing fields, changing enum meanings, or changing envelope shape requires a version bump and migration guidance.

Tests should cover JSON output shapes for agent-facing commands.
