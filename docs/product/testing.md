# Testing Design

## Purpose

OpenLoop tests should protect the product contract of a deterministic,
agent-facing state kernel.

The most important question is not "which lines are covered?" but "can an
external agent safely recover, inspect, mutate, retry, validate, export, and
handoff loop state without relying on hidden memory or CLI intelligence?"

The test strategy should therefore cover:

- stable command behavior and `--json` envelopes;
- exact selector safety for mutations;
- file-backed state integrity;
- event and projection agreement;
- idempotent retry behavior;
- backend locality and root resolution;
- lifecycle and signal disposition rules;
- context-pack, stage-result, agenda, report, import, and export recovery
  surfaces.

## Non-Goals

Tests should not make OpenLoop responsible for behavior outside the CLI
boundary.

Do not add tests that expect the CLI to:

- call models or hosted services;
- generate prompts or provider configuration;
- decide semantic truth, root cause, fix quality, or closure correctness;
- create internal task, subtask, assignment, claim, lease, agent-run, or
  subagent-decomposition objects;
- plan implementation work for an external agent;
- merge active workbench histories during import;
- silently choose or switch a state backend.

Tests may use coding examples as fixture content, but the asserted core behavior
must stay project-type neutral.

## Test Layers

OpenLoop should use layered tests so each product risk is checked at the lowest
effective layer, then covered by a small number of higher-level contract flows.

The executable placement rules live in `tests/AGENTS.md`. This document explains
why those layers exist and what product risk each layer owns.

### Unit Tests

Unit tests protect pure rules that should fail loudly and locally.

Primary responsibilities:

- `id` and `key` validation;
- generated key shape and uniqueness helpers;
- fingerprint stability for idempotency;
- lifecycle graph and status transition rules;
- stage vocabulary;
- JSON response envelope construction;
- domain error construction;
- Zod schema acceptance and rejection boundaries.

Unit tests should not create workbenches, spawn the CLI, or depend on absolute
paths unless the unit owns path handling.

### Storage And App Integration Tests

Storage and app integration tests protect file-backed state semantics without
requiring command-line parsing.

Primary responsibilities:

- canonical JSON/JSONL read and write behavior;
- atomic projection writes;
- event append behavior;
- event/projection consistency checks;
- workbench locking and pending transaction handling;
- idempotency record replay and conflict detection;
- backend resolution after a project anchor is known;
- service behavior that spans multiple stores.

These tests should use temporary directories and direct module imports. They are
the right layer for most consistency, backend, and mutation-runner bugs.

### CLI Integration Tests

CLI integration tests protect the public command surface.

Primary responsibilities:

- argument parsing and required flags;
- exit status, stdout, and stderr behavior;
- human-readable output where it is part of the command contract;
- `--json` envelope shape, command metadata, workbench metadata, and stable
  error codes;
- root override behavior through `--root` and `OPENLOOP_ROOT`;
- command-specific read and mutation behavior through the published wrapper.

CLI integration tests should run `bin/openloop.js`. They should be grouped by
command area rather than added indefinitely to one omnibus file.

### End-To-End Tests

End-to-end tests protect complete agent journeys. They should be few, explicit,
and high value.

Primary responsibilities:

- zero-background recovery from a fresh or existing workbench;
- multi-command loop progress from signal to item to stage result;
- backend migration or portability journeys;
- validation-first recovery when state is unsafe;
- cold-start use of agenda, report, context pack, and suggested commands.

E2E tests should not be the default place for every flag, schema edge, or
storage invariant. If a failure can be proven with a unit or integration test,
prefer that lower layer and keep e2e focused on product journeys.

E2E tests must be safe to run in parallel. Each journey should create its own
temporary workspace. User-backend journeys must also create and pass their own
`OPENLOOP_HOME` so tests never share user-level state or depend on execution
order.

### Golden Contract Tests

Golden fixtures protect stable external JSON contracts. They are useful when an
agent or script may depend on the full representative shape of a response.

Use golden fixtures for:

- representative success envelopes;
- representative structured error envelopes;
- portable package manifests or summaries, when the format is stable enough;
- examples from product documentation that should remain executable contracts.

