# Handoff Between Agents

Use this workflow when one agent or session needs to pass durable context to
another.

OpenLoop owns stored state and generated context packs. External agents own the
actual analysis, implementation, verification, and semantic decisions.

## 1. Inspect The Item

```bash
openloop item show <item-id-or-key> --json
openloop item relation list <item-id-or-key> --direction all --json
openloop stage result show <item-id-or-key> --latest --json
```

Confirm the current stage and status before generating a handoff. A blocked or
closed item may require a status decision before normal stage work continues.
Active outgoing `depends_on` relations may also need to be satisfied or waived
before the item can be closed as resolved.

## 2. Prepare The Context Pack

```bash
openloop stage prepare <item-id-or-key> \
  --stage <stage> \
  --out context-pack.md \
  --json
```

The receiving agent should treat `context-pack.md` as the recovery artifact. It
summarizes item state, linked signals, item relations, evidence, artifacts,
recent events, expected stage-result schema, and safe follow-up commands.

## 3. Run External Work

The actual stage work happens outside OpenLoop. That may mean investigation,
implementation, verification, review, documentation, monitoring, or another
project-specific action.

Keep outputs as evidence or artifacts when they need to be durable:

```bash
openloop evidence add <item-id-or-key> \
  --file evidence.json \
  --idempotency-key evidence-001 \
  --json

openloop artifact add <item-id-or-key> \
  --file artifact.json \
  --idempotency-key artifact-001 \
  --json
```

## 4. Submit A Stage Result

Ask OpenLoop for the accepted contract:

```bash
openloop contract show stage-result --stage <stage> --json
```

Optional file preflight:

```bash
openloop check input stage-result <item-id-or-key> \
  --file stage-result.json \
  --json
```

Submit from a file or directly from a JSON string:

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

Stage-result recommendations are recorded and surfaced. They are not executed
automatically. A later agent or human must still choose the next mutation, such
as `item transition`, `item block`, or `item close`.

## 5. Verify The Handoff State

```bash
openloop item show <item-id-or-key> --json
openloop agenda list --json
openloop validate --check all --json
```
