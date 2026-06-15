# OpenLoop CLI Design Overview

This document is the short navigation entry for the OpenLoop CLI design. The detailed product design is split by topic under `docs/product/` so future changes can stay focused and reviewable.

## Canonical Product Docs

- `docs/product/index.md`: design map and current source-of-truth index.
- `docs/product/decision-log.md`: confirmed decisions, adjustments, and rejected directions.
- `docs/product/glossary.md`: shared vocabulary for product and implementation discussions.
- `docs/product/principles.md`: product boundary, agent-facing principles, and red lines.
- `docs/product/domain-model.md`: core objects, identity, selectors, and recall fields.
- `docs/product/signal-workflow.md`: signal disposition, linking, dedupe, and recurrence behavior.
- `docs/product/lifecycle.md`: stage/status model and transition graph.
- `docs/product/selectors.md`: stable selector rules and key immutability.
- `docs/product/storage.md`: pure file storage and JSON/JSONL canonical format.
- `docs/product/state-backends.md`: built-in backend choices, custom backend command protocol, and backend validation.
- `docs/product/consistency.md`: locking, atomic writes, projections, events, and idempotency.
- `docs/product/agenda.md`: deterministic next-work views for external agents.
- `docs/product/context-contracts.md`: context-pack and stage-result contracts.
- `docs/product/validation.md`: validation check categories and output shape.
- `docs/product/json-api.md`: stable `--json` response envelope, metadata, and error contract.
- `docs/product/command-surface.md`: command surface and acceptance criteria.

## Background Brief

The original project brief has been copied into this repository at `docs/openloop-cli-project-brief.md`.

## Technical Plan

- `docs/technical/implementation-plan.md`: implementation architecture,
  TypeScript/npm distribution decision, open-source project structure, staged
  coding plan, and test/release posture.

## Current Short Form

- OpenLoop is an agent-facing loop engineering state kernel.
- The CLI owns deterministic state, schemas, selectors, signal disposition, lifecycle validation, append-only events, atomic writes, agenda views, context packs, stage-result attachment, JSON API contracts, and stable reports.
- The CLI does not own model calls, prompt logic, semantic interpretation, root-cause analysis, execution planning, or subagent decomposition.
- Signals are first-class objects with disposition and lineage.
- Stored major objects use machine `id` and readable `key`.
- Lifecycle uses a directed stage graph plus separate status field.
- Canonical on-disk state is file-backed JSON/JSONL. YAML is input convenience only.