Golden tests must normalize nondeterministic fields such as ids, timestamps,
temporary paths, event ids, and generated project ids. They should include
focused assertions next to the fixture comparison so reviewers can see why the
fixture matters.

## CI Shape

CI should expose the same layers as local development so failures point to the
right owner:

- `typecheck` verifies TypeScript types without emitting build output;
- `lint` runs formatting checks and ESLint;
- `unit-integration` runs unit tests and CLI/app integration tests;
- `e2e` runs product-journey tests separately from lower-layer checks;
- package dry runs execute only after the verification jobs pass.

Integration and e2e jobs must build first because CLI tests execute the
published wrapper at `bin/openloop.js`, which imports from `dist/`.

## Product Contract Coverage Matrix

The following matrix maps product commitments to the preferred test layer.
Higher layers may add representative coverage, but the listed layer should own
the bulk of verification.

| Contract                                                 | Primary Layer                                  | Representative Checks                                                                                                             |
| -------------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| CLI has no implicit backend default                      | CLI integration                                | `init` without `--backend` fails with deterministic guidance.                                                                     |
| Workbench discovery is explicit and visible              | CLI integration                                | nested cwd discovery, `OPENLOOP_ROOT`, `--root` precedence, JSON workbench metadata.                                              |
| `workspace` and `user` backend locality is explicit      | CLI integration, app integration               | active state root differs correctly; `OPENLOOP_HOME` affects only user backend storage.                                           |
| Canonical state is JSON/JSONL                            | storage integration                            | projections and event log are written as inspectable JSON/JSONL.                                                                  |
| Mutations append audit events                            | storage/app integration, CLI integration       | each accepted mutation writes one event and returns event metadata.                                                               |
| Event and projection consistency is enforced             | storage integration                            | mismatched latest event ids and pending transactions are validation blockers.                                                     |
| Mutating selectors are exact `id` or `key` only          | unit, CLI integration                          | partial, fuzzy, or ambiguous selectors fail without mutation.                                                                     |
| Read commands support recovery-oriented lookup           | CLI integration, e2e                           | show/list/search return candidates, summaries, stable selectors, and suggested commands.                                          |
| Idempotency is caller-controlled retry safety            | unit, storage/app integration, CLI integration | identical key/fingerprint replays; same key with different fingerprint conflicts.                                                 |
| Signals preserve disposition lineage                     | app integration, CLI integration               | link, ignore, duplicate, and supersede record reasons and lineage events.                                                         |
| Closed items are frozen except reopen                    | app integration, CLI integration               | signal link, evidence, artifact, transition, and stage result mutations reject closed items.                                      |
| Lifecycle transitions follow the graph                   | unit, app integration, CLI integration         | allowed edges succeed with structural requirements; invalid edges fail deterministically.                                         |
| Stage results are generic claims, not semantic judgments | schema unit, CLI integration                   | shape and vocabulary are validated; project-specific details remain in extensions.                                                |
| Evidence and artifacts are first-class generic records   | schema unit, CLI integration                   | records attach to items, list/show independently, and appear in recovery surfaces.                                                |
| Agenda is a deterministic read model                     | app integration, CLI integration, e2e          | ordering, filters, validation issue precedence, and entry expansion are stable.                                                   |
| Context packs support zero-background handoff            | app integration, e2e                           | generated packs include metadata, lifecycle state, linked signals, evidence, latest result, and stable commands.                  |
| Validation reports actionable issue categories           | app integration, CLI integration               | structure, backend, schema, references, lifecycle, and consistency issues use stable codes.                                       |
| Import/export are backend-agnostic portability           | app integration, e2e                           | export excludes backend-local transient files; import dry-run catches conflicts; imported state recovers through normal commands. |
| Import replace is explicit whole-state restore           | app integration, CLI integration               | non-empty import fails without replace; replace does not merge or rewrite histories.                                              |
| JSON output is a versioned agent API                     | CLI integration, golden                        | success and failure envelopes contain stable `ok`, `data`/`error`, `meta`, and `warnings`.                                        |
| Core remains project-type neutral                        | schema unit, e2e review                        | required fields are generic; coding-specific detail appears only as fixture metadata or extensions.                               |

