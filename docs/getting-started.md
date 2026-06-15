# Getting Started

This walkthrough creates one local OpenLoop workbench, ingests a signal, turns
it into a loop item, prepares a handoff context pack, submits a stage result,
and checks the agenda.

It is safe to run in a temporary directory. The commands assume `openloop` is on
your `PATH`; use `npm exec --package @lijingda/openloop@latest -- openloop ...`
if you prefer not to install it globally.

## 1. Create A Demo Directory

```bash
mkdir -p /tmp/openloop-demo
cd /tmp/openloop-demo
```

## 2. Initialize A Workbench

```bash
openloop init --backend workspace
openloop status --json
```

The `workspace` backend stores active state under this project's `.openloop/`
directory. Workbenches default to the coding-first `coding.standard` guidance
profile; `loop.standard` is available when callers want neutral guidance copy.
For multi-branch local work, see [`reference/backends.md`](reference/backends.md).

## 3. Add A Signal

Create `signal.json`:

```bash
cat > signal.json <<'JSON'
{
  "key": "signal-20260615-reply-drift",
  "summary": "Daily quality report found reply target drift after a handoff.",
  "source": {
    "kind": "report",
    "ref": "reports/daily-2026-06-15.json"
  },
  "dedupe_key": "daily-report:reply-target-drift:2026-06-15"
}
JSON
```

Add it to the workbench:

```bash
openloop signal add \
  --file signal.json \
  --idempotency-key ingest-20260615-001 \
  --json
```

The signal starts as `unprocessed`. OpenLoop stores the raw concern and lineage;
it does not decide whether the signal is important.

## 4. Create A Loop Item From The Signal

Create `item.json`:

```bash
cat > item.json <<'JSON'
{
  "key": "loop-20260615-reply-drift",
  "name": "Reply target drift after handoff",
  "summary": "Reply target selection may drift when an agent resumes after handoff.",
  "tags": ["reply-target", "handoff", "recovery"],
  "workflow_profile": "coding.bugfix"
}
JSON
```

Create the item and link the signal:

```bash
openloop item create \
  --from-signal signal-20260615-reply-drift \
  --file item.json \
  --idempotency-key create-loop-20260615-reply-drift \
  --json
```

The item starts in `triaging` with `open` status. The signal disposition becomes
`linked`, preserving the intake history.

When a real project has multiple loop items, you can add explicit item relations
later with `openloop item relation add`. A loop has no dependency or parent
relationship unless you declare one.

## 5. Move To Diagnosis

```bash
openloop item transition loop-20260615-reply-drift \
  --to diagnosing \
  --reason "ready to understand the failure mode" \
  --idempotency-key transition-diagnosing-001 \
  --json
```

Transitions require stable selectors (`id` or `key`) and an explicit reason.
Mutating commands do not use fuzzy matching.

## 6. Generate A Context Pack

```bash
openloop stage prepare loop-20260615-reply-drift \
  --stage diagnosing \
  --out context-pack.md \
  --json
```

The context pack is a deterministic Markdown handoff document generated from
stored state. It is designed for a later agent or session that has no prior chat
history.

## 7. Submit A Stage Result

Submit what happened during the stage:

```bash
openloop stage result submit loop-20260615-reply-drift \
  --data-json '{"stage":"diagnosing","outcome":"completed","summary":"Diagnosed the drift risk enough to move into change work.","recommendations":[{"kind":"transition","to":"fixing_or_codifying"}]}' \
  --idempotency-key diagnosis-result-001 \
  --json
```

OpenLoop validates shape and vocabulary during submit. It does not judge whether
the diagnosis is true. For longer authored results, write the same object to
`stage-result.json` and submit it with `--file stage-result.json`. Use
`openloop check input stage-result ... --file stage-result.json --json` only
when you want a non-mutating preflight before submitting a file.

## 8. Inspect Next Work

```bash
openloop agenda list --json
openloop item show loop-20260615-reply-drift --json
openloop validate --check all --json
```

The agenda is a deterministic recovery view. It is not a task assignment, lease,
or execution plan.

## What You Created

- `.openloop/`: the project anchor and workspace-backed state.
- `signal.json`: an input file used for signal ingestion.
- `item.json`: an input file used for loop item creation.
- `context-pack.md`: a generated handoff document for the diagnosis stage.

## Next Steps

- Read [`concepts.md`](concepts.md) to understand the core model.
- Use [`workflows/resume-agent-work.md`](workflows/resume-agent-work.md) when an
  agent starts with no prior context.
- Use `openloop item relation ...` when one loop item explicitly depends on,
  belongs to, supersedes, or relates to another loop item.
- Keep [`reference/schemas.md`](reference/schemas.md) nearby when preparing JSON
  input files.
