# State Backend Design

## Purpose

OpenLoop supports multiple state backends because active workbench state has different locality and collaboration needs across projects.

The backend is a storage extension point. It must not own OpenLoop domain semantics such as selector resolution, lifecycle transitions, schema validation, idempotency meaning, context-pack rendering, or semantic closure decisions.

## Built-In Backends

OpenLoop should provide three built-in backend types before adding any broader extension mechanism:

- `workspace`: stores active state under the project workspace, such as `.openloop/state/`.
- `user`: stores active state under the current user's OpenLoop directory, such as `~/.openloop/workbenches/<project_id>/`.
- `git`: stores active state through an OpenLoop-managed Git state transport, separate from the current code branch, with a local materialized cache.

The built-in backend set is intentionally small. It covers simple local projects, user-local multi-branch workflows, and code-project collaboration without making the first version a general remote backend platform.

## Stage 9 Minimum: User Backend

The next backend increment should add the `user` backend and harden backend
resolution without opening the full shared-backend surface.

The `user` backend stores active state in the current user's OpenLoop home:

```text
<openloop-home>/workbenches/<project_id>/state
```

`<openloop-home>` should default to `~/.openloop`. Implementations should also
support `OPENLOOP_HOME` as an explicit override for tests, scripts, and isolated
automation. `OPENLOOP_HOME` changes only the user backend storage base; it does
not replace `.openloop/` project discovery and does not override `--root` or
`OPENLOOP_ROOT`.

The project still has a `.openloop/` anchor containing `project.json` and
`config.json`. The anchor gives OpenLoop a stable project id and backend
configuration. The `user` state root is derived from that project id and the
OpenLoop home, so project config does not need to store a machine-local absolute
state path for the default user-backend case.

The `user` backend is local to one operating-system user. It is useful when a
project wants active loop state to survive branch switches or multiple worktrees
that share the same OpenLoop project id. It is not a collaboration backend and
does not imply cross-machine sync.

Stage 9 should keep backend behavior simple:

- `workspace` and `user` use the same canonical JSON/JSONL state layout after
  state-root resolution.
- The core mutation runner, validation, import/export, agenda views, reports,
  and context-pack rendering remain backend-independent.
- Re-initializing an existing anchor is idempotent only when the requested
  backend matches the configured backend and the workbench validates.
- Switching an existing anchor from one backend to another is not implicit.
  Migration should use explicit export, initialize a destination with the
  desired backend, then import into the empty matching destination.
- `git`, custom backend protocols, and explicit sync remain later increments.

## Required Backend Configuration

Backend selection is required. OpenLoop must not silently choose a default backend during initialization or mutation commands.

`openloop init` should require an explicit backend choice, such as `workspace`, `user`, `git`, or a configured custom backend. If the backend is missing, commands should fail with deterministic guidance that explains the available built-in backend types and their locality/collaboration tradeoffs.

This avoids agents or users accidentally accepting a storage locality that does not match the project:

- `workspace` may be project-local or worktree-local depending on the workspace layout.
- `user` is local to one user's machine.
- `git` is intended for code-project collaboration through OpenLoop-managed Git state transport.

`openloop status --json` and other commands that resolve a workbench should report the configured backend, project anchor, and active state root so agents can detect unexpected configuration.

## Custom Backend Shape

Custom backends should use a CLI command protocol rather than an in-process plugin API.

The configured backend is an executable command. It may be a shell script, Python script, Go binary, Node program, or any other executable. OpenLoop invokes it with subcommands and expects JSON on stdout.

This keeps the extension cost low:

- users can implement a backend in any language;
- OpenLoop does not require a backend SDK;
- custom backends do not need to understand OpenLoop domain objects;
- OpenLoop core keeps ownership of file format, validation, lifecycle rules, and mutation semantics.

The backend protocol should stay intentionally small. A custom backend should not force agents to reason about storage internals, multiple fine-grained driver callbacks, or backend-specific lifecycle behavior before they can safely operate the workbench.

Import/export is an OpenLoop core capability, not a required custom backend capability. A backend may provide sync for its own transport, but portable backup, restore, handoff, and backend migration should use the backend-agnostic import/export design.

## Protocol Modes

### Protocol Handshake

Custom backend commands should provide a small handshake or status command so OpenLoop can validate protocol compatibility before using the backend for state resolution, pull, or push.