## Required E2E Journeys

The e2e suite should stay small enough that failures are meaningful. These
journeys should exist before broad command-specific coverage is considered
healthy.

Coding-project e2e fixtures may use CI runs, test output, PR review notes,
patches, security advisories, and release checks as realistic content. The
assertions should still protect OpenLoop's generic contracts: state transitions,
lineage, evidence references, JSON envelopes, agenda/report recovery, and
idempotency. The CLI must not be expected to understand code, decide whether a
patch is correct, or judge whether a test proves the fix.

Unless a scenario includes `init`, assume it starts from an initialized,
validated workbench.

### Fresh Agent Recovery

Flow:

```text
init -> status --json -> agenda list --json -> report open --json
```

Purpose:

- proves a zero-background agent can orient from stable read surfaces;
- proves initial counts, backend metadata, validation status, and suggested
  commands are usable without reading state files.

### Signal To Stage Result Loop

Flow:

```text
signal add -> item create --from-signal -> item transition -> stage prepare -> stage result submit -> agenda list -> report open
```

Purpose:

- proves the core loop path from input signal to recovery surfaces;
- verifies signal lineage, item lifecycle state, context pack rendering, latest
  stage result, and report visibility.

### Coding Regression To Resolved Item

This is the primary code-project e2e journey. It should model a realistic bug
loop from incoming signal to a closed item without asking OpenLoop to perform or
judge the code change.

Fixture story:

- a CI job or regression report says `npm test` started failing for a user
  profile endpoint;
- an external agent turns that signal into a loop item;
- the agent records failing command output as evidence;
- the agent records a diagnosis stage result;
- the actual code change happens outside OpenLoop and is recorded as an
  artifact reference, such as a patch path, commit id, or PR URL;
- the agent records passing test output as verification evidence;
- the agent closes the item with disposition `resolved`.

Flow:

```text
init --backend workspace
signal add ci-regression.json --idempotency-key ingest-ci-001 --json
agenda list --kind unprocessed_signal --json
item create --from-signal <signal-key> bug-item.json --idempotency-key create-bug-001 --json
item transition <item-key> --to diagnosing --reason "triaged from CI regression signal" --idempotency-key transition-diagnose-001 --json
evidence add <item-key> failing-test.json --idempotency-key evidence-fail-001 --json
stage prepare <item-key> --stage diagnosing --out context-pack.md
stage result submit <item-key> diagnosis-result.json --idempotency-key diagnosis-001 --json
item transition <item-key> --to fixing_or_codifying --reason "diagnosis result identified a code path to change" --idempotency-key transition-fix-001 --json
artifact add <item-key> patch-artifact.json --idempotency-key artifact-patch-001 --json
stage result submit <item-key> fix-result.json --idempotency-key fix-result-001 --json
item transition <item-key> --to verifying --reason "fix artifact recorded" --idempotency-key transition-verify-001 --json
evidence add <item-key> passing-test.json --idempotency-key evidence-pass-001 --json
stage result submit <item-key> verification-result.json --idempotency-key verify-001 --json
item close <item-key> --disposition resolved --reason "verification evidence recorded" --idempotency-key close-001 --json
signal show <signal-key> --json
item show <item-key> --json
agenda list --json
report open --json
validate --check all --json
```

Required assertions:

- every mutation response includes the expected `meta.command`, resolved
  workbench metadata, and event metadata;
- the signal disposition becomes `linked` and retains the original CI source and
  dedupe key;
- the item keeps stable `id` and `key` selectors throughout the journey;
- evidence and artifact records are independently listable and visible from
  item recovery surfaces;
- the context pack includes the linked signal, failing evidence, current stage,
  and suggested stable follow-up commands;
- stage results preserve generic outcomes and project-specific code details only
  under evidence, artifacts, metadata, or extensions;
- after close, the item is no longer returned as open work, and agenda/report
  reflect that there is no remaining unprocessed signal for the closed loop;
