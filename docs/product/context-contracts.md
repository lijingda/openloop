# Context Pack And Stage Result Contracts

## Context Pack Purpose

A context pack is a deterministic handoff artifact for an external agent. It should let a later session recover the important state without reading prior chat history.

The CLI generates context packs from stored state. It does not decide what the next agent should conclude.

A context pack should be usable by a zero-background agent. It should orient the agent to what the loop item is, why it exists, which structural item relations are declared, what evidence is available, what has recently changed, what is blocked or unresolved, and which stable commands can safely retrieve or mutate follow-up state.

## Context Pack Format

The default context pack can be Markdown because it is easy for agents and humans to read. It should include a structured metadata block so tools can parse it.

Required sections:

1. Metadata
2. Loop item
3. Current lifecycle state
4. Stage objective
5. Linked signals
6. Item relations
7. Evidence and artifacts
8. Recent events
9. Latest stage result
10. Open blockers or questions
11. Expected stage-result schema
12. Optional stage-result guidance
13. Suggested stable selector commands
14. Recovery notes for zero-background handoff

Example metadata:

```json
{
  "context_pack_version": 1,
  "generated_at": "2026-06-11T14:30:00+08:00",
  "item_id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
  "item_key": "loop-20260611-reply-drift",
  "stage": "diagnosing"
}
```

## Stage Objective

Each stage should have deterministic default guidance. The CLI may render the objective and optional template hints, but external agents decide how to satisfy them.

The canonical stage values remain stable machine selectors. Their default copy should be interpreted through neutral loop-engineering stage classes so the lifecycle works for bugs, feature work, refactors, documentation changes, and operational follow-up without becoming a project-management system.

Example:

- `triaging` / intake: decide whether the signal, need, or engineering concern should be tracked and whether it belongs to an existing item.
- `diagnosing` / understanding: clarify cause, goal, constraints, success criteria, or evidence needed before changing or validating.
- `shaping` / shaping: record design boundaries, explicit non-goals, acceptance criteria, migration or compatibility constraints, and validation approach before external implementation work.
- `fixing_or_codifying` / changing: make the external change or record the immediate change artifact outside the CLI.
- `verifying` / validating: record validation evidence or acceptance that supports the next lifecycle decision.
- `institutionalizing` / operationalizing: record durable knowledge, guardrails, release/process follow-up, or monitoring setup.
- `monitoring` / observing: observe recurrence, adoption, drift, or feedback after validation or operationalization.

Context packs should render the item's workflow profile, the current stage class, the profile's recommended path, and globally allowed next transitions with structural evidence requirements. The profile may rank or explain those transitions, but the global stage graph owns lifecycle legality. This is recovery guidance for external agents, not an execution plan.

Stage-specific result guidance is advisory. It should help weaker agents avoid missing obvious records, but it must not become a hard schema for every team. The required stage-result core remains `stage`, `outcome`, and `summary`; extra details belong in `evidence`, `artifacts`, `recommendations`, or `extensions`.

## Stage Result Contract

A stage result records what an external agent or harness claims happened during a stage.

Required fields:

```json
{
  "schema_version": 1,
  "stage": "diagnosing",
  "outcome": "completed",
  "summary": "Identified reply target drift after thread-level steer interruption.",
  "evidence": [],
  "artifacts": [],
  "recommendations": [
    {
      "kind": "transition",
      "to": "fixing_or_codifying"
    }
  ],
  "extensions": {}
}
```

Required:

- `stage`
- `outcome`
- `summary`

Recommended:

- `schema_version`
- `evidence`
- `artifacts`
- `blockers`
- `recommendations`
- `confidence`
- `idempotency_key`
- `extensions`

Outcome vocabulary should be deterministic:

```text
completed
blocked
failed
skipped
```

The CLI validates shape and vocabulary. It does not judge whether the summary is true.

Evidence and artifacts should stay project-neutral. They may reference files, URLs, command output, metrics, human review notes, external system objects, generated reports, or other durable records. OpenLoop stores references and validates shape; it does not require evidence to be software tests.

First-class evidence and artifact records are defined in `evidence-artifacts.md`. Stage results may embed small evidence references or point to existing evidence/artifact records; they should not be the only way to preserve supporting records.

Recommendations should use a small control-plane vocabulary:

```text
transition
block
close
reopen
link_signal
none
```

For example, a transition recommendation uses `{"kind": "transition", "to": "verifying"}`. A close recommendation may include `{"kind": "close", "disposition": "resolved"}`. The CLI can expose these recommendations in agenda views, but an external agent must still choose and execute the mutation.

`extensions` is reserved for project-specific structured data. OpenLoop should preserve extension data and may validate that it is an object, but core commands must not depend on project-specific extension fields.

## Official Example Flows

The stage system is for coding loop engineering, not sprint planning or full project management. It is useful when work has a signal, durable state, validation, and later observation.

Bug loop:

```text
triaging -> diagnosing -> fixing_or_codifying -> verifying -> institutionalizing -> monitoring
decide tracking -> locate cause -> fix or guard -> validate -> add regression protection or runbook -> watch recurrence
```

Feature loop:

```text
triaging -> diagnosing -> shaping -> fixing_or_codifying -> verifying -> institutionalizing -> monitoring
decide tracking -> clarify goals and constraints -> shape boundaries and acceptance criteria -> implement -> accept or smoke check -> document/release/observe -> watch adoption or feedback
```

Refactor loop:

```text
triaging -> diagnosing -> shaping -> fixing_or_codifying -> verifying -> institutionalizing -> monitoring
decide motivation -> identify design risk and success criteria -> shape invariants and migration boundary -> refactor -> prove behavior or quality did not regress -> codify convention -> watch complexity or regressions
```

Experiment loop:

```text
triaging -> diagnosing -> shaping -> verifying
decide tracking -> clarify question and constraints -> shape experiment boundary -> validate conclusion or decision
```

## Relationship To Lifecycle

Stage results are evidence for later transition decisions. The CLI can require that a stage result exists before certain transitions, but it does not decide whether the result is semantically sufficient.

The core stage-result schema should remain intentionally small. OpenLoop should not require maker/checker, verifier, harness, review, or provenance-specific fields for every project. When a project needs that detail, it can record it through evidence, artifacts, audit metadata, or `extensions`.
