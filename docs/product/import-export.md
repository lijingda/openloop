# Import And Export Design

## Purpose

Import and export are first-class portability capabilities for OpenLoop workbench state.

They support:

- backend migration, such as moving from `workspace` to `user` or `git`;
- backup and restore;
- handoff between machines or environments;
- reviewable exported checkpoints outside the active state backend;
- recovery from backend-specific operational problems.

Import and export are distinct from backend sync. A backend may implement sync for its own transport, but OpenLoop export should produce a backend-agnostic package that can be imported into a different configured backend.

## Export Requirements

An export should capture enough state to recreate or inspect a workbench without depending on the source backend.

It should include:

- a manifest with export format version, generated time, project identity, source backend metadata, and schema versions;
- append-only events;
- current projections needed for efficient recovery and validation, including item relations;
- stage results, context-pack metadata, report metadata, and artifact references;
- checksums or equivalent integrity metadata where practical.

Backend-local secrets, machine-local paths, locks, pending transactions, caches, and temporary files must not be part of the portable export.

The export format should use JSON/JSONL as the canonical representation. A compressed archive may be supported as a packaging convenience, but the internal representation should stay inspectable and deterministic.

## Import Requirements

Import should write into the currently configured backend. Backend selection remains explicit; importing a package must not silently change the active backend.

Import should support a validation or dry-run path before mutation. The dry run should verify:

- export format version is supported;
- project identity matches or the caller has explicitly chosen a new project import path;
- object schemas are valid;
- event and projection consistency holds;
- importing would not replace active state without an explicit mode;
- required artifacts or references are present or clearly reported as missing.

The import mutation should be atomic from OpenLoop's perspective: either the destination backend reflects the imported state consistently, or the command fails without leaving partial active state.

## Conflict Posture

OpenLoop should not merge unrelated active state during import.

Import posture should be explicit:

- importing into an empty workbench is straightforward;
- replacing existing active state requires an explicit whole-state replace mode;
- merging two active histories is not a product goal.

When import cannot proceed safely, errors should be deterministic and should
suggest the next safe operation, such as exporting the current destination state
first, using dry-run output, or choosing an explicit replace mode.

`--replace` should be treated as a restore operation. It must validate the
package and destination, acquire the workbench lock, stage the imported state,
atomically swap the active state root contents, validate the resulting state,
and leave either the old state or the new state intact. It must not reconcile
events, deduplicate records, rewrite ids, or merge projections.

## Relationship To Backends

Backends store or transport active state. Import/export gives OpenLoop a backend-independent escape hatch.

This means:

- backend switching can be implemented as export from old backend, configure new backend, validate new backend, then import into the new backend;
- custom backends do not need to implement import/export themselves;
- backend sync remains a backend concern, while portable state movement remains an OpenLoop core concern.

## Non-Goals

- No backend-specific export format as the only portable representation.
- No silent import into an implicit backend.
- No semantic merging of conflicting loop items, signals, or stage results.
- No active-history merge or event-level reconciliation.
- No standalone snapshot command surface; export is the checkpoint artifact.
- No requirement that the first version support every artifact binary payload inline.
- No use of import/export as hidden execution planning or semantic closure logic.