- `validate --check all --json` reports a valid workbench.

This scenario should not assert that the patch is semantically correct. It only
asserts that the external agent's code-project evidence and claims are stored,
linked, surfaced, and closed through the generic OpenLoop workflow.

### Coding Regression With Institutionalization

Some code loops should not stop at verification. This journey exercises the
longer lifecycle when the project records a durable regression guard before
moving to monitoring or closure.

Fixture story:

- a production error signal becomes a loop item;
- diagnosis identifies a missing regression test;
- the fix adds both code and a regression test;
- institutionalization records a durable guard, such as a new test fixture,
  lint rule, runbook, or CI check;
- monitoring evidence records that the guard ran after the fix;
- the item is closed only after those records are attached.

Flow:

```text
signal add prod-error.json --idempotency-key ingest-prod-001 --json
item create --from-signal <signal-key> reliability-item.json --idempotency-key create-reliability-001 --json
item transition <item-key> --to diagnosing --reason "triaged from production error signal" --json
evidence add <item-key> prod-log-sample.json --idempotency-key evidence-log-001 --json
stage result submit <item-key> diagnosis-result.json --idempotency-key diagnosis-002 --json
item transition <item-key> --to fixing_or_codifying --reason "diagnosis result recommends code and regression guard" --json
artifact add <item-key> fix-pr.json --idempotency-key artifact-pr-001 --json
stage result submit <item-key> fix-result.json --idempotency-key fix-result-002 --json
item transition <item-key> --to verifying --reason "fix artifact recorded" --json
evidence add <item-key> regression-suite-pass.json --idempotency-key evidence-regression-001 --json
stage result submit <item-key> verification-result.json --idempotency-key verify-002 --json
item transition <item-key> --to institutionalizing --reason "verification result recommends durable guard" --json
artifact add <item-key> guard-artifact.json --idempotency-key artifact-guard-001 --json
stage result submit <item-key> institutionalizing-result.json --idempotency-key institutionalize-001 --json
item transition <item-key> --to monitoring --reason "guard recorded" --json
evidence add <item-key> monitor-pass.json --idempotency-key evidence-monitor-001 --json
stage result submit <item-key> monitoring-result.json --idempotency-key monitoring-001 --json
item close <item-key> --disposition resolved --reason "monitoring evidence recorded" --json
report open --json
validate --check all --json
```

Required assertions:

- lifecycle transitions follow the graph through `fixing_or_codifying`,
  `verifying`, `institutionalizing`, and `monitoring`;
- each transition has a reason and is backed by the expected structural record;
- institutionalization and monitoring records are stored as generic artifacts or
  evidence, not as coding-specific core fields;
- report and agenda surfaces make the final closed state recoverable without
  reading prior chat history.

### Code Review Feedback To Done

This journey models a smaller code-project loop where the signal is not a
failing test but review feedback.

Fixture story:

- a PR review comment says an exported JSON field was accidentally renamed;
- the agent creates an item from the review signal;
- evidence records the review note and the compatibility expectation;
- artifact records the follow-up patch or PR update;
- verification evidence records a compatibility test or golden contract check;
- the item closes as `resolved`.

Flow:

```text
signal add pr-review-comment.json --idempotency-key ingest-review-001 --json
item create --from-signal <signal-key> contract-item.json --idempotency-key create-contract-001 --json
item transition <item-key> --to diagnosing --reason "triaged from PR review signal" --json
evidence add <item-key> review-note.json --idempotency-key evidence-review-001 --json
stage result submit <item-key> diagnosis-result.json --idempotency-key diagnosis-review-001 --json
item transition <item-key> --to fixing_or_codifying --reason "review evidence identifies a compatibility change" --json
artifact add <item-key> compatibility-patch.json --idempotency-key artifact-compat-001 --json
stage result submit <item-key> fix-result.json --idempotency-key fix-review-001 --json
item transition <item-key> --to verifying --reason "compatibility patch recorded" --json
evidence add <item-key> golden-contract-pass.json --idempotency-key evidence-golden-001 --json
stage result submit <item-key> verification-result.json --idempotency-key verify-review-001 --json
item close <item-key> --disposition resolved --reason "contract verification recorded" --json
```

