# Storage Design

## Decision

Use pure file-backed project state. Do not use SQLite as canonical storage in the current design.

## Rationale

- Workbench state can be inspected without a database client.
- State can be reviewed, copied, archived, and committed when appropriate.
- JSON/JSONL files are straightforward for agents and external tools to parse.
- File storage keeps the CLI portable.
- Avoiding SQLite keeps the state protocol visible while the project is still early.

SQLite remains a possible future implementation detail if concurrency, querying, or scale requirements outgrow the file protocol.

## Canonical Format

Canonical on-disk state is JSON/JSONL.

- JSON for current object projections such as signals, items, and stage results.
- JSONL for append-only event streams and exportable logs.

YAML may be accepted as an input convenience for authored signal, item, or stage-result files. YAML must not become the canonical projection or event format because implicit typing and parser differences are risky for agent workflows.

## Layout

OpenLoop separates three storage roles:

- Project anchor: a small `.openloop/` directory used for project identity, discovery, and backend configuration.
- Active state: mutable canonical workbench state, including events, projections, locks, transactions, stage results, and generated context packs.
- Exported checkpoints: explicit portable packages that can be reviewed, copied, archived, committed, synchronized, or used to replace active state.

Default design principle: active state locality is explicit. A `workspace` backend may keep state under the discovered `.openloop/` anchor, including a Git worktree-local anchor when that is what the user chose. A `user` or `git` backend can provide state shared across branch and worktree operations. OpenLoop should not hide this choice; structured command output should report the resolved backend, project anchor, and active state root.

Recommended anchor layout:

```text
.openloop/
  project.json
  config.json
  exports/
```

Recommended active state layout:

```text
<state-root>/
  events.jsonl
  signals/
    sig_*.json
  items/
    item_*.json
  relations/
    rel_*.json
  evidence/
    item_*/
      evidence_*.json
  stage-results/
    item_*/
      result_*.json
  artifacts/
    item_*/
  context-packs/
  reports/
  transactions/
```

The exact backend-specific `<state-root>` resolution should be finalized during implementation. For the `workspace` backend, the state root may live under the project or worktree anchor. For `user` or `git` backends, the state root should be stable across branch and worktree operations. In all cases, OpenLoop should work by using the discovered anchor and the explicitly configured backend.

State backend selection and custom backend command protocol are defined in `state-backends.md`. The storage layer should start with three built-in backend types:

- `workspace`: active state under the project workspace.
- `user`: active state under the user's OpenLoop data directory.
- `git`: active state shared through an OpenLoop-managed Git state transport, separate from the current code branch.

Custom backends should initially resolve a state root or materialize/push a state directory through a CLI command protocol. OpenLoop core still owns the JSON/JSONL state format and mutation semantics.

Backend selection is required. OpenLoop must not silently choose a default active-state location because the wrong backend can change whether state is workspace-local, user-local, or collaboration-ready. If backend configuration is missing, commands should fail with guidance instead of proceeding.

Backend-independent import/export is defined in `import-export.md`. Storage implementations should not make portable backup, restore, or backend migration depend on a backend-specific file layout. A backend switch should be possible through an explicit export, backend reconfiguration, backend validation, and import into the new backend. Restoring over existing active state should be an explicit whole-state replace operation, not a merge.

## Initialization And Discovery

`openloop init` initializes the project workbench by creating `.openloop/` in the current working directory and preparing or linking the active state root for the explicitly selected backend.

The command should be idempotent:

- if `.openloop/` does not exist, create the anchor and base files;
- if `.openloop/` already exists and is valid, report that the workbench is already initialized;
- if `.openloop/` exists but is malformed, fail with deterministic validation errors and suggest `openloop validate`.

After initialization, regular commands should discover the workbench by walking upward from the current working directory until they find `.openloop/`.

Example:

```text
repo/
  .openloop/
  src/
    package/
```

If an agent runs `openloop item list --json` from `repo/src/package`, the CLI should resolve the project anchor to `repo/.openloop`, then resolve the active state root from that anchor.

Scripts and unusual layouts should be able to override discovery with an explicit root option or environment variable:

- `--root <path>`: explicit project root or `.openloop` anchor path for one command.
- `OPENLOOP_ROOT=<path>`: environment override for scripts and integrations.

If both are present, `--root` wins. JSON output should include the resolved anchor and active state root so agents can detect accidental root drift.

## Consistency

Locking, atomic-write behavior, idempotency, and the event/projection relationship are defined in `consistency.md`.
