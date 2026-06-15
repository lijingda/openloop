# Command Surface

## Goal

The command surface should be stable, boring, and machine-friendly. Human-readable output can be the default, but structured `--json` output is a versioned agent API.

The command surface should minimize external-agent reasoning cost. A resumed or automated agent should be able to discover state, choose the next safe command, and handle errors without reconstructing hidden implementation details.

The command surface should also support zero-background exploration. An agent with no prior chat history should be able to start from `status`, `agenda`, `report`, `list`, `show`, and context-pack commands and recover enough project state to continue safely.

The core state-management path is:

```text
signal -> item -> lifecycle transition -> context pack -> stage result -> validation/report
```

Agents that are resuming or running from automation should usually start from the agenda path:

```text
agenda -> show/search -> context pack -> external stage execution -> stage result -> transition/disposition
```

## Workbench Commands

```bash
openloop init --backend workspace
openloop init --backend user
openloop init --backend workspace --workflow-profile loop.standard
openloop init --backend workspace --workflow-profile coding.feature
openloop init --backend git
openloop status --json
openloop validate --check all --json
openloop contract show signal --json
openloop contract show item --json
openloop contract show stage-result --stage diagnosing --json
openloop contract show evidence --json
openloop contract show artifact --json
openloop check input signal --file signal.json --json
openloop check input item --file item.json --json
openloop check input stage-result <id-or-key> --file stage-result.json --json
openloop check input evidence <id-or-key> --file evidence.json --json
openloop check input artifact <id-or-key> --file artifact.json --json
openloop sync status --json
openloop sync pull --json
openloop sync push --json
openloop export --out openloop-export.jsonl --json
openloop import --file openloop-export.jsonl --dry-run --json
openloop import --file openloop-export.jsonl --json
openloop import --file openloop-export.jsonl --replace --dry-run --json
openloop import --file openloop-export.jsonl --replace --json
```

`openloop init` creates the `.openloop/` project anchor in the current working directory and prepares or links the active state root. Backend selection is required; the CLI must not silently choose a default backend. If the backend is omitted, initialization should fail with concise guidance that explains `workspace`, `user`, and `git`.

`--workflow-profile` optionally configures the default guidance preset for newly created items. If omitted, OpenLoop uses `coding.standard` because coding is the primary use case. Built-in profiles include `loop.standard`, `coding.standard`, `coding.bugfix`, `coding.feature`, `coding.refactor`, `coding.hotfix`, and `coding.experiment`. Profiles rank recommended next actions and explain the shared stage graph; they do not define allowed transitions, implementation todos, subagents, test commands, or execution harness behavior.

Other commands discover `.openloop/` by walking upward from the current directory, then resolve the active state root from that anchor and configured backend. Scripts and unusual layouts should have an explicit root override.

Every command that resolves a workbench should support `--root <path>`. `OPENLOOP_ROOT` should provide the equivalent environment override for scripts and integrations. If both are present, the explicit `--root` flag wins. JSON output should show the resolved backend, anchor, and state root.

`openloop export` produces a backend-agnostic portable state package. `openloop import` reads a portable package into the explicitly configured backend. Import should support a dry-run path so agents can validate compatibility and conflicts before mutating active state.

`openloop import --replace` is the explicit restore shape for an existing
destination.
It replaces the destination's active state with the package after validation. It
must not merge active histories, reconcile divergent events, or change backend
configuration implicitly. Callers should export the destination state first when
they need a rollback checkpoint.

`openloop sync` commands are for sync-capable backends such as `git` or materialized custom backends. Sync should be explicit. If a configured shared backend cannot validate, pull, or push required state, OpenLoop should fail deterministically rather than silently continuing against unexpected local state.

## Contract And Preflight Commands

```bash
openloop contract show signal --json
openloop contract show item --json
openloop contract show stage-result --stage diagnosing --json
openloop contract show evidence --json
openloop contract show artifact --json
openloop check input signal --file signal.json --json
openloop check input item --file item.json --json
openloop check input stage-result <id-or-key> --file stage-result.json --json
openloop check input evidence <id-or-key> --file evidence.json --json
openloop check input artifact <id-or-key> --file artifact.json --json
```

`contract show` returns the smallest stable accepted input contract for a command family. It is not a template registry and should not grow into a process taxonomy. `stage-result` may be scoped with `--stage` so agents can produce the correct current-stage field without maintaining their own enum memory.

`check input` is a non-mutating preflight over the same schemas and key lifecycle conflicts used by mutating commands. It should report `would_be_accepted: false` for invalid JSON, schema problems, duplicate keys, closed-item attachments, or stage-result/current-stage mismatches. It may also return warnings for suspicious but currently accepted inputs, such as references that do not match existing evidence or artifacts.

## Signal Commands

```bash
openloop signal add --file signal.json --idempotency-key ingest-20260611-001
openloop signal list --disposition unprocessed --json
openloop signal search "reply target" --json
openloop signal show <id-or-key> --json
openloop signal link <id-or-key> --item <id-or-key> --reason "triaged into existing loop" --idempotency-key link-001
openloop signal ignore <id-or-key> --reason "outside project scope" --idempotency-key ignore-001
openloop signal mark-duplicate <id-or-key> --of <id-or-key> --reason "same upstream signal" --idempotency-key duplicate-001
openloop signal supersede <id-or-key> --by <id-or-key> --reason "covered by broader signal" --idempotency-key supersede-001
```