Required assertions:

- source-specific review details stay in signal source, evidence metadata, or
  extensions;
- `item show` and `report open` expose enough summary, evidence, artifact, and
  latest-result context for a later agent to understand why the item was closed;
- no command requires a GitHub, CI, or code-host integration to be available.

### Dependency Advisory To Closed Item

This journey exercises a code-project maintenance loop while keeping OpenLoop
project-type neutral.

Fixture story:

- a dependency scanner emits a security advisory signal;
- the item tracks the upgrade;
- artifact records the dependency update, such as a lockfile diff or PR URL;
- evidence records install, test, and scanner output;
- the item closes as `resolved` or `accepted_risk` depending on the external
  agent's recorded decision.

Flow:

```text
signal add dependency-advisory.json --idempotency-key ingest-advisory-001 --json
item create --from-signal <signal-key> dependency-item.json --idempotency-key create-advisory-001 --json
item transition <item-key> --to diagnosing --reason "triaged from dependency advisory signal" --json
evidence add <item-key> advisory-scan.json --idempotency-key evidence-scan-001 --json
stage result submit <item-key> diagnosis-result.json --idempotency-key diagnosis-advisory-001 --json
item transition <item-key> --to fixing_or_codifying --reason "scanner evidence identifies dependency update" --json
artifact add <item-key> dependency-update.json --idempotency-key artifact-dependency-001 --json
stage result submit <item-key> fix-result.json --idempotency-key fix-advisory-001 --json
item transition <item-key> --to verifying --reason "dependency update recorded" --json
evidence add <item-key> scanner-clean.json --idempotency-key evidence-clean-001 --json
stage result submit <item-key> verification-result.json --idempotency-key verify-advisory-001 --json
item close <item-key> --disposition resolved --reason "scanner and test evidence recorded" --json
```

Required assertions:

- scanner and package-manager details are optional metadata, not required core
  schema;
- close disposition is explicit and does not imply the CLI judged security risk;
- repeated advisory ingest with the same idempotency key replays, while a
  conflicting retry fails deterministically.

### Closed Regression Recurrence

This journey protects the recurrence rule for code projects: a new failure that
resembles a closed item must not silently mutate the closed item.

Fixture story:

- a regression item was previously closed as resolved from verifying or
  monitoring;
- a later CI signal has a similar source or dedupe key;
- linking the new signal directly to the closed item fails;
- the external agent reopens the item with a recurrence reason or creates a new
  item;
- after reopen, the signal can be linked and the loop can be driven back to a
  resolved close with new evidence.

Flow:

```text
signal add recurring-ci-failure.json --idempotency-key ingest-recur-001 --json
signal link <new-signal-key> --item <closed-item-key> --reason "possible recurrence" --json
item reopen <closed-item-key> --reason "new CI signal indicates recurrence" --idempotency-key reopen-recur-001 --json
signal link <new-signal-key> --item <item-key> --reason "tracking recurrence after explicit reopen" --idempotency-key link-recur-001 --json
item transition <item-key> --to diagnosing --reason "monitoring recurrence needs diagnosis" --json
evidence add <item-key> recurrence-fail.json --idempotency-key evidence-recur-fail-001 --json
stage result submit <item-key> recurrence-diagnosis.json --idempotency-key diagnosis-recur-001 --json
item transition <item-key> --to fixing_or_codifying --reason "recurrence diagnosis recorded" --json
artifact add <item-key> recurrence-fix.json --idempotency-key artifact-recur-fix-001 --json
stage result submit <item-key> recurrence-fix-result.json --idempotency-key fix-recur-001 --json
item transition <item-key> --to verifying --reason "recurrence fix recorded" --json
evidence add <item-key> recurrence-pass.json --idempotency-key evidence-recur-pass-001 --json
stage result submit <item-key> recurrence-verification.json --idempotency-key verify-recur-001 --json
item close <item-key> --disposition resolved --reason "recurrence verification recorded" --json
```

