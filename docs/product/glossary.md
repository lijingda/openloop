# Glossary

This glossary keeps product and implementation discussions aligned. Terms here are not necessarily user-facing nouns.

## Agent-Facing CLI

A command-line interface designed primarily for external agents and scripts to call deterministically. Human readability matters, but stable structured output, retry safety, and non-interactive behavior are first-class requirements.

## Workbench

The loop state managed by OpenLoop for a resolved project anchor. A workbench has a `.openloop/` project anchor for discovery and identity, plus an active state root that contains events, object projections, stage results, context packs, reports, artifacts, and transaction metadata.

Workbench locality depends on the configured backend. A `workspace` backend may be worktree-local. A `user` or `git` backend can be used when the user wants state shared across branch or worktree operations. Commands should make the resolved backend, anchor, and active state root visible in structured output.

## State Backend

The storage mechanism that resolves, materializes, or synchronizes active workbench state. Built-in backends include `workspace`, `user`, and `git`; custom backends use a CLI command protocol.

Backends do not own OpenLoop domain semantics. They provide storage location, transport, locking, revision, or sync capabilities while OpenLoop core owns schemas, selectors, lifecycle rules, idempotency, validation, and context-pack rendering.

## Projection

A current-state object file derived from accepted mutations.

Examples:

- `items/item_*.json`
- `signals/sig_*.json`
- `stage-results/item_*/result_*.json`

Projections are optimized for read commands such as `show`, `list`, search, and context-pack generation. They are not a domain object that users manage directly.

## Event

An append-only audit record for a mutation. Events explain how state changed over time.

Events are the audit authority. Projections are the current-state read authority. If they disagree, validation should report an inconsistency instead of silently choosing one side.

## Signal Disposition

A generic state value that records how a signal has been handled, such as `unprocessed`, `linked`, `ignored`, `duplicate`, or `superseded`.

Signal disposition preserves lineage for automations. It does not mean the CLI decided whether the signal is important.

## Item Relation

A caller-declared structural edge between two loop items. Initial relation kinds are `depends_on`, `part_of`, `relates_to`, and `supersedes`.

Item relations make the loop graph recoverable. They are not tasks, subtasks, ownership records, schedules, assignments, or automatic lifecycle rules.

## Agenda Entry

A deterministic next-work view derived from workbench state. Agenda entries can point to unprocessed signals, blocked items, dependency blockers, stage-ready items, stale items, monitoring recurrence, or validation issues.

An agenda entry is not a loop item, task, subtask, execution plan, priority judgment, subagent assignment, claim, or lease.

## Evidence

A durable record attached to a loop item that supports a claim, decision, stage result, verification, monitoring observation, or closure reason. Evidence is structurally validated, but OpenLoop does not decide whether it proves the claim.

## Artifact

A durable file, URL, object, or generated asset attached to a loop item. Artifacts may be referenced by evidence or stage results.

## Close Disposition

A generic state value that records why active tracking of a loop item ended, such as `resolved`, `duplicate`, `not_actionable`, `superseded`, `accepted_risk`, or `externalized`.

Close disposition is structural metadata. OpenLoop does not decide whether a resolution is semantically correct.

## Idempotency Key

A caller-provided key that makes mutation retries safe.

If the same command is repeated with the same idempotency key and same request fingerprint, OpenLoop returns the original result. If the same idempotency key is reused with a different request fingerprint, OpenLoop fails with a deterministic conflict.

## Request Fingerprint

A deterministic hash or normalized representation of the mutation request. It lets OpenLoop distinguish a safe retry from accidental reuse of an idempotency key for different work.

## Dedupe Key

An object-level key representing an upstream source identity, especially for signals. A signal `dedupe_key` can say "this is the same upstream signal as before." It is separate from command idempotency.

A dedupe key is evidence for agent or automation decisions. It must not cause OpenLoop to make broad semantic duplicate judgments unless a command explicitly defines that behavior.

## JSON API Contract

The versioned `--json` response shape used by agents and scripts. It defines a common envelope, metadata fields, error shape, stable error codes, and compatibility rules.

The contract can be expressed with JSON Schema or an equivalent checked schema; it does not require a heavyweight IDL.

## Recommendation

A stage-result field where an external agent records a suggested control-plane action such as transition, block, close, reopen, link signal, or no action.

Recommendations are surfaced by OpenLoop but not executed automatically.

## Structural Validation

Validation of shape, references, state-machine rules, and required evidence fields. The CLI can perform structural validation deterministically.

## Semantic Validation

Judgment about whether an explanation is true, a root cause is correct, a fix is good, or a loop is genuinely solved. OpenLoop does not perform semantic validation; external agents or humans do.

## Stage Edge Semantics

Deterministic preconditions attached to lifecycle transitions. For example, `diagnosing -> fixing_or_codifying` may require a diagnosing stage result. The CLI checks that required records or references exist, not that their contents are semantically correct.

## Reliability Contract

The product promise that OpenLoop mutations are safe for agent use: non-interactive, atomic, lock-protected, idempotent, auditable, and deterministic on failure.
