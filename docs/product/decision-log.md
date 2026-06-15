# OpenLoop Decision Log

This file records product decisions from design discussion. Keep it factual and concise. Current design details live in the topic files next to this log.

## 2026-06-15

### Explicit Item Relations

Decision: Add first-class item relations as explicit structural edges between loop items.

Rationale: Loop engineering often involves a graph of related loops, not only independent single-loop state. The core needs enough structure to recover dependencies, scope relationships, replacement, and context without forcing agents to encode those relationships in free text.

Implication: Item relations are optional and caller-declared. Active outgoing `depends_on` relations produce dependency-blocker agenda entries and prevent `close --disposition resolved` until satisfied or waived. Relations must not introduce task, subtask, owner, assignment, deadline, priority, scheduling, automatic dependency inference, or cascading lifecycle behavior.

### Profiles Are Advisory Guidance

Decision: Workflow profiles are guidance presets for recommended paths, next-action ranking, and explanatory copy. The global stage graph owns transition legality and structural evidence requirements.

Rationale: Profile-specific allowed edges would make OpenLoop drift toward an unbounded workflow-template catalog across coding, incident, research, operations, content, and other project modes. A strong shared stage graph keeps the durable state kernel simple, while advisory profiles still reduce agent reasoning cost for common coding modes.

Implication: A transition that is legal in the global stage graph remains available regardless of profile. Built-in profiles may rank or explain next actions, but they must not become custom workflow engines. `coding.standard` remains the default because coding is the primary use case; `loop.standard` is available as an optional neutral guidance preset.

### Workflow Profiles And Shaping Stage

Decision: Add a `shaping` lifecycle stage and built-in coding workflow profiles while keeping profile semantics at the loop-state level.

Rationale: New feature development, refactoring, experiments, and design-heavy changes need a durable place to record design boundaries, non-goals, acceptance criteria, compatibility constraints, and validation approach before external implementation work. Without this, `diagnosing` becomes overloaded and bug-centric.

Implication: Workbenches can configure a default workflow profile, and items can inherit or override it. Profiles expose recommended paths, stage classes, transition ranking, and structural evidence guidance. Profiles must not introduce implementation todos, task decomposition, subagent assignments, claim/lease semantics, test commands, execution-harness behavior, or profile-specific transition legality into OpenLoop state.

### Advisory Stage Guidance

Decision: Stage-specific guidance should be advisory templates, not hard schema requirements.

Rationale: Teams validate and operationalize work differently. For example, a validating stage may use test output, reviewer acceptance, a smoke check, a metric sample, or a simple sign-off. Requiring stage-specific fields would make OpenLoop enforce team process instead of preserving durable loop state.

Implication: The core stage-result schema remains generic: `stage`, `outcome`, and `summary` are required; evidence, artifacts, recommendations, and extensions carry richer project-specific records. Context packs may render neutral stage objectives and optional result guidance to reduce weak-agent omissions.

### Neutral Stage Interpretation

Decision: Keep canonical stage values stable while presenting neutral labels and examples for bug, feature, and refactor loops.

Rationale: The existing stage values are already part of the JSON and command contract, but some names read as bug-centric. Neutral labels such as intake, understanding, changing, validating, operationalizing, and monitoring make the same lifecycle usable for coding loop engineering beyond defect fixing.

Implication: Product copy should describe the lifecycle as loop engineering, not full project management. OpenLoop should not introduce sprint, backlog, assignment, subtask, or project-scheduling objects to make feature work fit.

### Actionable Agenda Defaults

Decision: `agenda list` should default to actionable next-work entries and expose background `open_item` inventory only when requested.

Rationale: Mixing "what can I act on now" with "what is open somewhere in the workbench" increases cold-start cost for agents and makes weak agents chase passive inventory.

Implication: Background open-item entries require `--include-background` or an explicit `--kind open_item` filter. Status counts and default agenda output should use the same actionable-entry logic.

### Read-Only Search Recovery

