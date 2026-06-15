# Command Reference

This page summarizes the current v0 file-backed command surface. Use
`openloop --help` and command-specific `--help` output for exact flags in your
installed version.

Prefer `--json` for agents and automation.

## Workbench

```bash
openloop init --backend workspace
openloop init --backend user
openloop init --backend workspace --workflow-profile coding.feature
openloop status --json
openloop validate --check all --json
```

`init` requires an explicit backend. Commands that resolve a workbench report
the resolved backend, project anchor, and active state root in JSON metadata.

## Contracts And Preflight

```bash
openloop contract show signal --json
openloop contract show item --json
openloop contract show stage-result --stage diagnosing --json
openloop contract show evidence --json
openloop contract show artifact --json

openloop check input signal --file signal.json --json
openloop check input item --file item.json --json
openloop check input stage-result <item-id-or-key> --file stage-result.json --json
openloop check input evidence <item-id-or-key> --file evidence.json --json
openloop check input artifact <item-id-or-key> --file artifact.json --json
```

## Signals

```bash
openloop signal add --file signal.json --idempotency-key ingest-001 --json
openloop signal list --disposition unprocessed --json
openloop signal search "reply target" --json
openloop signal show <signal-id-or-key> --json

openloop signal link <signal-id-or-key> \
  --item <item-id-or-key> \
  --reason "triaged into existing loop" \
  --idempotency-key link-001 \
  --json

openloop signal ignore <signal-id-or-key> \
  --reason "outside project scope" \
  --idempotency-key ignore-001 \
  --json

openloop signal mark-duplicate <signal-id-or-key> \
  --of <signal-id-or-key> \
  --reason "same upstream signal" \
  --idempotency-key duplicate-001 \
  --json

openloop signal supersede <signal-id-or-key> \
  --by <signal-id-or-key> \
  --reason "covered by broader signal" \
  --idempotency-key supersede-001 \
  --json
```

## Items

```bash
openloop item create --file item.json --idempotency-key create-001 --json
openloop item create --from-signal <signal-id-or-key> \
  --file item.json \
  --idempotency-key create-from-signal-001 \
  --json

openloop item list --open --json
openloop item search "reply target" --json
openloop item show <item-id-or-key> --json

openloop item transition <item-id-or-key> \
  --to diagnosing \
  --reason "triaged from signal cluster" \
  --idempotency-key transition-001 \
  --json

openloop item block <item-id-or-key> \
  --reason "missing trace sample" \
  --idempotency-key block-001 \
  --json

openloop item reopen <item-id-or-key> \
  --reason "new matching signal" \
  --idempotency-key reopen-001 \
  --json

openloop item close <item-id-or-key> \
  --disposition resolved \
  --reason "resolution evidence recorded" \
  --idempotency-key close-001 \
  --json
```

`close --disposition resolved` is rejected while the item has active outgoing
`depends_on` relations. Satisfy or waive those relations first, or choose a
different close disposition when the intent is to stop tracking rather than mark
the loop resolved.

## Item Relations

```bash
openloop item relation add <source-item-id-or-key> \
  --kind depends_on \
  --target <target-item-id-or-key> \
  --key rel-20260615-ui-depends-on-api \
  --reason "UI validation depends on the API contract loop" \
  --idempotency-key relation-add-001 \
  --json

openloop item relation list <item-id-or-key> \
  --direction all \
  --status all \
  --json

openloop item relation satisfy <relation-id-or-key> \
  --reason "dependency evidence recorded" \
  --evidence <evidence-id-or-key> \
  --idempotency-key relation-satisfy-001 \
  --json

openloop item relation waive <relation-id-or-key> \
  --reason "dependency no longer applies" \
  --evidence <evidence-id-or-key> \
  --idempotency-key relation-waive-001 \
  --json

openloop item relation remove <relation-id-or-key> \
  --reason "created by mistake" \
  --idempotency-key relation-remove-001 \
  --json
```

Relation kinds are `depends_on`, `part_of`, `relates_to`, and `supersedes`.
Relation statuses are `active`, `satisfied`, `waived`, and `removed`.

Item relations are optional. If no relation is declared, OpenLoop treats the item
as having no dependency, parent, child, or predecessor. Relation commands require
exact selectors and explicit reasons; `satisfy` and `waive` may reference
evidence attached to either related item.

Only active outgoing `depends_on` relations have lifecycle effects: they produce
dependency-blocker agenda entries and block resolved closure until satisfied or
waived. Relations do not cascade transitions, reopen items, assign owners,
create subtasks, set deadlines, or infer priority.

## Evidence And Artifacts

```bash
openloop evidence add <item-id-or-key> \
  --file evidence.json \
  --idempotency-key evidence-001 \
  --json

openloop evidence list <item-id-or-key> --json
openloop evidence show <evidence-id-or-key> --json

openloop artifact add <item-id-or-key> \
  --file artifact.json \
  --idempotency-key artifact-001 \
  --json

openloop artifact list <item-id-or-key> --json
openloop artifact show <artifact-id-or-key> --json
```

## Stage Boundaries

```bash
openloop stage prepare <item-id-or-key> \
  --stage diagnosing \
  --out context-pack.md \
  --json

openloop stage result submit <item-id-or-key> \
  --file stage-result.json \
  --idempotency-key stage-result-001 \
  --json

openloop stage result submit <item-id-or-key> \
  --data-json '{"stage":"diagnosing","outcome":"completed","summary":"..."}' \
  --idempotency-key stage-result-001 \
  --json

openloop stage result show <item-id-or-key> --latest --json
```

## Agenda And Reports

```bash
openloop agenda list --json
openloop agenda list --include-background --json
openloop agenda list --kind dependency_blocker --json
openloop agenda show <agenda-entry-id> --json
openloop report open --json
```

## Import And Export

```bash
openloop export --out openloop-export.jsonl --json
openloop import --file openloop-export.jsonl --dry-run --json
openloop import --file openloop-export.jsonl --json
```

Import/export are backend-agnostic portability commands for backup, restore,
handoff, and migration. Portable packages include item relations.
