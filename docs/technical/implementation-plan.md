# OpenLoop Technical Implementation Plan

Status: proposed
Date: 2026-06-12

This document translates the product design in `docs/product/` into an
implementation plan for the first open-source CLI. Product semantics remain in
`docs/product/`; this file describes engineering structure, runtime choices,
release shape, and staged implementation.

## Acceptance Criteria

- The first implementation is a public, installable CLI with binary name
  `openloop`.
- The project is implemented in TypeScript and distributed through npm.
- The codebase is structured for open-source maintenance: clear module
  boundaries, tests, build scripts, release metadata, and low dependency risk.
- The implementation preserves OpenLoop product boundaries: deterministic state
  kernel, no model calls, no prompt logic, no hidden semantic decisions, and no
  internal task or subagent objects.
- The first coding slice can produce a working file-backed workbench with
  `init`, `status`, `validate`, basic `signal`, basic `item`, append-only
  events, JSON response envelopes, and idempotent mutation support.
- Later backend and command areas are left with deliberate extension points
  instead of being implemented prematurely.

## Non-Goals

- No server, UI, hosted service, network dependency, or model provider setup.
- No implementation of `user`, `git`, custom backend, sync, import/export, or
  advanced reports in the first coding slice.
- No semantic dedupe, semantic priority, root-cause analysis, fix planning, or
  automatic lifecycle decisions.
- No plugin system in the first release. Package structure should not block one
  later, but the v0 code should stay small.
- No binary packaging requirement for v0. npm distribution is the initial
  public install path.

## Runtime And Distribution Decision

Use TypeScript compiled to JavaScript and publish as an npm package.

Recommended package shape:

```json
{
  "name": "@lijingda/openloop",
  "version": "<release-version>",
  "type": "module",
  "bin": {
    "openloop": "./bin/openloop.js"
  },
  "files": ["bin", "dist", "README.md", "LICENSE"],
  "publishConfig": {
    "access": "public"
  },
  "engines": {
    "node": ">=20.19.0"
  }
}
```

The concrete package version lives in the root `package.json` and is the release
source of truth.

Rationale:

- OpenLoop is JSON/schema-heavy, which fits TypeScript well.
- npm installation gives a low-friction developer and agent path:
  `npm install -g @lijingda/openloop@latest`,
  `npm exec --package @lijingda/openloop@latest -- openloop`, or package-manager
  wrappers.
- A JS package can expose the `openloop` command through `package.json#bin`,
  with a normal `#!/usr/bin/env node` entrypoint.
- Publishing under the repository owner's npm scope aligns the package with the
  GitHub repository while keeping the binary name short.
- A small `bin/openloop.js` wrapper gives the published binary a stable
  executable entrypoint while compiled code can move inside `dist/`.
- The first implementation can stay cross-platform without native addons.
- A future standalone binary can be added later if installation friction becomes
  a material adoption problem.

This does not mean all modern CLIs should be TypeScript. Go and Rust remain good
choices for single-binary infrastructure tools. For OpenLoop's first public
version, TypeScript plus npm is the pragmatic default because install friction,
schema work, JSON output, and contribution ergonomics matter more than a static
binary.

Target Node `>=20.19.0` for early adoption unless a required dependency forces a
higher floor. If the chosen command parser or bundler requires Node 22.12+, pin
a compatible dependency major or explicitly revise the engine requirement before
the first npm release.

## Dependency Posture

Keep runtime dependencies small and boring:

- `commander`: command and flag parsing.
- `zod`: input and projection schema validation.
- `ulid`: sortable, readable object ids with product-style prefixes.

Avoid runtime dependencies for core file-state behavior where Node is enough:

- Use `node:fs/promises` and `node:path` for file IO.
- Use atomic `open(..., "wx")` style lock creation for the workbench lock.
- Use write-temp-then-rename for atomic projection writes.
- Use `node:crypto` for request fingerprints and checksums.

Development dependencies:

- `typescript` for compilation.
- `vitest` for unit and CLI integration tests.
- `tsx` for local development helpers when running TypeScript before build.
- `eslint`, `typescript-eslint`, and `prettier` after the first skeleton is in
  place.

Dependency budget for v0: keep direct runtime dependencies at three unless a
new dependency removes substantial implementation risk.

