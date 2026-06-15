# Item Relation Design

## Purpose

OpenLoop tracks individual loop items well, but real loop engineering often needs a recoverable graph between loop items.

Item relations provide explicit structural edges between loop items while preserving the product boundary: OpenLoop stores, validates, and renders the edge; external agents decide semantic priority, work strategy, sequencing, and decomposition.

## Core Semantics

A loop item has no predecessor, parent, child, or dependency unless a caller explicitly declares an item relation.

Initial relation kinds:

```text
depends_on
part_of
relates_to
supersedes
```

- `depends_on`: the source item has an explicit predecessor relation to the target item. Active outgoing `depends_on` relations produce dependency-blocker agenda entries and block `close --disposition resolved` for the source item until satisfied or waived.
- `part_of`: the source item belongs to the target item's scope. This is a structural scope edge only; it does not create task or subtask lifecycle semantics.
- `relates_to`: the source and target are contextually related.
- `supersedes`: the source item replaces the target item for tracking context.

Relation status values:

```text
active
satisfied
waived
removed
```

`satisfied` records that the structural dependency or relation requirement has been addressed. `waived` records that the caller intentionally chose not to require it. `removed` records that the relation should no longer participate in current graph views, usually because it was created by mistake or is obsolete.

## Suggested Commands

```bash
openloop item relation add <source-item> \
  --kind depends_on \
  --target <target-item> \
  --reason "target loop must resolve first" \
  --idempotency-key relation-001 \
  --json

openloop item relation list <item> --direction all --status all --json
openloop item relation list <item> --direction outgoing --status active --json
openloop item relation satisfy <relation> --reason "dependency evidence recorded" --json
openloop item relation waive <relation> --reason "dependency no longer applies" --json
openloop item relation remove <relation> --reason "created by mistake" --json
```

Mutating relation commands must use exact stable `id` or `key` selectors, require a reason, append an event, update the relation projection atomically, and support idempotent retry.

## Schema Sketch

```json
{
  "schema_version": 1,
  "id": "rel_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
  "key": "rel-20260615-api-before-ui",
  "kind": "depends_on",
  "source_item_id": "item_B",
  "source_item_key": "loop-20260615-ui-validation",
  "target_item_id": "item_A",
  "target_item_key": "loop-20260615-api-contract",
  "status": "active",
  "reason": "UI validation depends on the API contract loop.",
  "evidence_ids": [],
  "created_at": "2026-06-15T10:00:00+08:00",
  "updated_at": "2026-06-15T10:00:00+08:00",
  "last_event_id": "evt_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
  "revision": 1
}
```

The CLI validates that source and target item references exist, that a relation does not point from an item to itself, that relation evidence references exist, and that relation evidence belongs to the source or target item.

## Agenda And Closure Behavior

An active outgoing `depends_on` relation produces a `dependency_blocker` agenda entry for the source item.

`dependency_blocker` is a structural prompt. It does not rank priority, assign work, choose strategy, or decide that the target item semantically blocks all possible work on the source item.

Closing a source item as `resolved` requires active outgoing `depends_on` relations to be satisfied or waived first. Other close dispositions remain explicit stop-tracking decisions and do not mean OpenLoop judged the relation semantically complete.

## Recovery Surfaces

`item show`, `agenda show`, and context packs should expose incoming and outgoing relations with enough stable selectors for a zero-background agent to continue safely.

Portable export/import, validation, and consistency checks must include item relation projections so the loop graph survives backend migration and handoff.

## Non-Goals

- No task, subtask, owner, assignment, claim, lease, deadline, priority, roadmap, backlog, milestone, or schedule object.
- No automatic dependency inference.
- No parent/child lifecycle roll-up.
- No cascading transition, close, reopen, satisfy, or waive behavior.
- No semantic judgment that one loop is truly done, blocked, solved, or more important than another.
