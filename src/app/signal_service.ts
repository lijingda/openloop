import { resolve } from "node:path";

import { OpenLoopError } from "../domain/errors.js";
import { requestFingerprint } from "../domain/fingerprint.js";
import { makeId } from "../domain/ids.js";
import { makeReadableKey } from "../domain/key.js";
import { assertReason } from "../domain/lifecycle.js";
import type { WorkbenchMeta } from "../domain/response.js";
import type { ItemProjection } from "../domain/schemas/item.js";
import {
  signalDispositionSchema,
  signalInputSchema,
  type SignalDisposition,
  type SignalDispositionRecord,
  type SignalInput,
  type SignalProjection,
} from "../domain/schemas/signal.js";
import { readJsonFile } from "../io/json_file.js";
import {
  resolveAnchorForCommand,
  type RootInputs,
} from "../storage/discovery.js";
import { readEvents, type LoopEvent } from "../storage/event_log.js";
import { itemPath, readItems, resolveItem } from "../storage/item_store.js";
import { runMutation } from "../storage/mutation_runner.js";
import {
  readSignals,
  resolveSignal,
  signalPath,
} from "../storage/signal_store.js";
import { loadWorkbench, toWorkbenchMeta } from "../storage/workbench.js";

export type SignalSummary = {
  key: string;
  id: string;
  summary: string;
  source?: {
    kind: string;
    ref: string;
  };
  dedupe_key?: string;
  disposition: SignalDisposition;
  linked_item_keys: string[];
  created_at: string;
  updated_at: string;
  suggested_commands: string[];
};

export type SignalAddData = {
  signal: SignalSummary;
  suggested_commands: string[];
};

export type SignalListData = {
  signals: SignalSummary[];
};

export type SignalSearchData = {
  query: string;
  signals: SignalSummary[];
  suggested_commands: string[];
};

export type SignalShowData = {
  signal: SignalSummary;
  linked_items: SignalLinkedItemSummary[];
  disposition_events: SignalDispositionEventSummary[];
  disposition_history: SignalDispositionRecord[];
  suggested_commands: string[];
};

export type SignalDispositionData = {
  signal: SignalSummary;
  previous: {
    disposition: SignalDisposition;
  };
  linked_items: SignalLinkedItemSummary[];
  disposition_event: SignalDispositionRecord;
  reason: string;
  suggested_commands: string[];
};

export type SignalLinkedItemSummary = {
  key: string;
  id: string;
  name: string;
  summary: string;
  stage: ItemProjection["stage"];
  status: ItemProjection["status"];
};

export type SignalDispositionEventSummary = {
  id: string;
  kind: string;
  created_at: string;
  summary: string;
};

export type SignalCommandResult<T> = {
  data: T;
  workbench: WorkbenchMeta;
  eventId?: string;
  idempotencyKey?: string;
  idempotentReplay?: boolean;
};

export async function addSignal(input: {
  roots: RootInputs;
  file: string;
  idempotencyKey?: string;
}): Promise<SignalCommandResult<SignalAddData>> {
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const filePath = resolve(input.roots.cwd, input.file);
  const signalInput = await readSignalInput(filePath);
  const fingerprint = requestFingerprint({
    command: "signal.add",
    signal: signalInput,
  });

  const mutation = await runMutation(
    context,
    "signal.add",
    async () => {
      const existing = await readSignals(context.stateRoot);
      const key = chooseSignalKey(signalInput, existing);

      if (existing.some((signal) => signal.key === key)) {
        throw new OpenLoopError({
          code: "status_conflict",
          message: "Signal key already exists.",
          details: { key },
          suggestedCommands: [
            `openloop signal show ${key} --json`,
            "openloop signal search <query> --json",
          ],
          validValues: {
            key_format: "lowercase letters, numbers, and hyphens",
          },
        });
      }

      const now = new Date().toISOString();
      const eventId = makeId("evt");
      const signal: SignalProjection = {
        schema_version: 1,
        id: makeId("sig"),
        key,
        summary: signalInput.summary,
        disposition: "unprocessed",
        linked_item_ids: [],
        created_at: now,
        updated_at: now,
        last_event_id: eventId,
        revision: 1,
        ...(signalInput.source ? { source: signalInput.source } : {}),
        ...(signalInput.dedupe_key
          ? { dedupe_key: signalInput.dedupe_key }
          : {}),
        ...(signalInput.metadata ? { metadata: signalInput.metadata } : {}),
      };
      const event: LoopEvent = {
        id: eventId,
        kind: "signal.add",
        created_at: now,
        object_type: "signal",
        object_id: signal.id,
        object_key: signal.key,
        summary: `Added signal ${signal.key}.`,
        before: null,
        after: signal,
        idempotency_key: input.idempotencyKey ?? null,
        request_fingerprint: fingerprint,
      };

      return {
        data: {
          signal: toSignalSummary(signal),
          suggested_commands: [
            `openloop signal show ${signal.key} --json`,
            `openloop item create --from-signal ${signal.key} --file item.json`,
          ],
        },
        event,
        projections: [
          {
            path: signalPath(context.stateRoot, signal.id),
            value: signal,
          },
        ],
      };
    },
    {
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      requestFingerprint: fingerprint,
    },
  );

  return {
    data: mutation.data,
    workbench: toWorkbenchMeta(context),
    ...(mutation.eventId ? { eventId: mutation.eventId } : {}),
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    idempotentReplay: mutation.idempotentReplay,
  };
}

