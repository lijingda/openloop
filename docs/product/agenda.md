# Agenda And Next Work

## Purpose

OpenLoop should give external agents a deterministic way to find the next useful work without reading every object or inventing hidden planning logic.

Agenda output is a structured workbench view. It is not an execution plan, priority oracle, scheduler, or agent decomposition model.

Agenda does not provide claim or lease semantics. If an external orchestrator runs agents concurrently, it should coordinate by issuing an explicit mutating command before starting long-running work and by handling deterministic stale-state failures. OpenLoop keeps those mutations atomic and state-machine checked, but it does not add a separate task assignment layer.

## Agenda Sources

Agenda views should be derived from stored state:

- unprocessed signals;
- linked signals that indicate recurrence;
- open loop items by stage and status;
- blocked items;
- items with active declared dependency relations;
- items with stale activity;
- items whose current stage is missing an expected stage result;
- items with latest stage results that recommend a structural transition;
- items in monitoring with recurrence evidence;
- validation or backend issues that block safe mutation.

The CLI may classify why an entry appears in the agenda using deterministic state predicates. It must not decide whether the underlying problem is important, whether a diagnosis is true, or which implementation strategy is best.

## Suggested Commands

```bash
openloop agenda list --json
openloop agenda list --include-background --json
openloop agenda list --stage verifying --json
openloop agenda list --kind unprocessed_signal --json
openloop agenda show <agenda-entry-id> --json
```

By default, `agenda list` returns actionable entries only. Broad open-item context is available through `openloop agenda list --include-background --json` or `openloop report open --json`. Agents should prefer agenda commands when they need next-work entries, and reports when they need inventory.

## Entry Shape

Agenda entries should have a stable JSON shape so agents can sort, filter, and select follow-up commands.

```json
{
  "id": "agenda_01JZ9Q8Y7N2M4K6P0R3S5T7V9X",
  "kind": "stage_ready",
  "reason_code": "stage_result_recommends_transition",
  "object_type": "item",
  "object_id": "item_01JZ9K3Q4T8M9A4QY7M5R1P0ZK",
  "object_key": "loop-20260611-reply-drift",
  "stage": "verifying",
  "stage_class": "validating",
  "workflow_profile": "coding.bugfix",
  "status": "open",
  "actionable": true,
  "summary": "Latest verifying result recommends institutionalizing.",
  "suggested_commands": [
    "openloop agenda show agenda_01JZ9Q8Y7N2M4K6P0R3S5T7V9X --json",
    "openloop stage result show loop-20260611-reply-drift --latest --json",
    "openloop item transition loop-20260611-reply-drift --to institutionalizing --reason <reason>"
  ],
  "updated_at": "2026-06-11T14:30:00+08:00"
}
```

## Entry Kinds

Initial agenda kind vocabulary should stay small and generic:

```text
validation_blocker
unprocessed_signal
monitoring_recurrence
blocked_item
dependency_blocker
stage_ready
stale_item
stage_work
open_item
```

`dependency_blocker` is derived from active outgoing `depends_on` item relations. It is a structural reminder that an explicit predecessor relation exists; it is not a semantic priority judgment and does not tell the agent how to solve either loop.

`open_item` is background context and is omitted from default agenda output unless `--include-background` is set or the caller filters directly with `--kind open_item`. The other kinds are actionable structural prompts derived from state. Item entries may expose workflow profile, workflow guidance role, stage class, item relation summaries, and allowed transition guidance so agents can recover state safely. Workflow guidance must make clear that profiles rank recommendations only and do not restrict globally allowed transitions. Core OpenLoop should avoid project-specific categories such as code review, customer support, incident response, experiment analysis, implementation todos, or subagent assignments.

## Ordering

Default ordering should be deterministic and explainable:

1. validation issues that block safe mutation;
2. unprocessed or recurring signals;
3. blocked items;
4. dependency blockers;
5. stage-ready items;
6. stale open items;
7. stage-work items;
8. background open items when included.

Within a group, entries should sort by `updated_at` descending, then by `id` ascending as a stable tie-breaker. Entries without `updated_at` should sort after entries with timestamps in the same group, then by `id` ascending. The CLI should not compute semantic priority.