Decision: Item and signal search should be read-only recovery surfaces over stable stored text.

Rationale: Large workbenches need more than list/show to recover relevant objects, but fuzzy matching must not leak into mutation semantics.

Implication: `item search` and `signal search` can help agents find candidates, while mutating commands continue to require exact `id` or `key` selectors and deterministic preconditions.

## 2026-06-12

### Explicit Workbench State Locality

Decision: OpenLoop state locality is explicit and backend-dependent, not hidden behind Git behavior.

Rationale: Some users want worktree-local state under the discovered `.openloop/` anchor and accept that Git branches or worktrees may carry different loop state. Other users want shared state across worktrees. Both are valid as long as the active state root is explicit and visible.

Implication: The `workspace` backend may store active state under the current worktree or project anchor. The `user` and `git` backends are available when users want state shared across branch or worktree operations. JSON responses should report the resolved backend, project anchor, and active state root so agents can detect which state they are using.

### Exported Checkpoints Instead Of Snapshot Commands

Decision: OpenLoop should not add a separate snapshot command surface. Exported
portable packages are the checkpoint, backup, review, and restore artifact.

Rationale: A snapshot command would duplicate the value of export while adding
another state artifact for agents to distinguish. A backend-agnostic export is
already inspectable, copyable, archivable, and suitable as a restore point.

Implication: Active workbench state remains separate from exported checkpoint
packages. Product docs should describe backup and review flows through
`openloop export`, not through standalone snapshot commands.

### State Backend Options

Decision: OpenLoop should support a state backend abstraction with three built-in backend types first: `workspace`, `user`, and `git`.

Rationale: These cover local project state, user-local state stable across branch and worktree operations, and code-project collaboration without immediately turning OpenLoop into a general remote storage platform.

Implication: Backend selection is explicit configuration behind the `.openloop/` project anchor. OpenLoop core continues to own schemas, lifecycle rules, idempotency, validation, context packs, and event/projection consistency.

### Required Backend Configuration

Decision: State backend configuration is required. OpenLoop must not silently choose a default backend.

Rationale: Backend choice controls whether active state is workspace-local, user-local, or collaboration-ready. A silent default can make agents or users store state in the wrong place and only discover the mismatch later.

Implication: `openloop init` should require an explicit backend choice or configured custom backend. Commands that cannot resolve a configured backend should fail with deterministic guidance explaining the built-in options and their tradeoffs.

### Import And Export Portability

Decision: OpenLoop should support backend-agnostic import and export as first-class state portability capabilities.

Rationale: Backend choice should not trap a project. Users need a predictable path for backend migration, backup/restore, handoff across machines, and reviewable checkpoint packages independent of whether active state currently lives in `workspace`, `user`, `git`, or a custom backend.

Implication: Export should produce a stable, inspectable OpenLoop state package using JSON/JSONL internally. Import should target the explicitly configured backend, support validation or dry-run before mutation, and avoid silent replacement or backend changes.

### No Active History Merge

Decision: OpenLoop should not support active workbench history merge as a core
product capability.

Rationale: Merging two active workbench histories would require reconciling
event order, projections, idempotency records, lifecycle transitions, and
possibly semantic intent. That turns a deterministic state kernel into a
semantic judge.

Implication: Import into a non-empty destination must fail unless the caller
uses an explicit whole-state replace mode. Replace is not merge: it atomically
swaps active state with the imported package after dry-run validation and should
guide the caller to export the current destination first.

### Custom Backend Command Protocol

Decision: Custom backends should initially be CLI command protocol extensions, not in-process plugins.

Rationale: A command protocol lets users implement backends with shell scripts, Python, Go, Node, or internal tools without depending on an OpenLoop SDK or runtime plugin ABI.

Implication: OpenLoop invokes configured backend commands and consumes JSON output. The first custom backend modes should be root resolution and materialized sync. Full fine-grained storage drivers are future scope.

### Backend Validation

Decision: OpenLoop must be able to validate a configured backend before relying on it for mutations.

