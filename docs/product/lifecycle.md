# Lifecycle Design

## Stage And Status

`stage` and `status` are separate fields.

Default stages:

```text
triaging
diagnosing
shaping
fixing_or_codifying
verifying
institutionalizing
monitoring
```

The stage names are canonical schema values, not project-management labels. Default product copy should present neutral stage classes:

```text
triaging = intake
diagnosing = understanding
shaping = shaping
fixing_or_codifying = changing
verifying = validating
institutionalizing = operationalizing
monitoring = observing
```

Stage classes are the stable loop-engineering semantics. The stage graph owns lifecycle correctness. Workflow profiles are advisory guidance presets that may rank next actions or present different recommended paths, but they must not introduce task, todo, assignment, claim, lease, subagent, execution-planning objects, or profile-specific hard workflow rules.

Default statuses:

```text
open
blocked
closed
```

`stage` describes where the loop is in the engineering lifecycle. `status` describes whether the loop is active, blocked, or closed.

The lifecycle is coding-first loop engineering with project-neutral state envelopes: a signal or concern enters durable tracking, gets understood, shaped when design boundaries matter, changed or codified outside the CLI, validated, operationalized, and observed. OpenLoop can track non-code loops that map to these stage classes, but it is not a general workflow engine and is not intended to model sprint planning, backlog ownership, implementation todo lists, subagent decomposition, staffing, scheduling, incident-management state machines, or Gantt-style project management.

## Workflow Profiles

OpenLoop supports workflow profiles as optional guidance presets, not workflow engines. The built-in profiles are:

```text
loop.standard
coding.standard
coding.bugfix
coding.feature
coding.refactor
coding.hotfix
coding.experiment
```

A workbench can configure a default workflow profile, and an item can override it. Profiles define recommended paths, next-action ranking, and explanatory guidance. They do not define allowed stage edges, files to edit, tests to run, PR strategy, todo decomposition, or agent assignment. Any transition that is legal in the global stage graph remains available regardless of profile.

The built-in default is `coding.standard`; `loop.standard` is available when a caller wants neutral guidance copy without changing the shared stage graph.

## Transition Graph

The stage model is a directed graph. It allows intentional feedback loops, but rejects arbitrary transitions.

Default stage graph:

```text
triaging -> diagnosing
diagnosing -> shaping
diagnosing -> fixing_or_codifying
diagnosing -> verifying
shaping -> fixing_or_codifying
shaping -> verifying
shaping -> diagnosing
fixing_or_codifying -> verifying
fixing_or_codifying -> diagnosing
verifying -> diagnosing
verifying -> fixing_or_codifying
verifying -> institutionalizing
verifying -> monitoring
institutionalizing -> monitoring
institutionalizing -> verifying
monitoring -> diagnosing
monitoring -> verifying
```

Representative profile paths:

```text
Standard loop: triaging -> diagnosing -> shaping -> fixing_or_codifying -> verifying -> institutionalizing -> monitoring
Bug fix: triaging -> diagnosing -> fixing_or_codifying -> verifying -> institutionalizing -> monitoring
Feature: triaging -> diagnosing -> shaping -> fixing_or_codifying -> verifying -> institutionalizing -> monitoring
Refactor: triaging -> diagnosing -> shaping -> fixing_or_codifying -> verifying -> institutionalizing
Experiment: triaging -> diagnosing -> shaping -> verifying
Hotfix: triaging -> diagnosing -> fixing_or_codifying -> verifying -> monitoring
```

## Transition Semantics

An edge in the transition graph means the transition is structurally allowed. Some edges may also require deterministic evidence fields.

Examples:

- `triaging -> diagnosing`: requires a reason and at least one linked signal or explicit item creation evidence.
- `diagnosing -> shaping`: requires a diagnosing stage result.
- `diagnosing -> fixing_or_codifying`: requires a diagnosing stage result.
- `diagnosing -> verifying`: requires a diagnosing stage result that recommends verification or no implementation change.
- `shaping -> fixing_or_codifying`: requires a shaping stage result, shaping evidence, or an artifact reference.
- `shaping -> verifying`: requires a shaping stage result that recommends verification or no implementation change.
- `shaping -> diagnosing`: requires a reason describing why shaping returned to understanding.
- `fixing_or_codifying -> verifying`: requires a fixing_or_codifying stage result or artifact reference.
- `fixing_or_codifying -> diagnosing`: requires a reason describing why change work reopened understanding.
- `verifying -> institutionalizing`: requires a verifying stage result.
- `verifying -> monitoring`: requires a verifying stage result.
- `verifying -> fixing_or_codifying`: requires a verifying stage result.
- `verifying -> diagnosing`: requires a reason describing why verification reopened diagnosis.
- `institutionalizing -> monitoring`: requires an institutionalizing stage result or artifact reference.
- `institutionalizing -> verifying`: requires an institutionalizing stage result, operationalizing evidence, or artifact reference.
- `monitoring -> diagnosing`: requires a new linked signal or explicit recurrence evidence.
- `monitoring -> verifying`: requires a reason and evidence reference.

These are structural checks. The CLI verifies that required fields and references exist; it does not judge whether the evidence is true or sufficient.

## Status Mutations

Status changes are separate commands:

```text
block
close
reopen
```

Status mutation does not imply a stage transition. For example, an item can be blocked while diagnosing, then reopened still in diagnosing.

`close` is a status mutation, not a lifecycle edge. A caller may close an open or blocked item from any current stage when active tracking should stop. That records a stop-tracking decision; it does not mean the item advanced to a later lifecycle stage or that OpenLoop judged the work successful.

Status transition rules:

```text
open -> blocked
blocked -> open
open -> closed
blocked -> closed
closed -> open
```

`blocked` means the item is active but cannot currently advance. A blocked item may receive linked signals, artifacts, context packs, and stage results, but stage transitions should require reopening first.

`closed` means normal mutation is frozen. Closed items should not accept stage transitions, stage results, signal links, evidence, artifacts, or tag changes. The primary allowed mutation is `reopen`, which changes status back to `open` while preserving the current stage unless a later explicit transition changes it.

If a new signal appears to be recurrence of a closed item, the agent must reopen the item first or create a new item, then link the signal. OpenLoop may show the closed item as a candidate in read-only agenda or search output, but it must not mutate a closed item by directly attaching the signal.

Closing from `blocked` is allowed with a reason, because a loop may be closed as no longer actionable.

Close mutations must include a generic disposition. Initial disposition vocabulary:

```text
resolved
duplicate
not_actionable
superseded
accepted_risk
externalized
```

The disposition describes why active tracking ended. It must not imply that the CLI has judged semantic success.

`resolved` means the external agent or human claims the loop was addressed. The CLI may require structural evidence such as a latest stage result or artifact reference, but it does not decide whether the evidence proves resolution.

`duplicate`, `superseded`, and `externalized` may record related objects, external tickets, owners, or systems through the close reason, evidence, artifacts, or `extensions` when they are known. Core close should not require a typed related reference for every non-`resolved` disposition; doing so would encourage agents to invent references when the honest record is simply "not tracked here" or "moved elsewhere." `externalized` means responsibility moved outside OpenLoop, such as to another system or team.

## Mutation Requirements

Lifecycle and status mutations must:

- use stable `id` or `key` selectors;
- reject invalid transitions;
- require an explicit reason;
- require a disposition for close mutations;
- append an audit event;
- capture before and after state;
- be atomic and lock-safe.

## CLI Boundary

The CLI validates whether a transition is structurally allowed. It does not decide whether the reason is semantically correct or whether the loop is truly ready for the next stage.