Required assertions:

- the attempted direct link to a closed item fails without mutating projections;
- the explicit reopen appends an audit event and preserves prior lineage;
- the new signal's disposition changes only after the successful post-reopen
  link;
- the final item recovery surface shows both the original and recurrence
  evidence histories.

### Idempotent Automation Retry

Flow:

```text
mutation with idempotency key -> identical retry -> conflicting retry
```

Purpose:

- proves automation can retry safely;
- verifies replay metadata and conflict error shape through the public CLI.

### Backend Locality And Root Drift

Flow:

```text
workspace init -> nested status -> user init with OPENLOOP_HOME -> root override status
```

Purpose:

- proves agents can detect which active state root they are using;
- protects `--root` precedence and `OPENLOOP_HOME` scoping.

### Portable Handoff

Flow:

```text
create representative state -> export -> import into empty destination -> status -> agenda -> report
```

Purpose:

- proves exported checkpoints are reviewable handoff artifacts;
- verifies import does not depend on the source backend;
- verifies recovered state works through normal read commands.

### Unsafe State Recovery

Flow:

```text
create state -> introduce deterministic consistency issue -> validate -> agenda list
```

Purpose:

- proves validation blockers are surfaced before normal agenda work;
- verifies mutation should fail closed when state is unsafe.

## Current Product Case Alignment

This section is the standing product-side review of the executable cases. It
should be updated when product commitments move between "representative
coverage" and "must have a dedicated journey."

| Product commitment                                   | Current executable coverage                                                                                                                                                                            | Status and next action                                                                                                  |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Explicit backend choice and visible locality         | `tests/integration/cli/workbench.test.ts`, `tests/integration/cli/backend.test.ts`, `tests/e2e/backend-locality.test.ts`, storage backend/discovery unit tests                                         | Covered. Keep cross-platform CI because path resolution and user backend storage are platform-sensitive.                |
| Zero-background recovery surfaces                    | `tests/integration/cli/workbench.test.ts`, `tests/integration/cli/agenda.test.ts`, `tests/integration/cli/report.test.ts`, `tests/e2e/coding-regression.test.ts`, `tests/e2e/portable-handoff.test.ts` | Representative. Add a tiny dedicated fresh-agent e2e only if cold-start regressions become common.                      |
| Signal lineage and disposition                       | `tests/integration/cli/signal.test.ts`, `tests/integration/cli/item.test.ts`, `tests/e2e/coding-regression.test.ts`                                                                                    | Covered through CLI contracts and the primary code-project journey.                                                     |
| Lifecycle/status graph and closed-item freeze        | lifecycle unit tests, `tests/integration/cli/item.test.ts`, `tests/integration/cli/signal.test.ts`, `tests/integration/cli/stage.test.ts`                                                              | Covered. Future structural lifecycle preconditions belong in app/storage integration before e2e.                        |
| Generic evidence, artifacts, and stage results       | `tests/integration/cli/support-records.test.ts`, `tests/integration/cli/stage.test.ts`, `tests/e2e/coding-regression.test.ts`, stage result schema unit tests                                          | Covered while preserving project-type neutrality.                                                                       |
| Agenda as deterministic read model                   | `tests/integration/cli/agenda.test.ts`, `tests/e2e/validation-first-recovery.test.ts`, `tests/e2e/portable-handoff.test.ts`                                                                            | Covered at CLI/e2e. Add lower-layer app tests if agenda ordering logic grows.                                           |
| Import/export portability, not merge                 | `tests/integration/cli/portable.test.ts`, `tests/e2e/portable-handoff.test.ts`                                                                                                                         | Covered for current import behavior. `import --replace` remains later scope until implemented.                          |
| Idempotent automation retry                          | fingerprint unit tests plus idempotency cases in signal, item, portable, backend, and e2e parallel isolation tests                                                                                     | Covered. Deeper mutation-runner idempotency belongs in storage/app integration.                                         |
| JSON API contract                                    | response unit tests, golden fixtures in `tests/fixtures/golden/`, representative CLI integration tests                                                                                                 | Covered. Add golden fixtures only for stable external shapes, not every response.                                       |
| Validation-first safety                              | `tests/integration/cli/workbench.test.ts`, `tests/integration/cli/agenda.test.ts`, `tests/e2e/validation-first-recovery.test.ts`                                                                       | Covered for current structure/backend issues. More consistency corruption cases belong in app/storage integration.      |
| Atomic writes, locking, event/projection consistency | CLI integration event assertions and validation checks                                                                                                                                                 | Partially covered. This is the main remaining lower-layer gap; add storage/app integration tests before broadening e2e. |
| Project-type neutrality and no CLI intelligence      | schema unit tests, code-project e2e assertions that keep code details in metadata/evidence/artifacts/extensions                                                                                        | Covered by review and representative tests. Do not add tests that expect semantic diagnosis or patch judgment.          |

