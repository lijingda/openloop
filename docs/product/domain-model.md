# Domain Model

## Core Objects

### Signal

A signal is a raw or normalized input that may deserve loop tracking.

Examples:

- failed eval summary;
- badcase cluster;
- repeated user correction;
- threshold alert;
- scheduled drift reminder;
- human note.

Signals have disposition state so automations and agents can distinguish unprocessed, linked, ignored, duplicate, and superseded inputs without losing lineage. Detailed signal workflow rules are defined in `signal-workflow.md`.

### Loop Item

A loop item is a long-lived object representing a problem, opportunity, drift risk, or quality concern that should be tracked to a closure decision.

### Item Relation

An item relation is an explicit structural edge between two loop items. It records dependency, scope, replacement, or contextual relationship information without turning OpenLoop into a task manager.

Item relations are optional. A loop item has no predecessor, parent, child, or blocker relationship unless a caller explicitly records one. Detailed relation rules are defined in `item-relations.md`.

### Loop Event

A loop event is an append-only audit record for a mutation. Events cover creation, transition, block, close, reopen, attachment, context-pack generation, and stage-result submission.

### Context Pack

A context pack is a deterministic, agent-readable recovery document generated from stored state for a specific item and stage.

### Stage Result

A stage result is structured output submitted by an external agent or harness after it completes a lifecycle stage. The CLI validates and attaches it; the external agent decides the next semantic move.

### Evidence

Evidence is a durable record attached to a loop item that supports a claim, decision, transition, stage result, verification, monitoring observation, or closure reason.

### Artifact

An artifact is a durable file, URL, object, or generated asset attached to a loop item. Evidence and stage results may reference artifacts.

### Agenda Entry

An agenda entry is a deterministic next-work view derived from stored signals, items, stage results, validation state, and monitoring state. It is not a task object and not an execution plan. Agenda behavior is defined in `agenda.md`.

## Identity And Recall

Every major object should have machine-stable identity and agent-readable recall fields.

```json
{
  "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
  "key": "loop-20260611-reply-drift",
  "name": "Feishu reply target drift after thread steer",
  "summary": "Reply target may drift after thread-level steer interruption.",
  "tags": ["feishu", "thread", "reply-target", "steer"]
}
```

- `id`: canonical machine identity. Stable, globally unique, and never reused.
- `key`: readable stable selector for commands and agent memory. It is required in stored state, but create commands may generate it from date and name when input omits it.
- `name`: human-readable label.
- `summary`: one or two sentences that refresh context.
- `tags`: low-cardinality recall hooks for search and grouping.

## Selector Rules

Selector rules are defined in `selectors.md`.

Short version: mutating commands accept only exact stable selectors:

- `id`
- `key`

Read-only commands may support unique fuzzy matches for memory recovery. Ambiguous selectors must fail safely with candidate suggestions. A failed mutation is better than changing the wrong loop item.

## Memory Recovery Views

List and show commands should help an agent recover context after session compaction or handoff.

Default item list fields:

```text
KEY                            STAGE        STATUS   UPDATED   NAME
loop-20260611-reply-drift      diagnosing   open     2h ago    Feishu reply target drift after thread steer
```

JSON output should put agent-useful fields first:

```json
{
  "key": "loop-20260611-reply-drift",
  "name": "Feishu reply target drift after thread steer",
  "stage": "diagnosing",
  "status": "open",
  "summary": "Reply target may drift after thread-level steer interruption.",
  "tags": ["feishu", "thread", "reply-target", "steer"],
  "updated_at": "2026-06-11T14:30:00+08:00",
  "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK"
}
```