Implication: Validation checks backend protocol usability, state-root preparation, structural state access, locking or sync capability, and revision/conflict metadata where relevant. It does not certify backend security, implementation quality, or semantic correctness.

### Explicit Backend Sync

Decision: Sync-capable backends should use explicit sync commands, initially `openloop sync status`, `openloop sync pull`, and `openloop sync push`.

Rationale: Hidden backend sync can make loop state ambiguous. For loop engineering, operating on stale or partially synchronized state is more dangerous than failing loudly.

Implication: Shared backend problems fail closed. If validation, pull, push, revision comparison, or conflict detection fails, OpenLoop should return a deterministic error and avoid silently continuing against unexpected local state.

### First-Class Evidence And Artifacts

Decision: Evidence and artifacts are first-class records attached to loop items.

Rationale: Code projects and other long-running work need to append command output, files, URLs, metrics, review notes, external objects, reports, and other durable records across multiple stages. Stage results should summarize stage execution, not become the only storage surface for supporting records.

Implication: OpenLoop should provide evidence/artifact add, list, and show commands. The schemas should be generic envelopes with stable fields such as kind, summary, ref, status, producer, checksum, metadata, and extensions. Domain-specific details stay optional.

### Closed Recurrence Requires Reopen

Decision: A new signal must not be directly linked to a closed item.

Rationale: Closed state should remain frozen except for explicit reopen. Recurrence should be an intentional lifecycle decision, not an implicit mutation caused by signal ingestion.

Implication: If a signal appears to recur a closed item, agents should inspect the candidate relationship, reopen the item with a recurrence reason or create a new item, then link the signal. Read-only views may surface the closed item as a candidate.

### Agent Use Cost Constraint

Decision: OpenLoop design must minimize external-agent reasoning and operation cost.

Rationale: The CLI exists to make long-running loop work recoverable for agents. Overly precise or intricate command surfaces, schemas, backend protocols, or validation rules can make agents harder to steer and more likely to misuse the tool, even if the underlying model is theoretically cleaner.

Implication: Prefer boring, explicit, low-step flows with deterministic outputs. Keep implementation complexity behind the CLI boundary, context packs, reports, and validation. Avoid exposing fine-grained implementation knobs unless they materially reduce agent ambiguity or user burden.

### Project-Type Neutrality

Decision: OpenLoop core should remain project-type neutral.

Rationale: Coding projects are an important use case, but OpenLoop should also work for non-code projects. Optimizing the core state model or required command flow for coding-specific behavior can make the product less useful in other domains.

Implication: Coding-specific data belongs in evidence, artifacts, extensions, integrations, reports, or external agents. Core schemas, lifecycle rules, stage results, validation, and closure semantics should stay generic unless a domain-specific requirement is optional.

### Zero-Background Agent Recovery

Decision: OpenLoop should support takeover by an agent with no prior project context.

Rationale: Long-running loop work may cross chat sessions, compaction boundaries, machines, users, or agents. A new agent should be able to explore the workbench and reconstruct the important state through OpenLoop itself.

Implication: Read commands, agenda views, reports, context packs, and JSON output should expose enough names, summaries, lifecycle state, linked signals, evidence references, recent events, blockers, and suggested stable commands for safe continuation.

### Uneven Agent Capability Baseline

Decision: OpenLoop should assume not every agent using it has strong reasoning ability.

Rationale: A design that is precise but intricate can reduce real-world agent effectiveness if agents must infer too much state, remember many special cases, or compose long command chains without clear recovery information.

Implication: Prefer concise command flows, explicit flags, stable output envelopes, deterministic guidance, and validation suggestions. Avoid making normal usage depend on complex interpretation of backend internals, lifecycle subtleties, or project-specific conventions.

### Agenda Views

Decision: OpenLoop should provide deterministic agenda or next-work views derived from stored state.

Rationale: External agents need a reliable cold-start surface for automation and resumed sessions. An open-item report is useful, but it does not directly expose unprocessed signals, blocked items, stale items, validation blockers, or stage-ready items.

