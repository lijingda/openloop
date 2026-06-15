# Validate And Recover

Use this workflow before automation, after handoff, when input is rejected, or
whenever the resolved workbench looks surprising.

## 1. Validate The Workbench

```bash
openloop status --json
openloop validate --check all --json
```

Validation checks structural state. It does not judge whether an explanation,
root cause, or fix is correct.

## 2. Inspect Contracts

Contracts show the accepted input shape for common mutation families:

```bash
openloop contract show signal --json
openloop contract show item --json
openloop contract show stage-result --stage diagnosing --json
openloop contract show evidence --json
openloop contract show artifact --json
```

Use contracts when writing or repairing JSON input files or inline JSON strings.
Item relation commands are flag-based in the current command surface, so inspect
them with `openloop item relation --help` and recover state with
`item relation list`.

## 3. Preflight Input Files

```bash
openloop check input signal --file signal.json --json
openloop check input item --file item.json --json
openloop check input stage-result <item-id-or-key> --file stage-result.json --json
openloop check input evidence <item-id-or-key> --file evidence.json --json
openloop check input artifact <item-id-or-key> --file artifact.json --json
```

`check input` is non-mutating. It is the safest way to distinguish schema
problems from lifecycle or selector problems for file-based inputs. Inline
`stage result submit --data-json ...` input is validated by submit itself.

## 4. Recover From Common Failures

Unknown selector:

```bash
openloop item search "<remembered text>" --json
openloop signal search "<remembered text>" --json
```

Ambiguous selector:

```bash
openloop item show <exact-id-or-key> --json
```

Invalid transition:

```bash
openloop item show <item-id-or-key> --json
openloop stage result show <item-id-or-key> --latest --json
```

Resolved close blocked by an active dependency relation:

```bash
openloop item relation list <item-id-or-key> \
  --direction outgoing \
  --status active \
  --json

openloop item relation satisfy <relation-id-or-key> \
  --reason "dependency evidence recorded" \
  --json

openloop item relation waive <relation-id-or-key> \
  --reason "dependency intentionally waived" \
  --json
```

Bad stage-result input:

```bash
openloop contract show stage-result --stage <stage> --json
openloop check input stage-result <item-id-or-key> --file stage-result.json --json
```

Unexpected root or backend:

```bash
openloop status --json
openloop validate --check all --json
```

Then rerun the intended command with `--root <path>` if needed.

## 5. Use Idempotency For Retries

Mutating commands that accept `--idempotency-key` can safely replay identical
requests. Reusing the same key for a different request fails with a deterministic
conflict.

Use stable, operation-specific keys:

```text
ingest-20260615-001
create-loop-20260615-reply-drift
diagnosis-result-001
verification-evidence-001
```

## Safe Recovery Boundary

OpenLoop can tell you what failed structurally and suggest safe reads or
preflight checks. It also validates item relation references and relation
evidence ownership. It cannot decide semantic truth. If the state is valid but
the next action depends on product judgment, record that decision explicitly in a
stage result, evidence record, item relation reason, transition reason, block
reason, or close reason.