export async function listSignals(input: {
  roots: RootInputs;
  disposition?: string;
}): Promise<SignalCommandResult<SignalListData>> {
  const disposition = parseDisposition(input.disposition);
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const signals = await readSignals(context.stateRoot);
  const items = await readItems(context.stateRoot);
  const filtered = disposition
    ? signals.filter((signal) => signal.disposition === disposition)
    : signals;

  return {
    data: {
      signals: filtered
        .sort(
          (a, b) =>
            a.created_at.localeCompare(b.created_at) ||
            a.id.localeCompare(b.id),
        )
        .map((signal) => toSignalSummary(signal, items)),
    },
    workbench: toWorkbenchMeta(context),
  };
}

export async function searchSignals(input: {
  roots: RootInputs;
  query: string;
}): Promise<SignalCommandResult<SignalSearchData>> {
  const query = normalizeSearchQuery(input.query, "signal search");
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const signals = await readSignals(context.stateRoot);
  const items = await readItems(context.stateRoot);
  const matches = signals.filter((signal) => signalMatchesQuery(signal, query));

  return {
    data: {
      query,
      signals: matches
        .sort(
          (a, b) =>
            b.updated_at.localeCompare(a.updated_at) ||
            a.id.localeCompare(b.id),
        )
        .map((signal) => toSignalSummary(signal, items)),
      suggested_commands: [
        "openloop agenda list --json",
        "openloop signal show <id-or-key> --json",
      ],
    },
    workbench: toWorkbenchMeta(context),
  };
}

export async function showSignal(input: {
  roots: RootInputs;
  selector: string;
}): Promise<SignalCommandResult<SignalShowData>> {
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const signal = await resolveSignal(context.stateRoot, input.selector);
  const items = await readItems(context.stateRoot);
  const linkedItems = items.filter((item) =>
    signal.linked_item_ids.includes(item.id),
  );
  const dispositionEvents = (await readEvents(context.stateRoot))
    .filter(
      (event) =>
        event.object_id === signal.id &&
        event.kind.startsWith("signal.") &&
        event.kind !== "signal.add",
    )
    .map(toDispositionEventSummary);

  return {
    data: {
      signal: toSignalSummary(signal, items),
      linked_items: linkedItems.map(toLinkedItemSummary),
      disposition_events: dispositionEvents,
      disposition_history: signal.disposition_history ?? [],
      suggested_commands: [
        `openloop signal link ${signal.key} --item <id-or-key> --reason <reason>`,
        `openloop signal ignore ${signal.key} --reason <reason>`,
      ],
    },
    workbench: toWorkbenchMeta(context),
  };
}

