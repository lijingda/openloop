# OpenLoop Agent Instructions

OpenLoop is an agent-facing loop engineering state kernel. Treat the CLI as project infrastructure for durable loop workbench state, not as a personal task manager and not as an intelligent agent.

## Required Reading

Before non-trivial product, documentation, or implementation work, read:

- `docs/product/index.md` for the product design map.
- `docs/product/principles.md` for product principles, ownership boundaries, interface principles, and red lines.
- The relevant topic file under `docs/product/` for the area being changed.

For any change that affects product functionality, command behavior, schemas,
state model, lifecycle rules, agent-facing recovery surfaces, or other loop
engineering logic, read `docs/product/principles.md` first and treat its Red
Lines as product iteration boundaries.

Read `docs/product/decision-log.md` when a change proposes or depends on a
product decision, revisits or reverses an existing direction, introduces or
removes a core object or workflow, changes command/state/lifecycle semantics, or
otherwise risks crossing a previously rejected direction. Treat it as design
history and anti-regression context, not as the current canonical contract when
a topic file has newer detail.

Keep this file as a compact entry point. Put detailed product design in `docs/product/` instead of expanding `AGENTS.md` indefinitely.

## Non-Negotiable Boundaries

The list below is a compact harness summary. `docs/product/principles.md` is
the canonical source for product principles and Red Lines; if the two drift,
update the product principles first and then reflect the operational summary
here.

- Keep intelligence outside the CLI: no model calls, prompt templates, provider configuration, hidden reasoning, semantic truth decisions, or execution planning.
- Keep the state model at loop-engineering level: no internal task, subtask, subagent, or execution-decomposition objects.
- The CLI binary name is `openloop`; use "loop" only for domain concepts such as loop item, loop event, and loop engineering.
- Use `key` for readable stable selectors in new schemas and command docs; do not reintroduce `handle`.
- Treat `key` as immutable after creation unless a future explicit audited alias or rename design is accepted.
- Mutating commands must use stable `id` or `key` selectors, not fuzzy matching.
- Mutating commands must support idempotent retry semantics.
- Canonical on-disk state must be JSON/JSONL. YAML is allowed only as an input convenience.
- Workbench state is pure file-backed project state, protected by atomic writes and locking.

## Implementation Workflow

For non-trivial product, documentation, or coding tasks:

1. Convert the request into acceptance criteria and explicit non-goals before implementation.
2. Read the relevant project context and design documents first.
3. Before editing, give a brief design: files or modules to change, boundaries to preserve, and planned verification.
4. Implement with focused tests or documentation checks tied to the acceptance criteria.
5. Self-review the diff for bugs, architecture violations, unnecessary abstraction, missing tests, and unrelated changes.
6. Before final delivery, run verification appropriate to the change scope and provide an evidence summary.
7. For large or risky work, split into staged, reviewable increments.

## Product Manual Sync

For any change that affects product functionality, command behavior, schemas,
state model, lifecycle rules, backend locality, agent-facing recovery surfaces,
or public workflows, review the user-facing product manual in the same change.

The product manual includes `README.md`, `docs/index.md`,
`docs/getting-started.md`, `docs/concepts.md`, `docs/workflows/`, and
`docs/reference/`.

Update those files when the user-facing contract or recommended workflow
changes. If no product-manual update is needed, state that explicitly in the
final evidence summary.

Do not remove or obsolete `docs/product/`; those documents remain the product
design source for development. Keep the product design docs and user-facing
manual consistent.

## Verification Policy

Default verification for non-trivial code changes is:

```bash
npm run typecheck
npm run lint
npm test
```

Use narrower verification only when the scope is narrower and explain it in the
final evidence summary:

- Documentation-only changes: review the diff and run `git diff --check` on the
  edited Markdown files. Run executable examples only if the edit changes them.
- Focused code changes: run `npm run typecheck`, `npm run lint`, and the lowest
  relevant test layer or focused test command that proves the affected contract.
- Test-only changes: follow `tests/AGENTS.md` for layer selection, and avoid
  running both every individual test layer and `npm test` unless diagnosing a
  failure.
