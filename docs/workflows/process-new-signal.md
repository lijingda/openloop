# Process A New Signal

Use this workflow when an external input may deserve durable tracking.

Signals preserve intake history. OpenLoop stores the signal and its disposition;
an external agent or human decides what it means.

## 1. Prepare The Signal

Minimal `signal.json`:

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

Preflight and add:

```bash
openloop check input signal --file signal.json --json
openloop signal add --file signal.json --idempotency-key ingest-001 --json
```

## 2. Review Unprocessed Signals

```bash
openloop signal list --disposition unprocessed --json
openloop signal show signal-20260615-reply-drift --json
```

Search is read-only and useful for memory recovery:

```bash
openloop signal search "reply drift" --json
openloop item search "reply drift" --json
```

## 3. Choose A Disposition

Create a new item when the signal should become tracked work:

```bash
openloop item create \
  --from-signal signal-20260615-reply-drift \
  --file item.json \
  --idempotency-key create-reply-drift-001 \
  --json
```

Link to an existing open item when the work is already tracked:

```bash
openloop signal link signal-20260615-reply-drift \
  --item loop-20260615-reply-drift \
  --reason "same recovery concern" \
  --idempotency-key link-reply-drift-001 \
  --json
```

Add an item relation when handling the signal reveals that one open loop item
explicitly depends on or contextualizes another:

```bash
openloop item relation add loop-20260615-reply-drift \
  --kind depends_on \
  --target loop-20260615-handoff-state \
  --reason "reply drift investigation depends on the handoff state loop" \
  --idempotency-key relation-reply-handoff-001 \
  --json
```

Ignore when it is outside scope:

```bash
openloop signal ignore signal-20260615-reply-drift \
  --reason "outside this project's loop scope" \
  --idempotency-key ignore-reply-drift-001 \
  --json
```

Mark duplicate when it is the same upstream signal:

```bash
openloop signal mark-duplicate signal-20260615-reply-drift \
  --of signal-20260615-reply-drift-original \
  --reason "same upstream report" \
  --idempotency-key duplicate-reply-drift-001 \
  --json
```

Supersede when a broader or newer signal replaces it:

```bash
openloop signal supersede signal-20260615-reply-drift \
  --by signal-20260615-reply-quality-regression \
  --reason "covered by broader regression signal" \
  --idempotency-key supersede-reply-drift-001 \
  --json
```

## 4. Continue From The Agenda

```bash
openloop agenda list --json
```

The agenda will surface the next deterministic recovery view after the signal is
handled.