export async function linkSignal(input: {
  roots: RootInputs;
  selector: string;
  itemSelector?: string;
  reason?: string;
  idempotencyKey?: string;
}): Promise<SignalCommandResult<SignalDispositionData>> {
  const reason = assertReason(input.reason, "signal link");
  const itemSelector = assertRequiredSelector(input.itemSelector, "--item");

  return mutateSignalDisposition({
    roots: input.roots,
    selector: input.selector,
    command: "signal.link",
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    fingerprintInput: {
      selector: input.selector,
      item: itemSelector,
      reason,
    },
    build: async (context, signal, eventId, now) => {
      const item = await resolveItem(context.stateRoot, itemSelector);

      if (item.status === "closed") {
        throw new OpenLoopError({
          code: "status_conflict",
          message:
            "Cannot link a signal to a closed item. Reopen the item or create a new item first.",
          details: {
            signal: signal.key,
            item: item.key,
            suggested_commands: [
              `openloop item reopen ${item.key} --reason <reason>`,
              "openloop item create --from-signal <signal-id-or-key> --file item.json",
            ],
          },
          suggestedCommands: [
            `openloop item show ${item.key} --json`,
            `openloop item reopen ${item.key} --reason <reason> --json`,
            `openloop item create --from-signal ${signal.key} --file item.json --json`,
          ],
          validValues: { item_statuses: ["open", "blocked"] },
        });
      }

      const dispositionEvent = buildDispositionRecord({
        disposition: "linked",
        reason,
        eventId,
        now,
        reference: toDispositionReference(item),
      });
      const updatedSignal = updateSignalDisposition({
        signal,
        disposition: "linked",
        dispositionEvent,
        now,
        eventId,
        linkedItemIds: [...signal.linked_item_ids, item.id],
      });
      const updatedItem: ItemProjection = {
        ...item,
        linked_signal_ids: Array.from(
          new Set([...item.linked_signal_ids, signal.id]),
        ),
        updated_at: now,
        last_event_id: eventId,
        revision: item.revision + 1,
      };

      return {
        updatedSignal,
        updatedItem,
        dispositionEvent,
        linkedItems: [updatedItem],
        reason,
        summary: `Linked signal ${signal.key} to item ${item.key}.`,
      };
    },
  });
}

export async function ignoreSignal(input: {
  roots: RootInputs;
  selector: string;
  reason?: string;
  idempotencyKey?: string;
}): Promise<SignalCommandResult<SignalDispositionData>> {
  const reason = assertReason(input.reason, "signal ignore");

  return mutateSignalDisposition({
    roots: input.roots,
    selector: input.selector,
    command: "signal.ignore",
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    fingerprintInput: {
      selector: input.selector,
      reason,
    },
    build: async (_context, signal, eventId, now) => {
      const dispositionEvent = buildDispositionRecord({
        disposition: "ignored",
        reason,
        eventId,
        now,
      });
      const updatedSignal = updateSignalDisposition({
        signal,
        disposition: "ignored",
        dispositionEvent,
        now,
        eventId,
      });

      return {
        updatedSignal,
        dispositionEvent,
        linkedItems: [],
        reason,
        summary: `Ignored signal ${signal.key}.`,
      };
    },
  });
}

export async function markSignalDuplicate(input: {
  roots: RootInputs;
  selector: string;
  of?: string;
  reason?: string;
  idempotencyKey?: string;
}): Promise<SignalCommandResult<SignalDispositionData>> {
  const reason = assertReason(input.reason, "signal mark-duplicate");
  const of = assertRequiredSelector(input.of, "--of");

  return mutateSignalDisposition({
    roots: input.roots,
    selector: input.selector,
    command: "signal.mark-duplicate",
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    fingerprintInput: {
      selector: input.selector,
      of,
      reason,
    },
    build: async (context, signal, eventId, now) => {
      const duplicateOf = await resolveSignal(context.stateRoot, of);

      if (duplicateOf.id === signal.id) {
        throw new OpenLoopError({
          code: "invalid_input",
          message: "A signal cannot be marked duplicate of itself.",
          details: { selector: signal.key },
          suggestedCommands: [
            `openloop signal show ${signal.key} --json`,
            "openloop signal search <query> --json",
          ],
        });
      }

      const dispositionEvent = buildDispositionRecord({
        disposition: "duplicate",
        reason,
        eventId,
        now,
        reference: toDispositionReference(duplicateOf),
      });
      const updatedSignal = updateSignalDisposition({
        signal,
        disposition: "duplicate",
        dispositionEvent,
        now,
        eventId,
      });

      return {
        updatedSignal,
        dispositionEvent,
        linkedItems: [],
        reason,
        summary: `Marked signal ${signal.key} duplicate of ${duplicateOf.key}.`,
      };
    },
  });
}

