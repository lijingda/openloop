# Signal Workflow

## Purpose

Signals are first-class inputs to loop engineering. They need their own disposition state so automations can ingest recurring inputs without repeatedly creating the same loop item or losing traceability.

The CLI stores signal state and validates references. External agents decide whether a signal matters and how it should affect loop items.

## Signal State

Every stored signal should include:

```json
{
  "id": "sig_01JZ9R6P4A8M2N5Q7T0V3X9Y1Z",
  "key": "signal-20260611-reply-drift-001",
  "summary": "Daily quality report found reply target drift.",
  "source": {
    "kind": "report",
    "ref": "reports/daily-2026-06-11.json"
  },
  "dedupe_key": "daily-report:reply-target-drift:2026-06-11",
  "disposition": "unprocessed",
  "linked_item_ids": [],
  "created_at": "2026-06-11T14:30:00+08:00",
  "updated_at": "2026-06-11T14:30:00+08:00"
}
```

`dedupe_key` is optional for automation-created signals. It represents upstream identity evidence and is separate from command idempotency. Similar-looking signals may still be distinct real-world occurrences.

## Disposition Vocabulary

Initial signal dispositions should be generic:

```text
unprocessed
linked
ignored
duplicate
superseded
```

Meanings:

- `unprocessed`: no agent or human has made a disposition decision.
- `linked`: the signal is attached to one or more loop items.
- `ignored`: the signal was reviewed and intentionally not tracked.
- `duplicate`: the signal repeats an existing signal or already-linked condition.
- `superseded`: a newer signal or broader loop item replaces this signal.

Disposition changes must require a reason and append an audit event.

## Suggested Commands

```bash
openloop signal add --file signal.json --idempotency-key ingest-20260611-001
openloop signal list --disposition unprocessed --json
openloop signal show <id-or-key> --json
openloop signal link <signal-id-or-key> --item <item-id-or-key> --reason "triaged into existing drift loop" --idempotency-key link-001
openloop signal ignore <signal-id-or-key> --reason "outside project scope" --idempotency-key ignore-001
openloop signal mark-duplicate <signal-id-or-key> --of <signal-id-or-key> --reason "same upstream report row" --idempotency-key duplicate-001
openloop signal supersede <signal-id-or-key> --by <signal-or-item-id-or-key> --reason "covered by broader loop item" --idempotency-key supersede-001
openloop item create --from-signal <signal-id-or-key> --file item.json --idempotency-key create-from-signal-001
```

Mutating signal commands use exact `id` or `key` selectors. Read-only signal commands may provide the same fuzzy memory recovery behavior as item commands.

## Recurrence

A new signal may indicate recurrence of a monitored or closed item. The CLI can surface candidate relationships in agenda or search output, but mutating links must respect lifecycle state.

For a closed item, the normalized flow is:

1. inspect the signal and closed item;
2. reopen the item with an explicit recurrence reason, or create a new item if recurrence should be tracked separately;
3. link the signal to the reopened or new item.

OpenLoop should not link a new signal directly to a closed item. This keeps closed state frozen except for explicit reopen and avoids silently changing the meaning of a closed loop.

For a monitoring item that is still open, a recurrence signal may be linked directly if the external agent decides it belongs to that item.

## Dedupe And Retry Behavior

`signal add` should support caller-controlled retry idempotency and preserve upstream identity hints:

- same `idempotency_key` and same request fingerprint returns the original mutation result;
- same `idempotency_key` with a different fingerprint fails;
- `dedupe_key` can be stored and surfaced in list/show/search output so agents can decide whether later signals are duplicate, superseded, linked, ignored, or distinct.

OpenLoop should not automatically suppress a new signal merely because it resembles an existing signal or shares a dedupe key, unless a future command explicitly opts into that behavior. Duplicate handling is a signal disposition decision made by an external agent or human.