The current e2e suite intentionally covers representative journeys rather than
every story listed above:

- `coding-regression.test.ts` covers the primary code-project regression loop
  from signal through close and recovery surfaces.
- `backend-locality.test.ts` covers root drift and user backend locality.
- `portable-handoff.test.ts` covers export/import handoff and post-import
  recovery.
- `validation-first-recovery.test.ts` covers unsafe-state recovery precedence.
- `parallel-isolation.test.ts` covers execution isolation for concurrent
  user-backend journeys.

The longer code-project stories, such as institutionalization, review feedback,
dependency advisories, recurrence, and idempotent retry, should become dedicated
e2e journeys only when they protect behavior that cannot be proven at a lower
layer. Until then, keep them as product-shaped scenarios in this document and
cover their structural rules with unit, app/storage, and CLI integration tests.

## Current Test Structure

CLI integration coverage is now split under `tests/integration/cli/` by command
or product surface:

- workbench/backend/root/validation basics;
- signal lifecycle and disposition;
- item creation, linkage, and lifecycle;
- support records for evidence and artifacts;
- agenda recovery views;
- portable export/import;
- report summaries;
- stage prepare and stage result flows.

This structure should remain the baseline. New tests should not recreate a
single omnibus integration suite. The goal is to make future changes reviewable
by product risk: a lifecycle rule change should mostly touch lifecycle unit/app
tests; a JSON envelope change should mostly touch CLI and golden tests; a
portability change should touch import/export app tests plus one e2e journey.

## Migration Plan

The first migration increment is complete: shared helpers exist, core domain
and storage unit tests are present, representative e2e journeys exist, and CLI
integration cases are split by command area.

Remaining work should happen in reviewable increments:

1. Add storage/app integration tests for mutation runner behavior, event log,
   projections, idempotency, backend resolution, and validation.
2. Add focused edge cases where CLI command areas have known consistency risk.
3. Keep high-value e2e journeys few and product-shaped.
4. Keep golden fixtures limited to stable JSON contracts and review fixture
   updates as product API changes.

During future migration, avoid mechanical moves that obscure behavior changes.
If a test move and a behavior fix are both needed, prefer separate commits or
separate review stages.

## Definition Of Done For New Behavior

For any non-trivial command, schema, backend, lifecycle, or recovery-surface
change, the implementation is not complete until the author has answered:

- Which product contract changed or is being protected?
- What is the lowest effective test layer for the core behavior?
- Does the public CLI or JSON API need representative integration coverage?
- Does this affect a required e2e journey?
- Does this intentionally change a golden contract fixture?
- Does this preserve OpenLoop's CLI boundary and project-type neutrality?

The answer may be "no new e2e test needed" or "no golden fixture needed", but it
should be an explicit choice rather than an accident.

## Relationship To `tests/AGENTS.md`

This document is the product-level testing design. It explains testing goals,
risk ownership, and migration strategy.

`tests/AGENTS.md` is the local execution guide for contributors and agents
working under `tests/`. It should stay concise and operational: where to place
tests, how to use fixtures, and what checks to run.

If these documents drift, update the product design first, then reflect the
operational consequences in `tests/AGENTS.md`.
