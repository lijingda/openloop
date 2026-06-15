# OpenLoop Test Instructions

This directory protects OpenLoop's state-kernel contracts. Treat tests as part
of the product design, not only as regression checks for implementation details.

## Testing Goals

- Map non-trivial tests to the product contracts under `docs/product/`, especially
  `command-surface.md`, `json-api.md`, `consistency.md`, `lifecycle.md`,
  `state-backends.md`, `import-export.md`, and `context-contracts.md`.
- Prefer deterministic assertions over broad snapshots. Snapshot or golden
  fixtures are for stable external contracts, not for hiding unknown output.
- Keep OpenLoop's non-negotiable boundaries visible in tests: no model calls,
  no prompt behavior, no semantic planning, no task/subtask/subagent objects,
  and no fuzzy mutation selectors.
- Every mutating-command test should consider event append behavior,
  projection updates, idempotency replay or conflict behavior, and deterministic
  failure shape when relevant.

## Test Layers

### Unit Tests

Use unit tests for pure rules that do not need a workbench on disk or a spawned
CLI process.

Good targets:

- domain helpers such as ids, keys, fingerprints, lifecycle transitions, stages,
  and response envelopes;
- Zod schema acceptance and rejection boundaries;
- selector validation and exact-match behavior where it can be isolated;
- deterministic error construction.

Unit tests should be fast, table-driven where useful, and free of filesystem,
network, clock, and process-spawn dependence unless the unit itself owns that
boundary.

Suggested location:

```text
tests/unit/domain/
tests/unit/schemas/
```

### Storage And App Integration Tests

Use integration tests for file-backed state behavior without going through CLI
argument parsing.

Good targets:

- store read/write behavior;
- event log and projection consistency;
- mutation runner locking and idempotency records;
- backend resolution and validation;
- import/export package validation;
- service-level behavior that spans multiple stores.

These tests may use temporary directories and direct module imports. Prefer them
when the risk is inside `src/storage/` or `src/app/` rather than command parsing
or terminal output.

Suggested location:

```text
tests/integration/storage/
tests/integration/app/
```

### CLI Integration Tests

Use CLI integration tests when command parsing, exit status, stdout/stderr,
human output, or JSON envelope metadata is part of the behavior under test.

Group new CLI tests by command area instead of growing a single omnibus file:

```text
tests/integration/cli/workbench.test.ts
tests/integration/cli/backend.test.ts
tests/integration/cli/signal.test.ts
tests/integration/cli/item.test.ts
tests/integration/cli/agenda.test.ts
tests/integration/cli/portable.test.ts
tests/integration/cli/stage.test.ts
tests/integration/cli/report.test.ts
tests/integration/cli/support-records.test.ts
```

CLI tests should run the published wrapper at `bin/openloop.js` so they catch
packaging and command-surface regressions.

### End-To-End Tests

Use e2e tests sparingly for complete product journeys from a real temporary
project and the actual CLI.

Good e2e journeys:

- fresh agent recovery: `init -> status -> agenda -> show -> stage prepare`;
- signal-to-item loop: `signal add -> item create/link -> transition -> stage result -> report`;
- backend locality: workspace and user backends resolve the expected state root
  across nested directories and root overrides;
- portability: export from one backend and import into another, then recover
  through `status`, `agenda`, and `report`;
- deterministic failure recovery: validation blockers appear before normal
  agenda entries and provide inspectable details.

E2E tests should verify high-value user or agent workflows, not every flag or
every schema edge case.

Suggested location:

```text
tests/e2e/
```

E2E tests may run in parallel with other files. Each case must create its own
temporary project directory, and every user-backend case must pass a per-test
`OPENLOOP_HOME`. Do not rely on global state, a fixed temp path, or execution
order between cases.

### Golden Fixtures

Golden fixtures belong under `tests/fixtures/golden/` and should be reserved for
stable external contracts such as representative `--json` envelopes.

When using golden fixtures:

- normalize nondeterministic fields such as ids, timestamps, absolute temp
  paths, and event ids before comparison;
- keep fixtures small enough to review by eye;
- update fixtures only when the JSON API contract intentionally changes;
- include a focused assertion near the fixture comparison for the behavior that
  made the fixture worth keeping.

## Current Structure

CLI integration coverage is split under `tests/integration/cli/` by command or
product surface. Keep that boundary intact so failures localize to a command
area and new coverage lands at the right layer.

For new coverage:

- add tests in the most specific layer described above;
- avoid creating a new catch-all integration file;
- extract shared helpers only when it reduces real duplication;
- keep e2e journeys in `tests/e2e/` rather than burying them in CLI command
  suites.

## Coverage Checklist For New Behavior

For each non-trivial feature or bug fix, decide which of these apply:

- pure rule unit tests for domain or schema boundaries;
- storage/app integration tests for event, projection, backend, import/export,
  locking, or idempotency behavior;
- CLI integration tests for command parsing, exit codes, stderr, human output,
  JSON envelopes, and workbench metadata;
- e2e tests for cold-start recovery or multi-command agent journeys;
- golden fixtures only for stable external JSON contracts.

Prefer the lowest layer that proves the behavior, then add a small number of
higher-layer tests for user-visible or agent-visible contracts.

## Required Verification

Before delivering non-trivial test changes, choose checks by the risk and layer
being changed. Run `npm run typecheck` and `npm run lint` when TypeScript test
or helper code changes.

```bash
npm run test:unit
npm run test:integration
npm run test:e2e
npm test
```

Use the lowest relevant layer that proves the behavior:

- Unit, schema, or pure-domain test changes: `npm run test:unit`.
- CLI, app, storage, or command-surface integration changes:
  `npm run test:integration`.
- Product journey or cold-start recovery changes: `npm run test:e2e`.
- Cross-layer, release-confidence, or uncertain blast-radius changes: `npm test`.

Do not run both every individual layer and `npm test` unless you are diagnosing
which layer owns a failure; `npm test` is the full Vitest suite after build.

If a change only edits Markdown under `tests/`, a diff review is enough unless
the edit also changes test runner behavior, fixtures, or executable examples.
Run `git diff --check` on the edited Markdown files before delivery.