## Repository Structure

Initial source layout:

```text
bin/
  openloop.js
  dev.js
src/
  cli.ts
  commands/
    init.ts
    status.ts
    validate.ts
    signal.ts
    item.ts
  app/
    command_context.ts
    init_workbench.ts
    status_workbench.ts
    validate_workbench.ts
    signal_service.ts
    item_service.ts
    mutation_runner.ts
  domain/
    ids.ts
    time.ts
    errors.ts
    response.ts
    selectors.ts
    lifecycle.ts
    schemas/
      artifact.ts
      event.ts
      evidence.ts
      item.ts
      signal.ts
      stage_result.ts
      workbench.ts
  storage/
    backend.ts
    workspace_backend.ts
    discovery.ts
    paths.ts
    lock.ts
    atomic_write.ts
    event_log.ts
    projections.ts
    idempotency.ts
    transactions.ts
  presentation/
    json_output.ts
    human_output.ts
  io/
    input_file.ts
    json_file.ts
tests/
  integration/
  unit/
  fixtures/
docs/
  product/
  technical/
```

The current empty `openloop/` directory should not become the source root. Use
`src/` for TypeScript source and keep the package root conventional for npm.

`bin/openloop.js` should stay tiny:

```js
#!/usr/bin/env node

import { runCli } from "../dist/cli.js";

runCli();
```

The wrapper is part of the public package contract. The internal compiled entry
can move from `dist/cli.js` to another file later as long as the wrapper keeps
working.

## GitHub CLI Structure Benchmark

This plan was checked against public GitHub repositories on 2026-06-12:

- `Fission-AI/OpenSpec`: TypeScript/npm, single package, `bin/openspec.js`,
  `src/cli`, `src/commands`, `src/core`, `src/utils`, `test/cli-e2e`, bundled
  schemas/assets, Changesets release flow.
- `github/spec-kit`: Python CLI, `src/specify_cli`, bundled templates,
  integrations, workflows, tests, and a package entrypoint through
  `project.scripts`.
- `google-gemini/gemini-cli`: npm workspaces, `packages/cli` plus
  `packages/core`, rich terminal UI, integration/eval/perf tests, bundled
  binary flow.
- `vercel/vercel`: large npm monorepo with `packages/cli`, many sibling
  packages, `bin` aliases, Vitest integration tests, binary build scripts, and
  Changesets.
- `withastro/astro`: npm monorepo with `packages/astro`, `bin/astro.mjs`,
  `src/cli` separated from `src/core`, and separate unit/integration/e2e/type
  tests.
- `prisma/prisma`: large npm monorepo, `packages/cli`, generated build output,
  runtime assets, preinstall/publish scripts, and engine packages.
- `supabase/cli`: Go CLI plus platform-specific npm packages for binary
  distribution.

Observed patterns to adopt now:

- Keep a stable `bin/` wrapper instead of pointing `package.json#bin` directly
  at a deep compiled file.
- Keep command registration near the CLI entrypoint, but push actual behavior
  into services/core modules.
- Keep tests oriented around public CLI behavior; include e2e/integration tests
  with temporary project directories.
- Keep release/package contents explicit through `files`, `npm pack --dry-run`,
  and CI.
- Keep generated or bundled assets explicit if they become part of the runtime
  contract.

Observed patterns to defer:

- Do not start with npm workspaces or a `packages/cli` monorepo. Gemini, Vercel,
  Astro, and Prisma need that because they ship multiple packages, runtimes, UI,
  or framework integrations. OpenLoop v0 is a single deterministic state CLI.
- Do not add telemetry, postinstall behavior, auto-update checks, or interactive
  dashboards in v0. OpenLoop's agent-facing contract favors deterministic,
  non-interactive behavior.
- Do not add a standalone binary packaging flow until npm installation proves
  insufficient.
- Do not add extension catalogs or agent-tool integrations before the core state
  protocol is stable.

Resulting judgment: OpenLoop should start as a single npm package with internal
layers (`commands`, `app`, `domain`, `storage`, `presentation`) rather than a
monorepo. This is slightly more layered than OpenSpec's current `core/utils`
shape, but that is appropriate because OpenLoop's hard problem is state
correctness, not template distribution. A future split into `packages/cli` and
`packages/core` should wait until another published package, SDK, or embedded
library needs the core.

