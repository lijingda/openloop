# Evidence And Artifact Design

## Purpose

Evidence and artifacts are first-class records attached to loop items.

They let agents preserve durable support for diagnosis, fixes, verification, monitoring, recurrence, and closure without turning stage results into a catch-all storage object.

OpenLoop stores evidence and artifact references, validates their shape, and renders them in list/show/context-pack output. It does not judge whether evidence proves a claim.

## Evidence Versus Artifact

Evidence is a durable record that supports a claim, decision, or stage result.

Examples:

- command output;
- test or evaluation result;
- metric sample;
- human review note;
- incident or support note;
- external system object;
- generated report.

An artifact is a durable file, URL, object, or generated asset that evidence or stage results may reference.

Examples:

- log file;
- screenshot;
- exported report;
- trace bundle;
- spreadsheet;
- document;
- patch or diff file.

The distinction is intentionally light. A command output may be stored directly as evidence, or a large log may be stored as an artifact and referenced by evidence.

## Suggested Commands

```bash
openloop evidence add <item-id-or-key> --file evidence.json --idempotency-key evidence-001
openloop evidence list <item-id-or-key> --json
openloop evidence show <evidence-id-or-key> --json
openloop artifact add <item-id-or-key> --file artifact.json --idempotency-key artifact-001
openloop artifact list <item-id-or-key> --json
openloop artifact show <artifact-id-or-key> --json
```

Evidence and artifact mutations must append audit events. Mutating commands use exact stable selectors. Read-only commands may provide recovery-oriented candidate suggestions.

## Minimal Evidence Shape

The minimum evidence schema should be generic enough for many project types while structured enough for agents to understand.

```json
{
  "schema_version": 1,
  "key": "evidence-20260611-verify-regression",
  "kind": "command",
  "summary": "Regression check passed after updating reply target handling.",
  "ref": {
    "type": "inline",
    "uri": null,
    "path": null,
    "external": null
  },
  "status": "passed",
  "created_at": "2026-06-11T14:30:00+08:00",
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
  "extensions": {}
}
```

Required:

- `kind`
- `summary`

Recommended:

- `schema_version`
- `key`
- `ref`
- `status`
- `created_at`
- `producer`
- `checksum`
- `metadata`
- `extensions`

Initial `kind` vocabulary should stay small and generic:

```text
note
file
url
command
metric
review
external_object
report
artifact_ref
```

Initial `status` vocabulary should also stay small:

```text
unknown
passed
failed
blocked
informational
```

Domain-specific fields belong in `metadata` or `extensions`. For example, a code project can record command, exit code, test suite, PR URL, commit, CI job id, or issue id without making those fields mandatory for non-code projects.

## Minimal Artifact Shape

```json
{
  "schema_version": 1,
  "key": "artifact-20260611-regression-log",
  "kind": "log",
  "summary": "Regression check output.",
  "ref": {
    "type": "path",
    "path": "artifacts/item_01JZ/regression.log",
    "uri": null,
    "external": null
  },
  "media_type": "text/plain",
  "size_bytes": 12400,
  "checksum": {
    "algorithm": "sha256",
    "value": "..."
  },
  "created_at": "2026-06-11T14:30:00+08:00",
  "metadata": {},
  "extensions": {}
}
```

Required:

- `kind`
- `summary`
- `ref`

OpenLoop should validate shape and preserve extension data. It should not require binary payloads to be stored inline.

## Relationship To Stage Results

Stage results may include evidence and artifact references, but they should not be the only way to record evidence.

Agents should be able to:

- attach evidence before submitting a stage result;
- submit a stage result that references existing evidence;
- inspect evidence independently during handoff or verification;
- use evidence as structural support for transition or close mutations.

## Agent Use Cost

The schema is intentionally a small envelope, not a domain ontology.

It helps agents avoid ambiguous blobs by giving them stable fields for summary, kind, status, reference, producer, and extension data. It does not prevent projects from recording richer domain-specific information under `metadata` or `extensions`.
