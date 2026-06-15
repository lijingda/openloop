# Selector Design

## Purpose

Selectors are how agents identify objects across sessions, context compaction, logs, reports, and command calls. Selector behavior must be conservative because a wrong mutation is worse than a failed command.

## Identity Fields

Major stored objects have both:

- `id`: machine-stable canonical identity, globally unique within the workbench and never reused.
- `key`: readable stable selector for commands, reports, context packs, and agent recall.

Example:

```json
{
  "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
  "key": "loop-20260611-reply-drift"
}
```

## Key Rules

- `key` is required in stored state.
- Create commands may generate `key` from date and name when input omits it.
- `key` must be unique among active and historical objects of the same type.
- `key` is immutable after creation.
- If a future rename or alias feature is added, it must preserve the original canonical `key` and append an audit event.

Immutability keeps context packs, reports, external notes, and agent memories from silently breaking.

## Mutating Selectors

Mutating commands accept only exact stable selectors:

- full `id`;
- full `key`.

Mutating commands must not accept:

- partial keys;
- names;
- summaries;
- tags;
- fuzzy text;
- ambiguous matches.

If no exact stable selector matches, the command fails. It may show read-only candidate suggestions, but it must not mutate.

## Read-Only Selectors

Read-only commands may support memory recovery with unique fuzzy matches against:

- `key`;
- `name`;
- `summary`;
- `tags`.

If a fuzzy selector matches multiple objects, the command fails with candidate suggestions.

## Candidate Suggestions

Ambiguous selector errors should include enough fields for an agent to choose a stable selector in the next command:

```text
Multiple items matched "reply drift"; use an exact id or key.

KEY                            STAGE        STATUS   UPDATED   NAME
loop-20260611-reply-drift      diagnosing   open     2h ago    Feishu reply target drift after thread steer
loop-20260610-reply-parent     verifying    open     1d ago    Reply parent mismatch in group thread
```

Structured errors should include a stable error code and candidate objects.