## Layering Rules

Commands are adapters:

- Parse argv and flags.
- Build a typed command request.
- Call an application service.
- Render JSON or human output.

Application services own use cases:

- Resolve workbench context.
- Coordinate validation, storage reads, and mutations.
- Return domain-shaped results.
- Never perform model calls or semantic interpretation.

Domain modules are pure where practical:

- Validate schemas and enum vocabularies.
- Generate ids and keys.
- Resolve exact selectors and read-only fuzzy candidates.
- Validate lifecycle transitions structurally.
- Build JSON response envelopes and error objects.

Storage modules own file-state mechanics:

- Discover `.openloop/` anchors.
- Resolve active state roots through a backend interface.
- Acquire and release locks.
- Perform atomic writes and event appends.
- Maintain idempotency records.
- Detect pending transactions and consistency issues.

Presentation modules own output:

- Human output can evolve.
- JSON output must follow `docs/product/json-api.md` and be covered by tests.

## Backend Interface

Define a backend interface in v0 even though only `workspace` is implemented:

```ts
export interface StateBackend {
  readonly type: "workspace" | "user" | "git" | "custom";
  resolveStateRoot(anchor: OpenLoopAnchor): Promise<ResolvedStateRoot>;
  validate?(context: BackendValidationContext): Promise<BackendIssue[]>;
}
```

The `workspace` backend resolves active state to:

```text
<project-root>/.openloop/state/
```

The anchor remains:

```text
<project-root>/.openloop/
```

`openloop init --backend workspace` creates:

```text
.openloop/
  project.json
  config.json
  exports/
  state/
    events.jsonl
    signals/
    items/
    evidence/
    artifacts/
    stage-results/
    context-packs/
    reports/
    transactions/
    idempotency/
```

`config.json` must always include the explicit backend type. Commands must fail
with `backend_error` or `unsupported_backend` if backend configuration is
missing or unknown.

## Core Data Files

`project.json`:

```json
{
  "schema_version": 1,
  "id": "proj_...",
  "name": "openloop",
  "created_at": "2026-06-12T00:00:00.000Z"
}
```

`config.json`:

```json
{
  "schema_version": 1,
  "backend": {
    "type": "workspace"
  }
}
```

`events.jsonl` contains one JSON event per accepted mutation. Events are append
only and include:

- `id`
- `kind`
- `created_at`
- `object_type`
- `object_id`
- `object_key`
- `summary`
- `before`
- `after`
- `idempotency_key`
- `request_fingerprint`

Projection files live under object directories, for example:

```text
signals/sig_....json
items/item_....json
```

Each projection should include:

- schema version;
- object identity and recall fields;
- current object state;
- `created_at` and `updated_at`;
- `last_event_id`;
- `revision`.

## Mutation Runner

All mutating commands should go through one `mutation_runner` path:

1. Resolve workbench anchor and active state root.
2. Acquire the workbench lock.
3. Check for pending transactions or blocking consistency issues.
4. Normalize the request and compute a request fingerprint.
5. If an idempotency key is present, inspect the idempotency record:
   - same fingerprint: return the stored response as replay;
   - different fingerprint: fail with `idempotency_conflict`.
6. Resolve selectors and validate command-specific preconditions.
7. Build updated projection files and an append-only event.
8. Write a pending transaction record.
9. Write projections via temp-file-and-rename.
10. Append the event to `events.jsonl`.
11. Write the idempotency record, if needed.
12. Commit or remove the transaction record.
13. Release the lock.

This keeps locking, idempotency, event/projection consistency, and JSON response
metadata uniform across commands.

## Selector Strategy

For v0, exact selectors can scan projection directories by `id` and `key`. Avoid
introducing index files until the scan cost is real.

Mutating selectors:

- Accept only exact `id` or exact `key`.
- Fail with `unknown_selector` if no stable match exists.
- Fail with `ambiguous_selector` only if state is already invalid.

Read-only fuzzy selectors can come later. The first implementation should favor
exact selectors and candidate-rich list/show responses.

## JSON Response Contract

Every `--json` command returns the envelope from `docs/product/json-api.md`.