Implication: Agenda entries are read-model projections, not task objects or execution plans. The CLI may classify entries using structural state predicates, but it must not compute semantic priority or choose implementation strategy.

### No Core Claim Or Lease Protocol

Decision: OpenLoop should not add a separate claim or lease protocol to agenda entries in the core design.

Rationale: Agenda is a read model. Work coordination should happen through explicit, atomic mutations such as lifecycle transitions, block/close/reopen, signal disposition, or stage-result submission. The workbench lock and state-machine checks make competing mutations deterministic.

Implication: Agents or external orchestrators that dispatch work concurrently must coordinate by issuing a mutating command before starting long-running work, and handle deterministic failures from stale state. OpenLoop should not introduce task, assignment, claim, or lease objects for this purpose.

### Signal Disposition Workflow

Decision: Signals need a generic disposition workflow covering unprocessed, linked, ignored, duplicate, and superseded states.

Rationale: Signals are first-class loop inputs, and automations may repeatedly ingest related inputs. Without disposition, agents cannot distinguish new work from already-handled, intentionally ignored, or duplicate signals.

Implication: Signal disposition mutations require reasons and audit events. Signal dedupe keys remain separate from command idempotency keys.

### Generic Stage Result Contract

Decision: Stage results should use a small generic core plus project-specific extensions.

Rationale: OpenLoop should work across many project types, not only software engineering test workflows.

Implication: Core fields stay minimal and generic: stage, outcome, summary, evidence, artifacts, recommendations, blockers, confidence, idempotency metadata, and extensions. Evidence may reference any durable project record. Provenance, verifier, maker/checker, review, harness, or domain-specific workflow data belongs in evidence, audit metadata, or extensions rather than required core fields.

### Close Disposition

Decision: Closing a loop item requires a generic close disposition in addition to a reason.

Rationale: Closing can mean resolved, duplicate, not actionable, superseded, accepted risk, or externalized. Treating close as synonymous with verified success would make the CLI too domain-specific and too easy to misuse.

Implication: OpenLoop records why active tracking ended, but non-`resolved` close cases should not require typed related references in core schema. Known related objects or external systems can be recorded in the reason, evidence, artifacts, or extensions. OpenLoop does not judge whether the semantic reason is correct.

### JSON API Contract

Decision: `--json` output is a versioned API contract with a shared response envelope and stable error codes.

Rationale: Agents and scripts need predictable fields for branching, retries, candidate selection, idempotency handling, and root-drift detection.

Implication: JSON output uses a common success/error envelope with `ok`, `data` or `error`, `meta`, and `warnings`. Schema changes require compatibility rules and tests.

### Root Override

Decision: Workbench discovery should be overrideable with `--root` and `OPENLOOP_ROOT`.

Rationale: Agent scripts, CI jobs, nested directories, and non-standard project layouts need deterministic root selection.

Implication: `--root` takes precedence over `OPENLOOP_ROOT`; JSON responses should report the resolved project anchor and active state root.

### Optional Idempotency And Non-Semantic Dedupe

Decision: Idempotency is a caller-controlled retry affordance, not a required semantic dedupe rule.

Rationale: Two signals or mutations may look similar while representing distinct real-world occurrences. The CLI should not collapse them unless the caller explicitly uses the same idempotency key for the same request retry or performs an explicit disposition such as duplicate or superseded.

Implication: Mutating commands support idempotency keys and deterministic conflict handling when keys are provided. They should not require idempotency for every mutation, infer duplicate semantics from similar content, or automatically suppress repeated-looking signals. Agents can use list/show/search and signal disposition commands to decide how to handle possible duplicates.

## 2026-06-11

### CLI Name

Decision: The project name and CLI binary name are both `openloop`.

Rejected: `loop` as the CLI binary name, because it does not match the repository/project name and would create ambiguity between the product command and the domain term "loop".

Implication: Command examples and implementation entry points should use `openloop`, while domain concepts such as loop engineering, loop item, and loop event remain unchanged.