export async function supersedeSignal(input: {
  roots: RootInputs;
  selector: string;
  by?: string;
  reason?: string;
  idempotencyKey?: string;
}): Promise<SignalCommandResult<SignalDispositionData>> {
  const reason = assertReason(input.reason, "signal supersede");
  const by = assertRequiredSelector(input.by, "--by");

  return mutateSignalDisposition({
    roots: input.roots,
    selector: input.selector,
    command: "signal.supersede",
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    fingerprintInput: {
      selector: input.selector,
      by,
      reason,
    },
    build: async (context, signal, eventId, now) => {
      const reference = await resolveSignalOrItemReference(
        context.stateRoot,
        by,
      );

      if (reference.id === signal.id) {
        throw new OpenLoopError({
          code: "invalid_input",
          message: "A signal cannot supersede itself.",
          details: { selector: signal.key },
          suggestedCommands: [
            `openloop signal show ${signal.key} --json`,
            "openloop signal search <query> --json",
            "openloop item search <query> --json",
          ],
        });
      }

      const dispositionEvent = buildDispositionRecord({
        disposition: "superseded",
        reason,
        eventId,
        now,
        reference,
      });
      const updatedSignal = updateSignalDisposition({
        signal,
        disposition: "superseded",
        dispositionEvent,
        now,
        eventId,
      });

      return {
        updatedSignal,
        dispositionEvent,
        linkedItems: [],
        reason,
        summary: `Superseded signal ${signal.key} by ${reference.key}.`,
      };
    },
  });
}

async function readSignalInput(path: string): Promise<SignalInput> {
  const parsed = signalInputSchema.safeParse(await readJsonFile(path));
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "schema_invalid",
      message: "Signal input file is invalid.",
      details: {
        path,
        issues: parsed.error.issues,
        accepted_contract: {
          summary: "<signal summary>",
          source: {
            kind: "<source kind>",
            ref: "<source reference>",
          },
          dedupe_key: "<optional upstream identity>",
        },
      },
      suggestedCommands: [
        "openloop signal add --file signal.json --json",
        "openloop agenda list --json",
      ],
      validValues: {
        dispositions: signalDispositionSchema.options,
        key_format: "lowercase letters, numbers, and hyphens",
      },
    });
  }

  return parsed.data;
}

function parseDisposition(disposition?: string): SignalDisposition | undefined {
  if (!disposition) {
    return undefined;
  }

  const parsed = signalDispositionSchema.safeParse(disposition);
  if (!parsed.success) {
    throw new OpenLoopError({
      code: "invalid_input",
      message:
        "Unknown signal disposition. Use unprocessed, linked, ignored, duplicate, or superseded.",
      details: {
        disposition,
        valid_dispositions: signalDispositionSchema.options,
      },
      suggestedCommands: [
        "openloop signal list --disposition unprocessed --json",
        "openloop signal search <query> --json",
      ],
      validValues: { dispositions: signalDispositionSchema.options },
    });
  }

  return parsed.data;
}

function chooseSignalKey(
  signalInput: SignalInput,
  existing: SignalProjection[],
): string {
  if (signalInput.key) {
    return signalInput.key;
  }

  const base = makeReadableKey("signal", signalInput.summary);
  if (!existing.some((signal) => signal.key === base)) {
    return base;
  }

  return `${base}-${makeId("sig").slice(-6).toLowerCase()}`;
}

function normalizeSearchQuery(query: string, command: string): string {
  const normalized = query.trim();
  if (!normalized) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: `${command} requires a non-empty query.`,
      details: { required_argument: "query" },
      suggestedCommands: [
        "openloop agenda list --json",
        "openloop signal list --disposition unprocessed --json",
      ],
    });
  }

  return normalized;
}

function signalMatchesQuery(signal: SignalProjection, query: string): boolean {
  const normalized = query.toLowerCase();
  const fields = [
    signal.key,
    signal.summary,
    signal.source?.kind,
    signal.source?.ref,
    signal.dedupe_key,
  ].filter((field): field is string => Boolean(field));

  return fields.some((field) => field.toLowerCase().includes(normalized));
}