Implementation shape:

```ts
type JsonSuccess<T> = {
  ok: true;
  data: T;
  meta: ResponseMeta;
  warnings: Warning[];
};

type JsonFailure = {
  ok: false;
  error: OpenLoopError;
  meta: Partial<ResponseMeta>;
  warnings: Warning[];
};
```

The command layer should not hand-craft JSON envelopes. Use a shared response
builder so fields such as `schema_version`, `command`, `workbench`,
`event_id`, `idempotency_key`, and `idempotent_replay` stay consistent.

## First Coding Slice

Stage 0: project skeleton

- `package.json`, `package-lock.json`, `tsconfig.json`.
- `bin/openloop.js` published binary wrapper.
- `src/cli.ts` with `openloop --help` and version.
- build script: `npm run build`.
- test script: `npm test`.
- typecheck script: `npm run typecheck`.
- local dev script: `node dist/cli.js` after build and `bin/dev.js` for source
  execution.

Stage 1: workbench

- `openloop init --backend workspace`.
- `openloop status --json`.
- `openloop validate --check all --json`.
- Workbench discovery with `--root` and `OPENLOOP_ROOT`.
- Required backend configuration.
- JSON envelope and stable error codes.

Stage 2: signals and items

- `openloop signal add --file signal.json`.
- `openloop signal list --disposition unprocessed --json`.
- `openloop signal show <id-or-key> --json`.
- `openloop item create --file item.json`.
- `openloop item create --from-signal <id-or-key> --file item.json`.
- `openloop item list --open --json`.
- `openloop item show <id-or-key> --json`.
- Append events for every mutation.
- Idempotency key replay and conflict behavior.

Stage 3: lifecycle minimum

- `openloop item transition`.
- `openloop item block`.
- `openloop item close`.
- `openloop item reopen`.
- Structural lifecycle checks from `docs/product/lifecycle.md`.

Stage 4: recovery surfaces

- Basic `openloop agenda list --json`.
- `openloop report open --json`.
- Context-pack generation for one item and stage.
- Stage-result submission and latest stage-result show.

Stage 5: evidence and artifact references

- `openloop evidence add <item-id-or-key> --file evidence.json`.
- `openloop evidence list <item-id-or-key> --json`.
- `openloop evidence show <evidence-id-or-key> --json`.
- `openloop artifact add <item-id-or-key> --file artifact.json`.
- `openloop artifact list <item-id-or-key> --json`.
- `openloop artifact show <artifact-id-or-key> --json`.
- Evidence and artifact additions append events and use the shared mutation
  runner, idempotency records, workbench lock, and projection writes.
- Evidence and artifact projections are generic JSON records attached to one
  loop item. They preserve caller-provided reference, checksum, metadata, and
  extension data without judging whether the evidence proves a claim.
- `item show`, context packs, validation, and recovery reports read these
  records so zero-background agents can inspect durable support material.

Stage 5 non-goals:

- Do not copy or manage binary artifact payloads. Store references only.
- Do not add evidence sufficiency, semantic verification, scoring, or
  project-type-specific fields.
- Do not implement import/export, `user` backend, `git` backend, sync, custom
  backend, dashboards, model/provider logic, or prompt templates.

Stage 6: signal disposition workflow

- `openloop signal link <signal-id-or-key> --item <item-id-or-key> --reason
<reason>`.
- `openloop signal ignore <signal-id-or-key> --reason <reason>`.
- `openloop signal mark-duplicate <signal-id-or-key> --of
<signal-id-or-key> --reason <reason>`.
- `openloop signal supersede <signal-id-or-key> --by
<signal-or-item-id-or-key> --reason <reason>`.
- All signal disposition mutations append events and use the shared mutation
  runner, idempotency records, workbench lock, and projection writes.
- Signal disposition mutations require explicit reasons and exact stable
  selectors. They must not fuzzy-match or infer semantic relationships.
- `signal link` updates both sides of the relationship: the signal's
  `linked_item_ids` and the item's `linked_signal_ids`.
- `signal link` must reject closed items with a deterministic `status_conflict`
  and recovery guidance to reopen the item or create a new item first.