### Agent-Facing Project State

Decision: OpenLoop is a loop engineering project-state tool for agents, not a personal local task manager.

Implication: Product language should avoid "single-agent" and "multi-agent" modes. Concurrency is an implementation requirement because project state may have concurrent readers or writers.

### CLI Boundary

Decision: The CLI is a deterministic state kernel, not an intelligent agent.

Implication: No model calls, prompt templates, provider configuration, hidden reasoning, root-cause analysis, execution planning, semantic closure decisions, or subagent decomposition belong inside CLI command execution.

### Signals Are First-Class

Decision: OpenLoop includes `signal` as a first-class object.

Implication: The first usable loop path must preserve signal lineage instead of starting only from loop items.

### Readable Selector Name

Decision: Use `key` for the readable stable selector.

Rejected: `handle`, because it can be confused with resource handles, social handles, or process-specific handles.

Implication: New schemas and command docs should use `id` plus `key`. Stored major objects always have both. Create commands may generate `key` if input omits it.

### Lifecycle Model

Decision: Lifecycle is a directed state machine, not a strictly linear pipeline and not arbitrary free-form stage mutation.

Implication: `stage` and `status` are separate. Stage transitions must match the allowed graph; lifecycle/status mutations must record a reason.

### Storage Engine

Decision: Use pure file-backed state, not SQLite, as the canonical storage design.

Rationale: File state is easier to inspect, review, copy, archive, and commit when appropriate. SQLite would improve transactions and querying, but is less friendly for repository workflows and premature before the state protocol is mature.

### Canonical Format

Decision: Canonical on-disk state is JSON/JSONL.

Implication: YAML may be accepted as an input convenience for authored files, but YAML must not be the canonical projection or event format. This avoids implicit typing, parser differences, and unstable agent parsing behavior.

### Workbench Initialization And Discovery

Decision: `openloop init` creates the workbench at `.openloop/` under the current working directory. Later commands discover the workbench by walking upward from the current directory until they find `.openloop/`.

Implication: Agents can run OpenLoop commands from project subdirectories without passing a root every time. Commands should also support an explicit root override for scripts and unusual layouts.

Update: The 2026-06-12 explicit workbench state locality and required backend configuration decisions narrow this: `.openloop/` is the project anchor and discovery point, while mutable active state locality depends on an explicitly configured backend. `openloop init` must not silently choose a default backend.

### Key Immutability And Selector Safety

Decision: `key` is immutable after creation. Mutating commands accept only exact `id` or exact `key`.

Implication: Read-only commands may offer fuzzy memory recovery, but write commands must fail rather than mutate on partial, name-based, summary-based, tag-based, or ambiguous selectors.

### Events, Projections, And Consistency

Decision: Events are the append-only audit history, while projection files are the canonical current state used by read commands.

Implication: A valid mutation updates both under the workbench lock. If events and projections disagree, validation reports the workbench as inconsistent and mutating commands should fail until the inconsistency is handled.

### Idempotent Mutations

Decision: Mutating commands support idempotency keys.

Implication: Repeating the same command with the same idempotency key and request fingerprint should return the original result. Reusing an idempotency key with a different request fingerprint should fail.

### Context And Validation Contracts

Decision: Context packs, stage results, and validation output need explicit contracts before implementation.

Implication: Context packs must include deterministic recovery sections and expected stage-result schema. Validation supports named checks plus `all`.

### Reliability Contract Is Product Design

Decision: Locking, atomic writes, idempotency, and event/projection consistency are product-level reliability contracts for an agent-facing CLI, even though their implementation is engineering-heavy.

Implication: These behaviors should be designed before implementation because agents may retry commands, run from scripts, and overlap with other processes.

### Product Design Before Implementation Scope

Decision: Product design should describe the intended OpenLoop behavior without forcing every topic through an MVP lens.

Implication: First implementation scope can be selected later from the complete design. Product docs should avoid treating "MVP" as the main organizing principle.