Example command:

```bash
my-openloop-backend handshake --project-id proj_abc
```

Expected JSON output:

```json
{
  "ok": true,
  "protocol_version": 1,
  "backend_name": "my-openloop-backend",
  "modes": ["resolve-root", "materialized-sync"],
  "capabilities": {
    "resolve_root": true,
    "pull": true,
    "push": true,
    "dry_run_push": false,
    "revision": true
  }
}
```

All custom backend JSON responses should include `ok` and `protocol_version`. If a command fails in a controlled way, it should return `ok: false` with a stable error code and message.

### Root Resolver

The lightest custom backend only resolves a state root.

Example command:

```bash
my-openloop-backend resolve-root --project-id proj_abc
```

Expected JSON output:

```json
{
  "ok": true,
  "protocol_version": 1,
  "state_root": "/mnt/team/openloop/proj_abc",
  "shared": true,
  "revision": "optional"
}
```

After resolution, OpenLoop uses its built-in file-state implementation for reads, writes, locking, atomic mutations, and validation.

### Materialized Sync

A stronger custom backend can materialize remote state into a local directory and push the updated directory back.

Example commands:

```bash
my-openloop-backend pull --project-id proj_abc --out /tmp/openloop-state
my-openloop-backend push --project-id proj_abc --from /tmp/openloop-state --base-revision rev_123
```

Expected JSON output:

```json
{
  "ok": true,
  "protocol_version": 1,
  "revision": "rev_124"
}
```

OpenLoop performs mutations against the local materialized directory. The backend is responsible only for transport, revision comparison, and reporting conflicts.

## Explicit Sync

Sync-capable backends such as `git` and materialized custom backends should use explicit sync commands:

```bash
openloop sync status --json
openloop sync pull --json
openloop sync push --json
```

OpenLoop should not hide backend synchronization behind background work. Agents and users should be able to see when the local materialized state was last pulled, what remote revision it is based on, and whether a push is required.

For shared backends, backend problems must fail closed:

- if the backend cannot validate the current revision, mutation should fail;
- if the local materialized state is stale and the backend requires a pull, mutation should fail with a deterministic suggestion to run `openloop sync pull`;
- if a mutation succeeds locally but the backend push is required and fails, OpenLoop must report the unsynced state explicitly and prevent later commands from pretending the workbench is clean;
- if conflict detection reports a remote revision mismatch, OpenLoop should fail with a structured conflict instead of merging silently.

The first design should prefer explicit user or agent action over automatic reconciliation or retry. A backend may offer convenience workflows later, but those workflows must keep the resolved backend, local revision, remote revision, and sync status visible in JSON output.

## Backend Validation

OpenLoop must be able to validate a configured backend before relying on it for mutations.

Validation should check protocol usability, not provide a security guarantee or certify the backend's implementation quality.

For a root-resolver backend, validation should verify:

- the command can be executed;
- the command returns valid JSON;
- the JSON contains a valid `state_root`;
- the state root can be prepared or inspected;
- the required OpenLoop structure exists or can be initialized;
- locking and atomic file operations required by the file-state implementation are usable.

For a materialized-sync backend, validation should verify:

- the command can be executed;
- a handshake or status command returns valid JSON;
- `pull` can materialize a structurally valid state directory;
- `push` can perform a dry run or validation-only operation if the backend supports it;
- backend revision information is present when needed for conflict detection.

If a backend does not support non-mutating push validation, OpenLoop should report that limitation explicitly instead of pretending the backend is fully verified.

## Failure Shape

Backend protocol failures should be deterministic and actionable.

Examples:

- executable not found;
- command timed out;
- invalid JSON output;
- missing required field;
- unsupported protocol version;
- state root not writable;
- lock operation unavailable;
- pull revision conflict;
- push rejected because the base revision is stale.

JSON output from `openloop validate` should include backend-specific issue codes, the backend type, and the command or phase that failed.

## Non-Goals

- No marketplace, review, signing, or sandbox mechanism for custom backends.
- No in-process dynamic plugin loading in the initial design.
- No backend-owned interpretation of OpenLoop objects.
- No model calls, prompt logic, or semantic decisions inside backend commands.
- No requirement that all custom backends implement a full read/write/list storage API.
- No requirement that custom backends implement portable import/export.
- No backend protocol complexity that leaks storage implementation details into normal agent command flows.