- Duplicate and supersede mutations should preserve structural lineage in the
  signal projection, not only in the event log. A minimum projection extension
  can include the latest disposition reason, the disposition event id, and a
  stable duplicate/superseded reference where applicable.
- `signal show --json` should return recovery-oriented disposition state and
  disposition events derived from stored projections and the append-only event
  log.
- `agenda list --json`, `status --json`, and `report open --json` should treat
  only `unprocessed` signals as unprocessed work.
- `validate --check references` should verify signal/item bidirectional links
  and duplicate/supersede references where they are present.

Stage 6 non-goals:

- Do not implement semantic dedupe, semantic supersede, or automatic signal
  disposition.
- Do not add active-history merge, new backends, sync, dashboards,
  model/provider logic, prompt templates, or task/subagent objects.
- Do not require idempotency keys for every mutation. Idempotency remains a
  caller-controlled retry affordance.
- Do not silently link recurrence signals to closed items. Closed recurrence
  still requires explicit `item reopen` or a new item.

Stage 7: agenda show recovery expansion

- `openloop agenda show <agenda-entry-id> --json`.
- `agenda show` is read-only and reuses deterministic agenda entries generated
  by `agenda list`; it must not introduce agenda projection files, agenda task
  objects, claim or lease state, or append events.
- Support the current implemented agenda kinds: `validation_blocker`,
  `unprocessed_signal`, `monitoring_recurrence`, `blocked_item`,
  `stage_ready`, `stale_item`, `stage_work`, and background `open_item`.
- `agenda list` defaults to actionable entries. Background `open_item` entries
  require `--include-background` or an explicit `--kind open_item` filter.
- Unknown or stale agenda ids fail with `unknown_selector` and may include
  current candidate agenda entries for recovery.
- The JSON response includes the selected `entry`, `object_summary`,
  `blocking_reasons`, `referenced_state`, and `suggested_commands`.
- `validation_blocker` entries expand validation issue details and the affected
  workbench path or object reference when available.
- `unprocessed_signal` entries expand signal summary, disposition, source,
  dedupe metadata, linked items, and safe signal or item follow-up commands.
- `blocked_item` entries expand item summary, blockers, linked signals, latest
  stage result, and evidence or artifact counts.
- `monitoring_recurrence` entries expand item summary and the new linked
  recurrence signals that can drive a post-monitoring transition.
- `stage_ready` entries expand item summary, latest stage result, action
  recommendation, and safe follow-up commands.
- `stale_item` entries expand item summary and the stale activity threshold.
- `stage_work` entries expand item summary, linked signals, blockers, evidence
  or artifact counts, latest stage result, and the matching `stage prepare`
  command.
- Background `open_item` entries expand item summary and current state for
  inventory-style recovery without marking the entry actionable.
- Root discovery and JSON envelope behavior match other workbench read commands.

Stage 7 non-goals:

- Do not implement agenda claim, lease, assignment, task, subagent, or
  execution-decomposition objects.
- Do not add semantic priority, planning, model/provider, prompt, or automatic
  strategy selection.
- Do not add agenda projection files, persisted agenda ids, or agenda mutation
  events.
- Do not fuzzy-match agenda entries. `<agenda-entry-id>` must exactly match a
  current deterministic entry id.
- Do not implement import/export, new backends, sync, active-history merge,
  dashboards, or UI.

Stage 8: portable import/export v0

- `openloop export --out <path> --json`.
- `openloop import --file <path> --dry-run --json`.
- `openloop import --file <path> --json`.
- Stage 8 only targets the currently implemented `workspace` backend, but the
  package format must be backend-agnostic so later `user`, `git`, and custom
  backends do not require a different export format.
- Export writes an inspectable JSONL package, not an opaque archive. The first
  line is a manifest record with export format version, generated time, source
  project identity, source backend metadata, schema versions, and record counts.
- Export package records include project/config checkpoint records, `events.jsonl`
  entries, current projection files for signals, items, evidence, artifacts,
  stage results, generated context-pack metadata or files that are already in
  state, report metadata or files that are already in state, and idempotency
  records required to preserve retry behavior.
- Export must omit backend-local locks, pending transactions, temporary files,
  caches, machine-local backend materialization metadata, and unmanaged binary
  artifact payloads.
