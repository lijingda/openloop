# Consistency Design

## Why This Is Product Design

Atomicity, locking, and optional idempotency are engineering mechanisms, but they are also part of the product contract for an agent-facing CLI. Agents will retry commands, run from scripts, and sometimes overlap with other processes. OpenLoop must make accepted operations safe and deterministic without taking over the agent's semantic decisions.

## Projection

A projection is a current-state object file derived from accepted mutations.

Examples:

- `signals/sig_*.json`
- `items/item_*.json`
- `stage-results/item_*/result_*.json`

Projection files are optimized for fast `show`, `list`, search, context-pack generation, and agent recovery. They are not a separate domain concept exposed to users.

## Events And Projections

OpenLoop keeps two complementary records:

- Events are the append-only audit history.
- Projections are the canonical current state used by read commands.

A valid mutation must update both under the same workbench lock. Projections should record the latest event id and revision they reflect.

If events and projections disagree:

- read commands may report the workbench as inconsistent;
- mutating commands should fail before making new changes;
- `openloop validate --check consistency` should report the mismatch;
- automatic repair is not required in the core design, but the format should leave room for future repair from events.

This avoids silently choosing a winner when the audit trail and current state conflict.

## Locking

Mutations should take a single workbench-wide lock.

Initial design:

- lock path: `<state-root>/lock`;
- acquire by atomic create;
- include owner metadata such as pid, hostname, command, created_at, and operation id;
- use a bounded wait with a deterministic timeout error;
- detect stale locks by age and metadata, but do not break them silently;
- stale-lock override, if added, must be explicit and audited.

A single workbench lock is simpler than per-object locks and avoids cross-file ordering bugs while the state protocol is still small.

## Atomic Write Protocol

Mutation writes should use a small operation journal.

Recommended sequence:

1. Resolve the project anchor, resolve the active state root, and acquire `<state-root>/lock`.
2. Resolve selectors and validate preconditions.
3. Build the event, updated projection, and operation fingerprint.
4. Write `<state-root>/transactions/<operation_id>.pending.json`.
5. Write projection content to a temporary file in the same directory.
6. Flush and fsync the temporary projection file where practical.
7. Atomically rename the projection file into place.
8. Append the event to `events.jsonl`.
9. Flush and fsync `events.jsonl` where practical.
10. Mark the transaction committed or remove the pending transaction record.
11. Release the lock.

If a crash leaves a pending transaction, validation should report it. Future repair can inspect the transaction record to determine whether the projection, event, or both were written.

## Idempotency

All mutating commands should support an optional idempotency key. Idempotency is for caller-controlled retry safety, not for automatic semantic dedupe.

Input forms:

- `--idempotency-key <key>` command option;
- `idempotency_key` in structured input files.

Behavior:

- The event log records `idempotency_key` and a deterministic request fingerprint.
- Repeating the same command with the same idempotency key and same request fingerprint returns the original result and marks the response as an idempotent replay.
- Reusing the same idempotency key with a different request fingerprint fails with a deterministic conflict error.

Object-level dedupe keys may also exist. For example, a signal can have `dedupe_key` to represent an upstream identity. That is separate from command idempotency and should not by itself force OpenLoop to collapse two similar-looking signals into one.

## Retry Safety By Command Type

- `openloop signal add`: callers may use `idempotency_key` for command retry and `dedupe_key` as upstream identity evidence.
- `openloop item create`: callers may use `idempotency_key`; explicit `key` uniqueness also protects accidental duplicate item keys.
- `openloop item transition`: callers may use `idempotency_key`; repeated identical transition with the same key should replay instead of appending duplicate transition events.
- `openloop stage result submit`: callers may use `idempotency_key`; stage result files may also provide a stable result key in future designs.

Idempotency is a command contract when the caller supplies the key. It does not mean the CLI decides whether two semantically similar inputs are the same. Agents can use list, show, search, and disposition commands to inspect possible duplicates and decide what to do.
