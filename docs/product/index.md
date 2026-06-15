# OpenLoop Product Design Index

This directory is the source of truth for OpenLoop CLI product design. Keep topic-specific decisions here instead of expanding `AGENTS.md` or a single large design document.

## Design Map

- `decision-log.md`: confirmed decisions, design adjustments, and rejected directions.
- `glossary.md`: shared vocabulary for product and implementation discussions.
- `principles.md`: product boundary, agent-facing principles, non-goals, and red lines.
- `domain-model.md`: core objects, identity fields, readable selectors, and recall behavior.
- `item-relations.md`: structural relations between loop items without task-management semantics.
- `signal-workflow.md`: signal disposition, linking, dedupe, and recurrence behavior.
- `lifecycle.md`: stage/status model, transition graph, and mutation rules.
- `selectors.md`: stable selector rules, fuzzy-read boundaries, and key immutability.
- `storage.md`: pure file-backed state and JSON/JSONL canonical format.
- `state-backends.md`: built-in backend choices, custom backend command protocol, and backend validation.
- `import-export.md`: backend-agnostic state portability, backup/restore, and migration.
- `consistency.md`: locking, atomic writes, event/projection consistency, and idempotency.
- `agenda.md`: deterministic next-work views for external agents.
- `context-contracts.md`: context-pack and stage-result contracts.
- `evidence-artifacts.md`: first-class evidence and artifact records with generic schemas.
- `validation.md`: validation check categories, `all`, and issue output shape.
- `json-api.md`: stable `--json` response envelope, metadata, and error contract.
- `command-surface.md`: command surface and product acceptance criteria.
- `testing.md`: test strategy, product contract coverage, e2e journeys, and migration plan.

## Current Position

OpenLoop is an agent-facing CLI for loop engineering project state. It provides durable state management for long-running loops across sessions, signals, stages, evidence, agenda views, and verification cycles.

The CLI is not an intelligent agent. It stores and validates state; external agents interpret signals, diagnose causes, plan work, execute stages, and decide semantic next steps.

## Background

The historical background brief is kept at `docs/openloop-cli-project-brief.md`.
It is normalized to current terminology, but the binding product contract lives
in this `docs/product/` directory.