## Item Commands

```bash
openloop item create --file item.json --idempotency-key create-reply-drift-001
openloop item create --from-signal <id-or-key> --file item.json --idempotency-key create-from-signal-001
openloop item list --open --json
openloop item show <id-or-key> --json
openloop item search "reply target" --json
openloop item transition <id-or-key> --to diagnosing --reason "triaged from eval cluster" --idempotency-key transition-001
openloop item transition <id-or-key> --to shaping --reason "understanding result recorded acceptance boundaries" --idempotency-key transition-002
openloop item block <id-or-key> --reason "missing trace sample" --idempotency-key block-001
openloop item close <id-or-key> --disposition resolved --reason "resolution evidence recorded" --idempotency-key close-001
openloop item reopen <id-or-key> --reason "new matching signal" --idempotency-key reopen-001
openloop item relation add <source-id-or-key> --kind depends_on --target <target-id-or-key> --reason "target loop must resolve first" --idempotency-key relation-001
openloop item relation list <id-or-key> --direction all --status all --json
openloop item relation satisfy <relation-id-or-key> --reason "dependency evidence recorded" --idempotency-key relation-satisfy-001
openloop item relation waive <relation-id-or-key> --reason "dependency no longer applies" --idempotency-key relation-waive-001
openloop item relation remove <relation-id-or-key> --reason "created by mistake" --idempotency-key relation-remove-001
```

Item relations are explicit structural edges between loop items. If no relation is declared, OpenLoop treats the item as having no predecessor, parent, child, or dependency. Initial relation kinds are `depends_on`, `part_of`, `relates_to`, and `supersedes`; only active outgoing `depends_on` relations produce dependency-blocker agenda entries and block `close --disposition resolved` until the relation is satisfied or waived.

Relations do not create tasks, subtasks, owners, deadlines, automatic priority, or cascading lifecycle transitions. The CLI stores and validates the edge; external agents decide its semantic meaning and next action.

## Evidence And Artifact Commands

```bash
openloop evidence add <item-id-or-key> --file evidence.json --idempotency-key evidence-001
openloop evidence list <item-id-or-key> --json
openloop evidence show <evidence-id-or-key> --json
openloop artifact add <item-id-or-key> --file artifact.json --idempotency-key artifact-001
openloop artifact list <item-id-or-key> --json
openloop artifact show <artifact-id-or-key> --json
```

Evidence and artifacts are project-neutral records attached to loop items. They let agents record command output, files, URLs, metrics, reviews, external objects, reports, and other durable references without overloading stage results.

## Stage Boundary Commands

```bash
openloop stage prepare <id-or-key> --stage diagnosing --out context-pack.md
openloop stage result submit <id-or-key> --file stage-result.json --idempotency-key diagnosis-result-001
openloop stage result submit <id-or-key> --data-json '{"stage":"diagnosing","outcome":"completed","summary":"..."}' --idempotency-key diagnosis-result-001
openloop stage result show <id-or-key> --latest --json
```

Mutation examples include idempotency keys because they are useful for automation retry. They are a caller-controlled retry affordance, not a required semantic dedupe mechanism.

`stage result submit` accepts exactly one stage-result input source: `--file`
for an authored JSON file or `--data-json` for an inline JSON object string.
Both input sources use the same schema, current-stage, and attachment
validation. `check input stage-result` remains the non-mutating preflight path
for file-based input; it is not a required step before submit.

## Agenda Commands

```bash
openloop agenda list --json
openloop agenda list --include-background --json
openloop agenda list --kind unprocessed_signal --json
openloop agenda list --stage verifying --json
openloop agenda show <agenda-entry-id> --json
```

`agenda list` defaults to actionable entries. Background `open_item` entries require `--include-background` or an explicit `--kind open_item` filter.

`agenda show` and `item show` should expose current-stage work state, transition readiness, and structured `next_actions` so agents can distinguish safe reads, preflight checks, contract inspection, stage-result submission, and lifecycle decisions.

## Report Commands

```bash
openloop report open --json
```

## Error And Recovery Guidance Targets

Error and recovery guidance should be optimized for external agents that may have partial context, weak reasoning, or stale memory. The goal is to make the next safe command obvious after failure without adding a template taxonomy or letting the CLI make semantic decisions.

Priority surfaces to strengthen:

- Workbench discovery and initialization: missing `.openloop/`, missing backend config, unsupported backend, root drift, `OPENLOOP_ROOT` or `--root` mismatch, and backend locality confusion should report the discovered inputs, resolved paths when available, backend options, and next safe `init`, `status`, or `validate` command.
- Schema input files: invalid signal, item, stage-result, evidence, artifact, import package, or backend config files should report field paths, missing required fields, rejected enum values, valid values, and the smallest accepted contract derived from the schema when practical.
- Selector resolution: unknown or ambiguous selectors should return candidate `id` and `key` values with summaries, lifecycle or disposition state, and a read-only search/show command. Mutating commands must continue to reject fuzzy matches.
- Lifecycle and status mutations: invalid transitions, blocked or closed item mutations, missing reasons, missing close dispositions, and missing structural evidence should report current state, attempted target, allowed next transitions or statuses, required structural evidence, and safe commands to inspect or add that evidence.
- Signal disposition: link, ignore, duplicate, and supersede failures should report current signal disposition, linked item summaries, closed-item constraints, duplicate/supersede reference requirements, and safe inspect/reopen/create commands.
- Stage boundaries: `stage prepare`, `stage result submit`, and `stage result show` failures should report requested stage, item current stage/status, expected stage-result contract, allowed outcomes and recommendations, and recovery commands for context pack regeneration or latest result inspection.
- Evidence and artifacts: attachment failures should report item status, accepted record kinds/statuses, reference shape problems, duplicate keys, and whether the agent should reopen the item, inspect existing records, or retry with a corrected file.
- Agenda, report, and read surfaces: empty or stale-looking results should still return stable starting commands, current validation state, and filters that help an agent distinguish "nothing actionable" from "wrong root/backend" or "state invalid."
- Validation and consistency: validation blockers should identify whether normal mutation should stop, include issue severity, paths, object ids, suggested repair or inspection commands, and avoid implying automatic repair when none exists.
- Import, export, and restore: package, destination, conflict, non-empty destination, project mismatch, and invalid export errors should point agents toward dry-run, validation, destination export, explicit replace, or fresh backend setup, while preserving the no-merge boundary.
- Idempotency and retry: idempotent replay should be explicit on success; idempotency conflicts should report the conflicting command/fingerprint context enough for the agent to stop retrying blindly and inspect the prior operation.

## Acceptance Criteria

- CLI works without model keys, network access, hosted services, UI, or prompt configuration.
- Signals, signal disposition, loop items, item relations, lifecycle transitions, evidence, artifacts, context packs, stage results, agenda views, validation, and open-item reporting are first-class command areas.
- Every mutating command records an append-only event.
- Every stored item has `id`, `key`, `name`, `summary`, `tags`, `stage`, `status`, `created_at`, and `updated_at`. New items should also record or inherit a `workflow_profile`.
- Signals can be linked, ignored, marked duplicate, or superseded without losing lineage.
- Mutating commands reject ambiguous selectors.
- Invalid lifecycle transitions fail deterministically.
- The default stage graph includes `shaping` for feature, refactor, experiment, and design-boundary work without turning implementation todo planning into OpenLoop state.
- Explicit item relations can record loop-to-loop dependencies and context without creating task, subtask, assignment, scheduling, or automatic lifecycle semantics.
- Mutating commands support idempotent retry.
- Canonical on-disk state is JSON/JSONL.
- State backend configuration is required; OpenLoop does not use an implicit default backend.
- Active workbench state locality is explicit through the configured backend. `workspace` state may be project/worktree-local; `user` and `git` backends support shared state across branch and worktree operations.
- Sync-capable backends use explicit sync commands. Backend validation, pull, push, or revision failures must fail deterministically before unsafe mutation.
- Import/export are first-class backend-agnostic portability commands for backup, restore, handoff, and backend migration.
- Restore over existing active state is explicit whole-state replacement, not merge.
- Configured state backends can be validated through OpenLoop, with backend failures reported as deterministic structured errors.
- `--json` output follows the versioned JSON API contract and is covered by tests.
- Workbench discovery can be overridden with `--root` or `OPENLOOP_ROOT`.
- Common agent flows can be completed through short, explicit command sequences without requiring agents to reason about storage internals or backend implementation details.
- Controlled errors and validation issues include recovery-oriented structured guidance such as suggested commands, candidate stable selectors, valid enum values, missing structural requirements, and safe stop/inspect instructions where relevant.
- Success responses on recovery-oriented read surfaces include structured `next_actions` alongside `suggested_commands`, including whether an action is read-safe and whether it requires an explicit semantic decision.
- Contract and input-check commands let agents discover and validate accepted inputs before mutation without introducing a maintained template taxonomy.
- Search commands are read-only recovery surfaces over stable stored text. Mutating commands still require exact `id` or `key` selectors and must not use fuzzy search results implicitly.
- Read commands return recovery-oriented fields such as names, summaries, workflow profile, workflow guidance role, stage class, lifecycle state, disposition, linked objects, recent events, blockers, evidence references, allowed next transitions, and suggested stable follow-up commands where relevant. Workflow guidance must state that profiles rank recommendations only and do not restrict globally allowed transitions.
- Core commands and required schemas remain project-type neutral where practical; coding-specific data is optional and belongs in guidance profiles, evidence, artifacts, extensions, reports, or integrations.
- The core command surface does not include agenda claim, lease, task, assignment, or subagent-decomposition commands.

## Later Scope Candidates

- Daily and stale reports.
- `import --replace` restore mode beyond empty-destination import.
- Configurable stage graph.
- Shared remote storage.
- UI or server mode.
