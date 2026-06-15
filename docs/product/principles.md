# Product Principles

## Purpose

OpenLoop is an agent-facing CLI for loop engineering. It provides durable project state so agents can manage long-running loops across sessions, signals, agenda views, stages, evidence, verification, monitoring, and closure.

The CLI is one part of the loop engineering system. It is not the model runtime and not the execution harness. Its job is to make loop state explicit, queryable, auditable, and recoverable.

The CLI binary name is `openloop`. Use "loop" for domain concepts, not as the command name.

## Product Scope Principles

- OpenLoop is coding-first, but its core state envelopes, stage classes, required schemas, evidence requirements, and command flows should remain project-type neutral where practical. Coding projects are the primary use case, but core design must not make coding-specific data mandatory or needlessly degrade non-code loop tracking.
- OpenLoop should adapt to different iteration workflows and development modes through the shared stage graph, generic loop state, advisory profile guidance, optional extensions, evidence and artifact records, and explicit backend locality. It should not make one team's process mandatory in the core model.
- Domain-specific strength belongs in optional evidence, artifacts, extensions, reports, integrations, or external agents, not in mandatory core state.
- A zero-background agent should be able to explore an existing OpenLoop workbench and reconstruct the important project state without prior chat history or private memory.
- OpenLoop should assume agents have uneven reasoning ability. The product should favor explicit recovery surfaces, low-step flows, stable summaries, and deterministic suggestions over intricate command combinations that require a strong agent to infer intent.
- Error and recovery guidance is an agent-safety mechanism. When an agent is blocked by invalid input, unsafe state, selector ambiguity, lifecycle preconditions, backend locality, or schema drift, OpenLoop should return enough structured guidance for the agent to choose the next safe read or corrective command without inventing hidden state.

## CLI Owns

- Object schemas and validation.
- Machine IDs and readable keys.
- Selector resolution.
- State-machine transition validation.
- Signal disposition and lineage tracking.
- Append-only events.
- Atomic writes and workbench locking.
- Query, list, show, search, agenda, and report projections.
- Context-pack rendering from stored state.
- Stage-result validation and attachment.
- Versioned JSON output contracts.
- Recovery-oriented errors, validation issues, and suggested stable follow-up commands.

## External Agents Own

- Interpreting unstructured signals.
- Deciding whether a signal matters.
- Deciding signal disposition semantics.
- Choosing whether to create, link, ignore, supersede, transition, block, close, or reopen a loop item.
- Diagnosing causes.
- Planning and executing work.
- Splitting work across subagents or harnesses.
- Writing explanations, hypotheses, and stage results.
- Deciding semantic next steps after reading CLI state.

## Interface Principles

- Commands are non-interactive by default.
- `--json` is a versioned agent API, not an afterthought.
- Errors are deterministic and actionable.
- Error responses should be recovery-oriented: they should explain what failed structurally, identify the safest next inspection or correction commands, and include candidate objects or valid values when that reduces agent guesswork.
- Mutating commands require stable selectors and record audit events.
- Lifecycle and status mutations require explicit reasons.
- Read-only commands may help with memory recovery through search and unique fuzzy matches.
- State operations must be atomic and lock-safe.
- Workbench root resolution must be explicit and visible in structured output.
- State backend selection must be explicit; OpenLoop should not hide workspace-local, user-local, or collaboration-ready storage choices behind a silent default.
- Agent use cost is a product constraint: command flows, schemas, backend protocols, and validation output should minimize the reasoning an external agent needs to choose the next safe action.
- Reducing agent input cost should mean reducing guesswork and unsafe branching, not adding a template taxonomy that agents must choose from or maintain.
- Prefer small, boring, composable commands over precise but intricate interfaces that require agents to infer hidden state or remember many special cases.
- Read commands should be useful recovery surfaces: they should expose enough names, summaries, lifecycle state, references, recent events, blockers, and suggested stable commands for an agent to continue safely.

## Red Lines

- Do not add model calls to CLI commands.
- Do not add prompt templates or model-provider configuration.
- Do not hide reasoning inside command execution.
- Do not let the CLI decide semantic truth, root cause, fix strategy, quality judgment, or whether a loop is truly solved.
- Do not introduce internal task, subtask, agent-run, or subagent-decomposition objects into the CLI state model.
- Do not use fuzzy matching for mutating commands.
- Do not make YAML canonical on disk.
- Do not require a server, UI, hosted service, network access, or model key for the core CLI.
- Do not push implementation complexity into the agent-facing surface when it can remain behind deterministic commands, context packs, validation, or reports.
- Do not make a coding-specific optimization mandatory in core if it weakens OpenLoop's usefulness for non-code projects.
