# Concepts

OpenLoop stores loop-engineering state. It is intentionally boring: no model
calls, no hidden reasoning, no prompt templates, and no semantic judgment about
whether work is truly solved.

## Workbench

A workbench is the OpenLoop state attached to a project anchor. Commands discover
the nearest `.openloop/` directory, resolve the configured backend, and read or
mutate the active state root.

Use:

```bash
openloop status --json
openloop validate --check all --json
```

to see which workbench and backend a command is using.

## Signal

A signal is an incoming concern that may deserve tracking: a failed eval, alert,
badcase cluster, user correction, human note, or scheduled reminder.

Signals have a disposition:

```text
unprocessed
linked
ignored
duplicate
superseded
```

The disposition records handling state. It does not mean OpenLoop decided the
signal's importance.

## Loop Item

A loop item is long-lived tracked work: a problem, opportunity, drift risk, or
quality concern that should move toward a closure decision.

Every item has durable recall fields:

```text
id       machine-stable identity
key      readable stable selector
name     short human label
summary  one or two sentence memory refresh
tags     low-cardinality search hooks
```

Mutating commands require exact `id` or `key` selectors.

## Item Relation

An item relation is a caller-declared structural edge between two loop items.
Items have no predecessor, parent, child, or dependency unless a relation is
explicitly added.

Relation kinds:

```text
depends_on
part_of
relates_to
supersedes
```

Relation statuses:

```text
active
satisfied
waived
removed
```

Use `depends_on` when the source item has an explicit predecessor relation to
the target item:

```bash
openloop item relation add loop-20260615-ui-validation \
  --kind depends_on \
  --target loop-20260615-api-contract \
  --reason "UI validation depends on the API contract loop" \
  --idempotency-key relation-ui-api-001 \
  --json
```

Active outgoing `depends_on` relations create dependency-blocker agenda entries
and block `item close --disposition resolved` for the source item until the
relation is satisfied or waived.

Relations are not tasks, subtasks, ownership, scheduling, priority, or automatic
lifecycle rollup. OpenLoop stores and validates the edge; agents and humans
decide what it means.

## Stage And Status

`stage` and `status` are separate.

Stages describe lifecycle position:

```text
triaging              intake
diagnosing            understanding
shaping               shaping
fixing_or_codifying   changing
verifying             validating
institutionalizing    operationalizing
monitoring            observing
```

Status describes whether tracking is active:

```text
open
blocked
closed
```

OpenLoop validates allowed transitions structurally. External agents and humans
decide whether the work is semantically ready to move.

## Evidence And Artifacts

Evidence supports a claim, decision, verification, monitoring observation, or
closure reason. Artifacts point to durable files, URLs, traces, reports, patches,
or other assets.

OpenLoop stores and validates these records. It does not decide whether a piece
of evidence proves the claim.

## Stage Result

A stage result records what an external agent or harness claims happened during a
stage.

The required core is intentionally small:

```json
{
  "stage": "diagnosing",
  "outcome": "completed",
  "summary": "Diagnosed the loop item enough to choose a next step."
}
```

Stage results may include evidence, artifacts, blockers, recommendations,
confidence, and extensions. Recommendations are surfaced by OpenLoop but are not
executed automatically.

## Context Pack

A context pack is a generated Markdown handoff document for a specific item and
stage. It is meant for zero-background recovery: a later session can read it and
understand the item, current lifecycle state, linked signals, evidence, recent
events, item relations, expected stage-result schema, and safe follow-up
commands.

```bash
openloop stage prepare <item-key> --stage diagnosing --out context-pack.md
```

## Agenda

The agenda is a deterministic next-work view derived from stored state.

It can show unprocessed signals, stage-ready items, blocked items, validation
issues, dependency blockers, stale work, and background open items. It is not a
task object, priority judgment, claim, lease, assignment, or subagent plan.

```bash
openloop agenda list --json
openloop agenda show <agenda-entry-id> --json
```

## JSON API

Commands that produce JSON use a shared response envelope. This is the preferred
surface for agents and automation.

Use human output for quick inspection. Use `--json` for anything that needs
reliable parsing, recovery guidance, or retry behavior.