- Export should run `validate --check all` first and include validation summary
  in the JSON response. Export may proceed with warnings for non-blocking
  validation issues, but schema or consistency errors should fail unless a
  future explicit unsafe export mode is designed.
- Import dry-run parses the full package, validates manifest compatibility,
  validates every object schema, checks event/projection consistency, checks
  project identity, computes destination conflicts, and reports the exact import
  plan without writing active state.
- Import without `--dry-run` writes into the currently configured backend only.
  It must not silently change backend configuration or initialize an implicit
  backend.
- Initial import posture is conservative: import is allowed into an empty
  destination workbench with matching project identity. Replacing existing
  active state requires a future explicit `--replace` restore mode. Active
  history merge is not a product goal.
- Import execution should be atomic from the workbench perspective. Use the
  existing lock/transaction discipline or an equivalent staging directory plus
  atomic swap so a failed import cannot leave partially written active state.
- Import should preserve event ids, object ids, keys, revisions, timestamps, and
  idempotency records from the package. It should not rewrite semantic state
  during import.
- Successful import should be followed by validation and return counts plus
  suggested recovery commands such as `openloop status --json`,
  `openloop validate --check all --json`, and `openloop agenda list --json`.
- Unknown export format versions, malformed package records, schema failures,
  project identity mismatch, non-empty destination conflicts, and failed
  post-import validation should fail deterministically with structured JSON
  errors.

Stage 8 non-goals:

- Do not implement `user`, `git`, custom backend, or sync commands.
- Do not implement `--replace` restore mode, active history merge, conflict
  resolution, or event-history reconciliation.
- Do not inline or copy unmanaged binary artifact payloads. Export artifact
  references and metadata only.
- Do not import into an implicit backend, silently reconfigure backend state, or
  auto-run `openloop init`.
- Do not add compression/encryption/signing as required package behavior.
- Do not add dashboards, UI, model/provider logic, prompt templates, semantic
  validation, or execution planning.

`user` backend, `git` backend, sync, and custom backend should follow after the
portable import/export package format and workspace import/export loop are
demonstrably stable.

Stage 9: backend expansion foundation and user backend

- `openloop init --backend user`.
- `openloop status --json` reports richer backend metadata for both
  `workspace` and `user`.
- `openloop validate --check backend --json` verifies the resolved backend
  root, structure, writeability, lock behavior, and active state readability.
- Stage 9 should introduce a backend resolver boundary that all read and
  mutation commands use before touching active state. The file-state kernel,
  schemas, mutation runner, locking, validation, import/export, agenda, reports,
  and context-pack rendering remain backend-independent after the state root is
  resolved.
- `workspace` behavior must remain unchanged: project anchor discovery still
  finds `.openloop/`, and active state remains under `.openloop/state/`.
- `user` stores active state outside the project anchor, under the current
  user's OpenLoop home:
  `<openloop-home>/workbenches/<project_id>/state`.
- `<openloop-home>` should default to `~/.openloop` and be overrideable with
  `OPENLOOP_HOME` for tests, scripts, and isolated automation. `OPENLOOP_HOME`
  is not a workbench discovery override; `--root` and `OPENLOOP_ROOT` continue
  to resolve the project anchor.
- `.openloop/project.json` remains the project identity and discovery anchor.
  `.openloop/config.json` records the explicit backend type. Stage 9 should not
  persist machine-local absolute `user` state paths in project config unless a
  future explicit portability design accepts that tradeoff.
- `openloop init --backend user` creates the project anchor in the current
  directory and prepares the user backend state root with the same canonical
  state layout used by `workspace`.
- Re-running `openloop init --backend user` against an existing valid `user`
  workbench should be idempotent and return `created: false`. Re-running init
  with a different backend against an existing anchor must fail
  deterministically with `status_conflict` and migration guidance.
- `user` is user-local, not collaborative. It should be stable across Git branch
  changes and additional worktrees that share the same `.openloop/project.json`
  project id, but it does not sync across machines.
- Mutating commands should continue to use the unified mutation runner after
  backend resolution. No command should special-case domain behavior based on
  backend type.
- `export` and `import` should work against the resolved backend state root.
  Import remains conservative: empty destination with matching project identity
  only. Backend migration can be performed by export, initialize a destination
  with the new backend, then import, but no automatic reconfiguration flow is
  part of Stage 9.

