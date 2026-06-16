# OpenLoop Documentation

This is the user-facing documentation entry point for OpenLoop.

OpenLoop is a deterministic CLI state kernel for agent-assisted engineering
loops. It stores durable loop state so external agents can resume, inspect,
validate, and hand off work without depending on prior chat history.

## Start Here

1. [`getting-started.md`](getting-started.md): run a complete local loop with
   copy-paste JSON inputs.
2. [`concepts.md`](concepts.md): learn the core nouns: signal, loop item,
   item relation, lifecycle stage, evidence, artifact, stage result, agenda,
   and context pack.
3. [`workflows/resume-agent-work.md`](workflows/resume-agent-work.md): recover
   useful next steps after context loss or handoff.

## Common Workflows

- [`workflows/process-new-signal.md`](workflows/process-new-signal.md): ingest a
  new input and decide whether to create, link, ignore, or supersede.
- [`workflows/handoff-between-agents.md`](workflows/handoff-between-agents.md):
  generate a context pack and submit a stage result.
- [`workflows/validate-and-recover.md`](workflows/validate-and-recover.md):
  validate workbench state and recover from bad input.

## Reference

- [`reference/commands.md`](reference/commands.md): command families and common
  invocations.
- [`reference/schemas.md`](reference/schemas.md): minimal accepted JSON inputs.
- [`reference/backends.md`](reference/backends.md): how to choose `workspace`
  or `user` state.

## Development And Product Design

The existing design documents are still active and useful for contributors.
They are intentionally kept separate from the user-facing path:

- [`product/index.md`](product/index.md): product design map.
- [`product/principles.md`](product/principles.md): product principles,
  ownership boundaries, and red lines.
- [`technical/implementation-plan.md`](technical/implementation-plan.md):
  implementation architecture and staged plan.
- [`technical/release.md`](technical/release.md): version source of truth,
  GitHub Release automation, and npm trusted publishing setup.

When changing command behavior, schemas, lifecycle semantics, state storage, or
agent-facing recovery surfaces, read the relevant product design documents
before editing.