function toSignalSummary(
  signal: SignalProjection,
  items: ItemProjection[] = [],
): SignalSummary {
  const itemsById = new Map(items.map((item) => [item.id, item]));

  return {
    key: signal.key,
    id: signal.id,
    summary: signal.summary,
    ...(signal.source ? { source: signal.source } : {}),
    ...(signal.dedupe_key ? { dedupe_key: signal.dedupe_key } : {}),
    disposition: signal.disposition,
    linked_item_keys: signal.linked_item_ids.map(
      (itemId) => itemsById.get(itemId)?.key ?? itemId,
    ),
    created_at: signal.created_at,
    updated_at: signal.updated_at,
    suggested_commands: [
      `openloop signal show ${signal.key} --json`,
      `openloop item create --from-signal ${signal.key} --file item.json`,
    ],
  };
}

async function mutateSignalDisposition(input: {
  roots: RootInputs;
  selector: string;
  command:
    | "signal.link"
    | "signal.ignore"
    | "signal.mark-duplicate"
    | "signal.supersede";
  idempotencyKey?: string;
  fingerprintInput: Record<string, unknown>;
  build: (
    context: Awaited<ReturnType<typeof loadWorkbench>>,
    signal: SignalProjection,
    eventId: string,
    now: string,
  ) => Promise<{
    updatedSignal: SignalProjection;
    updatedItem?: ItemProjection;
    dispositionEvent: SignalDispositionRecord;
    linkedItems: ItemProjection[];
    reason: string;
    summary: string;
  }>;
}): Promise<SignalCommandResult<SignalDispositionData>> {
  const resolution = await resolveAnchorForCommand(input.roots);
  const context = await loadWorkbench(resolution);
  const fingerprint = requestFingerprint({
    command: input.command,
    ...input.fingerprintInput,
  });

  const mutation = await runMutation(
    context,
    input.command,
    async () => {
      const signal = await resolveSignal(context.stateRoot, input.selector);
      const now = new Date().toISOString();
      const eventId = makeId("evt");
      const {
        updatedSignal,
        updatedItem,
        dispositionEvent,
        linkedItems,
        reason,
        summary,
      } = await input.build(context, signal, eventId, now);
      const allItems = updatedItem
        ? [
            ...(await readItems(context.stateRoot)).filter(
              (item) => item.id !== updatedItem.id,
            ),
            updatedItem,
          ]
        : await readItems(context.stateRoot);
      const event: LoopEvent = {
        id: eventId,
        kind: input.command,
        created_at: now,
        object_type: "signal",
        object_id: signal.id,
        object_key: signal.key,
        summary,
        before: {
          signal,
          ...(updatedItem
            ? { item_before: await readItemBefore(context, updatedItem.id) }
            : {}),
        },
        after: {
          signal: updatedSignal,
          ...(updatedItem ? { item: updatedItem } : {}),
        },
        idempotency_key: input.idempotencyKey ?? null,
        request_fingerprint: fingerprint,
      };

      return {
        data: {
          signal: toSignalSummary(updatedSignal, allItems),
          previous: {
            disposition: signal.disposition,
          },
          linked_items: linkedItems.map(toLinkedItemSummary),
          disposition_event: dispositionEvent,
          reason,
          suggested_commands: [
            `openloop signal show ${updatedSignal.key} --json`,
            ...(linkedItems.length > 0
              ? [
                  `openloop item show ${linkedItems[0]?.key ?? "<id-or-key>"} --json`,
                ]
              : []),
            "openloop agenda list --json",
          ],
        },
        event,
        projections: [
          {
            path: signalPath(context.stateRoot, updatedSignal.id),
            value: updatedSignal,
          },
          ...(updatedItem
            ? [
                {
                  path: itemPath(context.stateRoot, updatedItem.id),
                  value: updatedItem,
                },
              ]
            : []),
        ],
      };
    },
    {
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      requestFingerprint: fingerprint,
    },
  );

  return {
    data: mutation.data,
    workbench: toWorkbenchMeta(context),
    ...(mutation.eventId ? { eventId: mutation.eventId } : {}),
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    idempotentReplay: mutation.idempotentReplay,
  };
}

