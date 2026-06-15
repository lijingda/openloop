---
status: historical
owners: ["OpenLoop maintainers"]
scope: "Background brief for the OpenLoop CLI. Current binding product decisions live under docs/product/."
last_verified:
  date: "2026-06-12"
  command: "not run"
  note: "Historical brief normalized to current OpenLoop terminology; no implementation exists yet."
supersedes: []
superseded_by:
  - "docs/product/index.md"
---

# OpenLoop Background Brief

This document preserves the original product motivation in current OpenLoop
terminology. It is not the binding command or schema contract.

For current design, use:

- `docs/product/index.md`
- `docs/product/decision-log.md`
- `docs/product/command-surface.md`

## Problem

Loop engineering needs durable state across long-running, multi-session work.
Signals may arrive from scheduled jobs, event streams, thresholds, or human
steering. Loop items may then move through triage, diagnosis, execution,
verification, institutionalization, monitoring, and closure over days or weeks.

A chat session alone is too fragile for that lifecycle. A full UI is premature
because the harder problem is the state protocol: how objects are named,
queried, updated, audited, and passed between agents. A CLI is a good first
surface when it stays simple enough for users to install and deterministic
enough for external agents to drive.

The key risk is building a CLI that secretly becomes another intelligent agent:
embedding model calls, prompt templates, provider configuration, hidden
reasoning, or semantic decisions inside command execution. That would raise
adoption cost and make state transitions harder to audit.

## Decision

Design OpenLoop as a model-independent loop state kernel.

The CLI should own:

- durable state storage;
- object schemas and validation;
- machine IDs and readable immutable `key` selectors;
- lifecycle state-machine checks;
- signal disposition and lineage tracking;
- append-only events;
- locking, atomic writes, and idempotency;
- query, list, show, search, agenda, validation, and report projections;
- context pack rendering from stored state;
- stage result validation and attachment;
- stable JSON output contracts.

The CLI should not own:

- model calls;
- prompt logic;
- model-provider configuration;
- signal interpretation beyond deterministic validation;
- root-cause analysis;
- execution planning;
- agent or subagent decomposition;
- automatic semantic decisions about closing, reopening, or advancing a loop.

External agents use OpenLoop as a reliable state tool. They read data, reason
with their own model or rules, call CLI commands, execute stages through their
own harness, and submit stage results back through OpenLoop.

## Product Direction

The product should feel like `git` or `gh` for loop state:

- local-first;
- scriptable;
- deterministic;
- easy to install;
- friendly to both humans and agents;
- not opinionated about which model or harness drives it.

The core promise:

```text
Install one CLI, give it to any agent, and the agent gains a durable loop
workbench without the CLI needing to become intelligent itself.
```

## Core Concepts

### Signal

A raw or normalized input that may deserve loop tracking.

Examples:

- failed eval summary;
- badcase cluster;
- repeated user correction;
- threshold alert;
- scheduled drift reminder;
- human note.

Signals have disposition state so automations and agents can distinguish
unprocessed, linked, ignored, duplicate, and superseded inputs without losing
lineage.

### Loop Item

A long-lived object representing a problem, opportunity, drift risk, or quality
concern that should be tracked to a closure decision.

### Loop Event

An append-only audit record for a mutation. Events explain how state changed
over time.

### Context Pack

A deterministic, agent-readable recovery document generated from stored state
for a specific item and stage.

### Stage Result

Structured output submitted by an external agent or harness after it completes a
lifecycle stage. OpenLoop validates and attaches it; the external agent decides
the next semantic move.

### Agenda Entry

A deterministic next-work view derived from stored signals, items, stage
results, validation state, and monitoring state. An agenda entry is not a task
object, execution plan, priority judgment, or subagent assignment.

## Identifier And Recall Design

The CLI must be designed for model use even though it does not call models
internally. Long-cycle loops can outlive an agent session, context can be
compacted, and a model can forget opaque ids. Object identity therefore needs
both machine stability and semantic recall.

Every major object should have:

```json
{
  "id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
  "key": "loop-20260611-reply-drift",
  "name": "Feishu reply target drift after thread steer",
  "summary": "Reply target may drift after thread-level steer interruption.",
  "tags": ["feishu", "thread", "reply-target", "steer"]
}
```

- `id`: canonical machine identity, stable and never reused.
- `key`: readable stable selector for commands and agent memory.
- `name`: human-readable label.
- `summary`: one or two sentences that refresh context.
- `tags`: low-cardinality recall hooks for search and grouping.

Mutating commands should accept only exact `id` or exact `key` selectors.
Read-only commands may support unique fuzzy matches for memory recovery.
Ambiguous matches must fail with candidate suggestions.

## Current Command Shape

The binding command surface lives in `docs/product/command-surface.md`. The
short form is:

```text
signal -> item -> lifecycle transition -> context pack -> stage result -> validation/report
agenda -> show/search -> context pack -> external stage execution -> stage result -> transition/disposition
```

Representative commands:

```bash
openloop init
openloop status --json
openloop validate --check all --json

openloop signal add --file signal.json --idempotency-key ingest-20260611-001
openloop signal list --disposition unprocessed --json
openloop signal show <id-or-key> --json
openloop signal link <id-or-key> --item <id-or-key> --reason "triaged into existing loop" --idempotency-key link-001
openloop signal ignore <id-or-key> --reason "outside project scope" --idempotency-key ignore-001

openloop item create --file item.json --idempotency-key create-reply-drift-001
openloop item create --from-signal <id-or-key> --file item.json --idempotency-key create-from-signal-001
openloop item list --open --json
openloop item show <id-or-key> --json
openloop item search "reply target" --json
openloop item transition <id-or-key> --to diagnosing --reason "triaged from signal" --idempotency-key transition-001
openloop item block <id-or-key> --reason "missing trace sample" --idempotency-key block-001
openloop item close <id-or-key> --disposition resolved --reason "resolution evidence recorded" --idempotency-key close-001
openloop item reopen <id-or-key> --reason "new matching signal" --idempotency-key reopen-001

openloop stage prepare <id-or-key> --stage diagnosing --out context-pack.md
openloop stage result submit <id-or-key> --file stage-result.json --idempotency-key diagnosis-result-001
openloop stage result show <id-or-key> --latest --json

openloop agenda list --json
openloop agenda show <agenda-entry-id> --json
openloop report open --json
```

## Storage Direction

Canonical on-disk state is JSON/JSONL:

- JSON for current object projections such as signals, items, and stage results.
- JSONL for append-only event streams and exportable logs.

YAML may be accepted as input convenience for authored files, but it is not a
canonical storage or output contract.

OpenLoop separates:

- `.openloop/` project anchor for identity, discovery, and backend configuration;
- active state root for mutable workbench state;
- snapshots and exports for explicit immutable artifacts.

Current storage decisions live in `docs/product/storage.md` and
`docs/product/state-backends.md`.

## External Agent Flow

A typical external-agent workflow:

1. Agent reads logs, eval reports, badcases, or human notes.
2. Agent creates signal files.
3. Agent calls `openloop signal add`.
4. Agent uses `openloop agenda list`, `item list`, or `item search` to recover state.
5. Agent decides whether to create, link, ignore, transition, block, close, or reopen.
6. Agent calls deterministic CLI commands with stable selectors and idempotency keys.
7. Agent prepares a context pack for a stage.
8. Agent or harness executes the stage outside OpenLoop.
9. Agent submits a stage result.
10. Agent decides the next lifecycle move and records it through OpenLoop.

The CLI does not know how the external agent reasoned. It only validates and
records state.

## Non-Goals

- Do not embed model calls in CLI commands.
- Do not require model keys or provider setup.
- Do not hide prompt logic inside the CLI.
- Do not define internal subagent decomposition.
- Do not introduce a loop-domain task object for execution internals.
- Do not make the CLI responsible for deciding semantic truth.
- Do not require a server or UI for the core CLI.
