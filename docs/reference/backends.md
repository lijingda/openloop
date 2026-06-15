# State Backends

OpenLoop requires an explicit backend during initialization. The backend decides
where active workbench state lives; OpenLoop core still owns schemas, selectors,
lifecycle rules, validation, idempotency, and context-pack rendering.

## Workspace Backend

```bash
openloop init --backend workspace
```

Use `workspace` when state should live under the current project's `.openloop/`
directory.

Good fit:

- a local project or worktree owns its loop state;
- you want the simplest setup;
- agents run from the same project directory.

Tradeoff:

- if your Git workflow creates multiple worktrees or switches branches with
  separate directories, each workspace may have separate active state unless you
  intentionally copy or export/import it.

## User Backend

```bash
openloop init --backend user
```

Use `user` when the project anchor should remain in the workspace but active
state should live in the current user's OpenLoop home.

By default this is under:

```text
~/.openloop/workbenches/<project-id>/state
```

Override for scripts or tests:

```bash
OPENLOOP_HOME=/tmp/openloop-home openloop init --backend user
```

Good fit:

- local state should survive branch switches;
- several worktrees for the same project should share one user's active state;
- the state is not intended as a cross-machine collaboration backend.

## Current Later Scope

The design includes future `git`, custom backend, and explicit sync concepts,
but the current implementation supports `workspace` and `user`.

Use import/export for backup, restore, handoff, and backend migration:

```bash
openloop export --out openloop-export.jsonl --json
openloop import --file openloop-export.jsonl --dry-run --json
openloop import --file openloop-export.jsonl --json
```

Portable exports include item relation projections, so loop-to-loop dependency
and context edges survive backend migration and handoff.

## Root Resolution

Commands discover `.openloop/` by walking upward from the current directory. Use
an explicit root when automation runs from another directory:

```bash
openloop status --root /path/to/project --json
```

JSON metadata reports the resolved backend, project anchor, and active state
root. Check this metadata before mutating state in automation.

## Choosing A Backend

| Situation                                                   | Backend                              |
| ----------------------------------------------------------- | ------------------------------------ |
| First local trial                                           | `workspace`                          |
| Project-local state is acceptable                           | `workspace`                          |
| One user wants shared state across local branches/worktrees | `user`                               |
| Cross-machine shared state                                  | later scope; use export/import today |

Backend selection is explicit so agents do not accidentally store state in the
wrong locality.