function assertRequiredSelector(
  selector: string | undefined,
  option: "--item" | "--of" | "--by",
): string {
  const normalized = selector?.trim();
  if (!normalized) {
    throw new OpenLoopError({
      code: "invalid_input",
      message: `signal disposition requires ${option}.`,
      details: { required_option: option },
      suggestedCommands: [
        "openloop signal show <id-or-key> --json",
        "openloop item search <query> --json",
        "openloop signal search <query> --json",
      ],
      validValues: { selectors: ["id", "key"] },
    });
  }

  return normalized;
}

function buildDispositionRecord(input: {
  disposition: SignalDisposition;
  reason: string;
  eventId: string;
  now: string;
  reference?: SignalDispositionRecord["reference"];
}): SignalDispositionRecord {
  return {
    disposition: input.disposition,
    reason: input.reason,
    event_id: input.eventId,
    created_at: input.now,
    ...(input.reference ? { reference: input.reference } : {}),
  };
}

function updateSignalDisposition(input: {
  signal: SignalProjection;
  disposition: SignalDisposition;
  dispositionEvent: SignalDispositionRecord;
  now: string;
  eventId: string;
  linkedItemIds?: string[];
}): SignalProjection {
  return {
    ...input.signal,
    disposition: input.disposition,
    linked_item_ids: Array.from(
      new Set(input.linkedItemIds ?? input.signal.linked_item_ids),
    ),
    disposition_history: [
      ...(input.signal.disposition_history ?? []),
      input.dispositionEvent,
    ],
    updated_at: input.now,
    last_event_id: input.eventId,
    revision: input.signal.revision + 1,
  };
}

function toLinkedItemSummary(item: ItemProjection): SignalLinkedItemSummary {
  return {
    key: item.key,
    id: item.id,
    name: item.name,
    summary: item.summary,
    stage: item.stage,
    status: item.status,
  };
}

function toDispositionEventSummary(
  event: LoopEvent,
): SignalDispositionEventSummary {
  return {
    id: event.id,
    kind: event.kind,
    created_at: event.created_at,
    summary: event.summary,
  };
}

function toDispositionReference(
  value: SignalProjection | ItemProjection,
): SignalDispositionRecord["reference"] {
  if (value.id.startsWith("sig_")) {
    const signal = value as SignalProjection;
    return {
      type: "signal",
      id: signal.id,
      key: signal.key,
      summary: signal.summary,
    };
  }

  const item = value as ItemProjection;
  return {
    type: "item",
    id: item.id,
    key: item.key,
    summary: item.summary,
  };
}

async function resolveSignalOrItemReference(
  stateRoot: string,
  selector: string,
): Promise<NonNullable<SignalDispositionRecord["reference"]>> {
  const signals = await readSignals(stateRoot);
  const items = await readItems(stateRoot);
  const signalMatches = signals
    .filter((signal) => signal.id === selector || signal.key === selector)
    .map(toDispositionReference);
  const itemMatches = items
    .filter((item) => item.id === selector || item.key === selector)
    .map(toDispositionReference);
  const matches = [...signalMatches, ...itemMatches];

  if (matches.length === 1) {
    return matches[0] as NonNullable<SignalDispositionRecord["reference"]>;
  }

  if (matches.length > 1) {
    throw new OpenLoopError({
      code: "ambiguous_selector",
      message: "Multiple signals or items matched selector.",
      details: { selector },
      candidates: matches,
      suggestedCommands: [
        `openloop signal search "${selector}" --json`,
        `openloop item search "${selector}" --json`,
      ],
      validValues: { selectors: ["id", "key"] },
    });
  }

  throw new OpenLoopError({
    code: "unknown_selector",
    message: "No signal or item matched selector.",
    details: { selector, object_type: "signal_or_item" },
    suggestedCommands: [
      `openloop signal search "${selector}" --json`,
      `openloop item search "${selector}" --json`,
    ],
    validValues: { selectors: ["id", "key"] },
  });
}

async function readItemBefore(
  context: Awaited<ReturnType<typeof loadWorkbench>>,
  itemId: string,
): Promise<ItemProjection | null> {
  return (
    (await readItems(context.stateRoot)).find((item) => item.id === itemId) ??
    null
  );
}