Stage 9 acceptance criteria:

- `init --backend workspace` existing behavior and tests still pass.
- `init --backend user --json` creates `.openloop/project.json`,
  `.openloop/config.json`, and a user backend active state root under
  `<openloop-home>/workbenches/<project_id>/state`.
- `init --backend user` without `--json` has concise human output and does not
  expose hidden defaults as if they were user choices.
- `status --json` for `workspace` and `user` includes the common response
  envelope, `meta.workbench`, backend type, anchor, state root, locality,
  validation status, and sync applicability.
- `validate --check backend --json` succeeds for initialized `workspace` and
  `user` workbenches, and returns deterministic issue codes for unsupported
  backend types, missing state roots, unwritable state roots, missing required
  directories, invalid event logs, and lock failures.
- `--root` and `OPENLOOP_ROOT` continue to choose the project anchor; `--root`
  still wins when both are present. `OPENLOOP_HOME` affects only user backend
  state-home resolution.
- A representative mutation/read recovery path works under `user`: signal add,
  item create, item transition, evidence/artifact add, stage prepare, stage
  result submit, agenda list/show, report open, status, and validate.
- Idempotency records are stored under the resolved user state root and replay
  behavior is identical to `workspace`.
- Export from `workspace` and import into an empty matching `user` workbench
  works, and export from `user` produces the same portable package shape.
- Existing `git` and `custom` backend types still fail with
  `unsupported_backend` and actionable guidance.

Stage 9 non-goals:

- Do not implement `git` backend storage, Git refs, branches, worktrees,
  remotes, or conflict resolution.
- Do not implement custom backend command execution, handshake, root resolver,
  materialized sync, or backend protocol timeouts.
- Do not implement `openloop sync status`, `openloop sync pull`, or
  `openloop sync push`.
- Do not implement in-place backend reconfiguration, `--replace` restore mode,
  active history merge, or event reconciliation.
- Do not add hidden background sync, telemetry, server mode, dashboards, UI,
  model/provider logic, prompt templates, semantic validation, or execution
  planning.
- Do not let backend code interpret OpenLoop domain objects beyond resolving,
  preparing, locking, and validating the active state root.

## Test Strategy

Use tests that exercise the public CLI behavior, not just internals.

Unit tests:

- schema validation;
- response envelope builder;
- id and key generation;
- lifecycle graph checks;
- selector resolution;
- request fingerprinting.

Integration tests:

- run `node dist/cli.js ...` in temporary directories;
- verify `init --backend workspace` creates expected files;
- verify `init --backend user` creates the project anchor and user backend
  active state root under an isolated `OPENLOOP_HOME`;
- verify commands discover `.openloop/` from nested directories;
- verify `--root` beats `OPENLOOP_ROOT`;
- verify `OPENLOOP_HOME` affects only `user` backend state root resolution and
  does not override project anchor discovery;
- verify `status --json` reports backend, anchor, and state root;
- verify `status --json` reports backend locality and sync applicability for
  `workspace` and `user`;
- verify `validate --check backend --json` detects unsupported backend types,
  missing state roots, unwritable state roots, missing required directories,
  invalid event logs, and lock failures;
- verify `signal add` writes a signal projection and event;
- verify idempotency replay returns the same event id and sets
  `idempotent_replay: true`;
- verify idempotency conflict fails with `idempotency_conflict`;
- verify invalid lifecycle transitions fail deterministically.
- verify `evidence add/list/show` and `artifact add/list/show` attach records
  to an item, append events, and participate in idempotency.
- verify item show, context packs, and validation include or inspect
  evidence/artifact projections.
- verify `signal link`, `signal ignore`, `signal mark-duplicate`, and
  `signal supersede` update signal disposition, append events, and participate
  in idempotency.
- verify `signal link` updates item/signal bidirectional references and rejects
  closed items without mutating either projection.
- verify signal disposition views, agenda/status/report counts, and validation
  references stay consistent after signal disposition mutations.
- verify `agenda show` expands `validation_blocker`, `unprocessed_signal`,
  `monitoring_recurrence`, `blocked_item`, `stage_ready`, `stale_item`,
  `stage_work`, and background `open_item` entries with recovery-oriented
  referenced state.
