# Input Schemas

This page gives minimal accepted JSON inputs. Use contract and preflight commands
for the exact schema accepted by your installed version:

```bash
openloop contract show signal --json
openloop check input signal --file signal.json --json
```

## Signal

Required: `summary`.

Recommended: `key`, `source`, `dedupe_key`.

```json
{
  "key": "signal-20260615-reply-drift",
  "summary": "Daily quality report found reply target drift.",
  "source": {
    "kind": "report",
    "ref": "reports/daily-2026-06-15.json"
  },
  "dedupe_key": "daily-report:reply-target-drift:2026-06-15"
}
```

Add:

```bash
openloop signal add --file signal.json --idempotency-key ingest-001 --json
```

## Item

Required: `name`, `summary`.

Recommended: `key`, `tags`, `workflow_profile`.

```json
{
  "key": "loop-20260615-reply-drift",
  "name": "Reply target drift after handoff",
  "summary": "Reply target selection may drift when an agent resumes after handoff.",
  "tags": ["reply-target", "handoff"],
  "workflow_profile": "coding.standard"
}
```

Create:

```bash
openloop item create --file item.json --idempotency-key create-001 --json
```

Built-in workflow profiles:

```text
loop.standard
coding.standard
coding.bugfix
coding.feature
coding.refactor
coding.hotfix
coding.experiment
```

Profiles are advisory guidance presets. They can rank recommended next actions
and explain stage objectives, but globally legal stage transitions remain
available regardless of profile. When omitted, the workbench default is
`coding.standard` unless configured otherwise.

## Item Relation Commands

Item relations are created with command flags rather than JSON input files:

```bash
openloop item relation add <source-item-id-or-key> \
  --kind depends_on \
  --target <target-item-id-or-key> \
  --reason "target loop must resolve first" \
  --idempotency-key relation-add-001 \
  --json
```

Accepted relation kinds:

```text
depends_on
part_of
relates_to
supersedes
```

Accepted relation statuses:

```text
active
satisfied
waived
removed
```

`satisfy` and `waive` may include `--evidence <evidence-id-or-key>` when the
supporting evidence is attached to the source or target item. There is no
`contract show item-relation` or `check input item-relation` file contract in
the current command surface.

## Stage Result

Required: `stage`, `outcome`, `summary`.

```json
{
  "schema_version": 1,
  "stage": "diagnosing",
  "outcome": "completed",
  "summary": "Diagnosed the item enough to choose a next step.",
  "evidence": [],
  "artifacts": [],
  "recommendations": [
    {
      "kind": "transition",
      "to": "fixing_or_codifying"
    }
  ],
  "extensions": {}
}
```

Accepted stages:

```text
triaging
diagnosing
shaping
fixing_or_codifying
verifying
institutionalizing
monitoring
```

Accepted outcomes:

```text
completed
blocked
failed
skipped
```

Accepted recommendation kinds:

```text
transition
block
close
reopen
link_signal
none
```

Submit:

```bash
openloop stage result submit <item-id-or-key> \
  --file stage-result.json \
  --idempotency-key stage-result-001 \
  --json

openloop stage result submit <item-id-or-key> \
  --data-json '{"stage":"diagnosing","outcome":"completed","summary":"..."}' \
  --idempotency-key stage-result-001 \
  --json
```

## Evidence

Required: `kind`, `summary`.

```json
{
  "schema_version": 1,
  "key": "evidence-20260615-diagnosis-note",
  "kind": "note",
  "summary": "Diagnosis notes captured for the reply drift loop.",
  "ref": {
    "type": "path",
    "path": "notes/diagnosis.md"
  },
  "status": "informational"
}
```

Accepted evidence kinds:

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

Accepted evidence statuses:

```text
unknown
passed
failed
blocked
informational
```

Add:

```bash
openloop evidence add <item-id-or-key> \
  --file evidence.json \
  --idempotency-key evidence-001 \
  --json
```

## Artifact

Required: `kind`, `summary`, `ref`.

```json
{
  "schema_version": 1,
  "key": "artifact-20260615-context-pack",
  "kind": "document",
  "summary": "Generated context pack for diagnosis handoff.",
  "ref": {
    "type": "path",
    "path": "context-pack.md"
  },
  "media_type": "text/markdown"
}
```

Accepted artifact kinds:

```text
file
url
log
screenshot
report
trace
document
spreadsheet
patch
external_object
other
```

Add:

```bash
openloop artifact add <item-id-or-key> \
  --file artifact.json \
  --idempotency-key artifact-001 \
  --json
```

## Key Rules

Readable keys must use lowercase letters, numbers, and hyphens. They are stable
selectors for agents and scripts.

Examples:

```text
signal-20260615-reply-drift
loop-20260615-reply-drift
evidence-20260615-diagnosis-note
artifact-20260615-context-pack
```
