# Resume Agent Work

Use this workflow when a new agent session starts with little or no prior chat
history.

The goal is to recover current state without guessing.

## 1. Confirm The Workbench

```bash
openloop status --json
openloop validate --check all --json
```

Check the resolved backend, project anchor, and state root. If these are not the
paths you expected, stop and correct the root or backend before mutating state.

## 2. Read The Agenda

```bash
openloop agenda list --json
```

The agenda is the safest starting point because it is derived from stored state.
It may point to unprocessed signals, stage-ready items, blocked items,
dependency blockers, validation issues, or background open items.

For a specific entry:

```bash
openloop agenda show <agenda-entry-id> --json
```

## 3. Inspect The Target Object

For an item:

```bash
openloop item show <item-id-or-key> --json
openloop item relation list <item-id-or-key> --direction all --json
openloop stage result show <item-id-or-key> --latest --json
```

For a signal:

```bash
openloop signal show <signal-id-or-key> --json
```

Read-only commands can help recover context. Mutating commands still require
exact stable selectors.

## 4. Generate Fresh Stage Context

If the next step is stage work, regenerate the context pack from current state:

```bash
openloop stage prepare <item-id-or-key> \
  --stage <current-stage> \
  --out context-pack.md \
  --json
```

The context pack should be the handoff document for the next external agent or
harness. It contains stored state, linked signals, item relations, recent
events, expected stage-result schema, and suggested stable commands.

## 5. Optional Preflight Before Mutation

Before submitting an authored file, you can preflight it without mutating state:

```bash
openloop contract show stage-result --stage <stage> --json
openloop check input stage-result <item-id-or-key> --file stage-result.json --json
```

`stage result submit` also validates shape, vocabulary, current stage, and item
status during mutation. Use `check input` for signal, item, stage-result,
evidence, and artifact files when you are unsure whether the JSON shape or
lifecycle state is acceptable.

## Safe Stop Rule

If selector resolution is ambiguous, validation is failing, the workbench root is
unexpected, or a lifecycle precondition is missing, stop and inspect. OpenLoop is
designed to fail closed so agents do not invent missing state.