- verify `agenda list` defaults to actionable entries and includes background
  `open_item` entries only when requested.
- verify `item search` and `signal search` return read-only recovery summaries
  and reject empty queries.
- verify unknown or stale agenda ids fail with `unknown_selector` and exact
  current agenda entry candidates when useful.
- verify `agenda show` is read-only: no events are appended and no projections
  are written.
- verify `export --out <path> --json` writes an inspectable JSONL package with a
  manifest, project/config records, event records, projection records, generated
  state records, idempotency records, record counts, and validation summary.
- verify export omits locks, pending transactions, temporary files, caches, and
  unmanaged binary artifact payloads.
- verify `import --file <path> --dry-run --json` validates a package, reports
  the import plan, detects project identity mismatch, detects non-empty
  destination conflicts, and writes no active state.
- verify import into an empty matching workspace preserves ids, keys, revisions,
  events, projections, and idempotency records, then passes
  `validate --check all`.
- verify exported then imported workbenches have equivalent `status`,
  `agenda.list`, `agenda.show`, and `report.open` recovery behavior.
- verify exported then imported workbenches have equivalent `item.show`,
  `signal.show`, `evidence.show`, `artifact.show`, and `stage.result.show`
  recovery behavior.
- verify malformed package records, unsupported export versions, schema
  failures, and failed post-import validation return deterministic JSON errors.
- verify export/import across `workspace` and `user` preserves ids, keys,
  revisions, events, projections, and idempotency records.
- verify representative JSON outputs with golden fixtures so accidental envelope
  drift is caught in review.

Required checks before release:

```bash
npm run build
npm run typecheck
npm test
npm run lint
npm pack --dry-run
```

CI should run on Linux, macOS, and Windows because file locking, path handling,
and executable bin behavior are all platform-sensitive for a public CLI.

## Open-Source Release Posture

Repository root should eventually include:

- `README.md` with install, quickstart, and JSON examples.
- `LICENSE`.
- `CONTRIBUTING.md`.
- `CODE_OF_CONDUCT.md`.
- `SECURITY.md`.
- GitHub issue templates.
- GitHub Actions workflow for build/test/pack.

npm publish posture:

- publish compiled `dist/`, not TypeScript source as the runtime entrypoint;
- include source maps if useful for debugging;
- avoid `postinstall` scripts;
- use `npm pack --dry-run` in CI to verify package contents;
- treat `package.json.version` as the release source of truth;
- derive Git tags and GitHub Releases from the package version on `main`;
- publish through npm trusted publishing from GitHub Actions when repository
  ownership is ready.

## Risk Register

Package name availability:

- Risk: users may confuse the scoped npm package name with the binary name.
- Response: publish package `@lijingda/openloop`, keep `bin.openloop`, and
  document install commands with the package name plus `@latest`.

Backend scope creep:

- Risk: implementing `user`, `git`, custom backend, and sync before the core
  mutation path is stable.
- Response: expand one backend slice at a time. After `workspace`, implement the
  resolver foundation and `user` backend before `git`, custom backend protocol,
  and sync.

JSON contract drift:

- Risk: command implementations hand-roll subtly different JSON envelopes.
- Response: shared response builder and integration tests for every agent-facing
  command.

File-state consistency bugs:

- Risk: partially written projections or event/projection mismatch.
- Response: single mutation runner, workbench-wide lock, pending transactions,
  and validation checks before mutation.

Dependency risk:

- Risk: npm supply-chain and transitive dependency exposure.
- Response: small direct dependency set, lockfile in repo, no native addons, no
  install scripts, and regular audit in CI.

## External References Checked

- npm package `bin` field and executable shebang behavior:
  https://docs.npmjs.com/cli/v11/configuring-npm/package-json#bin
- npm global install command:
  https://docs.npmjs.com/downloading-and-installing-packages-globally
- Node.js built-in test runner stability:
  https://nodejs.org/api/test.html
- oclif TypeScript CLI generator and Node CLI framework posture:
  https://oclif.io/docs/introduction/
- Commander.js Node CLI framework and Node support policy:
  https://github.com/tj/commander.js
