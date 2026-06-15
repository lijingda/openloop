import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  expectSuccessful,
  parseJsonEnvelope,
  readEvents,
  readJsonProjectionByKey,
  readPortablePackageRecords,
  requireAgendaEntry,
  runOpenLoop,
  tempDir,
  overwriteProjectFromExport,
  writeEvidenceFixture,
  writeItemFixture,
  type JsonEnvelope,
} from "../../support/workbench.js";

describe("OpenLoop item relation CLI", () => {
  test("depends_on relations are durable, visible, actionable, and must be satisfied before resolved close", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    await createItem(cwd, {
      key: "loop-20260615-api-contract",
      name: "API contract",
      summary: "Establish the API contract loop before UI validation closes.",
    });
    await createItem(cwd, {
      key: "loop-20260615-ui-validation",
      name: "UI validation",
      summary: "UI validation depends on the API contract loop.",
    });

    const add = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "relation",
          "add",
          "loop-20260615-ui-validation",
          "--kind",
          "depends_on",
          "--target",
          "loop-20260615-api-contract",
          "--reason",
          "UI validation cannot close resolved until the API contract loop is addressed",
          "--idempotency-key",
          "relation-add-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const addData = add.data as RelationMutationData;
    expect(add.meta.command).toBe("item.relation.add");
    expect(add.meta.event_id).toMatch(/^evt_/);
    expect(add.meta.idempotent_replay).toBe(false);
    expect(addData.relation.kind).toBe("depends_on");
    expect(addData.relation.status).toBe("active");
    expect(addData.relation.source_item.key).toBe(
      "loop-20260615-ui-validation",
    );
    expect(addData.relation.target_item.key).toBe("loop-20260615-api-contract");

    const relationProjection = await readJsonProjectionByKey<{
      id: string;
      key: string;
      status: string;
      last_event_id: string;
    }>(cwd, "relations", addData.relation.key);
    expect(relationProjection.id).toBe(addData.relation.id);
    expect(relationProjection.status).toBe("active");
    expect(relationProjection.last_event_id).toBe(add.meta.event_id);

    const events = await readEvents(cwd);
    expect(events.at(-1)).toMatchObject({
      id: add.meta.event_id,
      kind: "item.relation.add",
      object_type: "item_relation",
      object_id: addData.relation.id,
      object_key: addData.relation.key,
      idempotency_key: "relation-add-001",
    });

    const replay = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "relation",
          "add",
          "loop-20260615-ui-validation",
          "--kind",
          "depends_on",
          "--target",
          "loop-20260615-api-contract",
          "--reason",
          "UI validation cannot close resolved until the API contract loop is addressed",
          "--idempotency-key",
          "relation-add-001",
          "--json",
        ],
        { cwd },
      ),
    );
    expect(replay.meta.event_id).toBe(add.meta.event_id);
    expect(replay.meta.idempotent_replay).toBe(true);

    const outgoing = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "relation",
          "list",
          "loop-20260615-ui-validation",
          "--direction",
          "outgoing",
          "--status",
          "active",
          "--json",
        ],
        { cwd },
      ),
    ).data as RelationListData;
    expect(outgoing.relations.map((relation) => relation.key)).toEqual([
      addData.relation.key,
    ]);

    const incoming = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "relation",
          "list",
          "loop-20260615-api-contract",
          "--direction",
          "incoming",
          "--json",
        ],
        { cwd },
      ),
    ).data as RelationListData;
    expect(incoming.relations[0]?.source_item.key).toBe(
      "loop-20260615-ui-validation",
    );

    const itemShow = parseJsonEnvelope(
      await runOpenLoop(
        ["item", "show", "loop-20260615-ui-validation", "--json"],
        { cwd },
      ),
    ).data as ItemShowData;
    expect(itemShow.relations.outgoing[0]?.key).toBe(addData.relation.key);

    const agenda = parseJsonEnvelope(
      await runOpenLoop(["agenda", "list", "--json"], { cwd }),
    ).data as AgendaListData;
    const dependencyEntry = requireAgendaEntry(
      agenda,
      "dependency_blocker",
      "loop-20260615-ui-validation",
    );
    expect(dependencyEntry.reason_code).toBe("active_depends_on_relation");

    const agendaShow = parseJsonEnvelope(
      await runOpenLoop(["agenda", "show", dependencyEntry.id, "--json"], {
        cwd,
      }),
    ).data as AgendaShowData;
    expect(agendaShow.blocking_reasons).toHaveLength(1);
    expect(
      agendaShow.referenced_state.relations?.active_dependencies[0]?.key,
    ).toBe(addData.relation.key);

    const blockedClose = await runOpenLoop(
      [
        "item",
        "close",
        "loop-20260615-ui-validation",
        "--disposition",
        "resolved",
        "--reason",
        "should wait for dependency",
        "--json",
      ],
      { cwd },
    );
    const blockedCloseEnvelope = JSON.parse(
      blockedClose.stdout,
    ) as JsonEnvelope;
    expect(blockedClose.status).not.toBe(0);
    expect(blockedCloseEnvelope.error?.code).toBe("status_conflict");
    expect(blockedCloseEnvelope.error?.details).toMatchObject({
      active_dependency_count: 1,
    });

    const evidenceFile = await writeEvidenceFixture(cwd, {
      key: "evidence-20260615-api-contract-accepted",
      kind: "review",
      summary: "API contract accepted for the dependent UI validation loop.",
      status: "passed",
    });
    await expectSuccessful(
      runOpenLoop(
        [
          "evidence",
          "add",
          "loop-20260615-api-contract",
          "--file",
          evidenceFile,
          "--json",
        ],
        { cwd },
      ),
    );

    const satisfy = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "relation",
          "satisfy",
          addData.relation.key,
          "--reason",
          "API contract evidence is recorded",
          "--evidence",
          "evidence-20260615-api-contract-accepted",
          "--idempotency-key",
          "relation-satisfy-001",
          "--json",
        ],
        { cwd },
      ),
    );
    const satisfyData = satisfy.data as RelationMutationData;
    expect(satisfy.meta.command).toBe("item.relation.satisfy");
    expect(satisfyData.previous?.status).toBe("active");
    expect(satisfyData.relation.status).toBe("satisfied");
    expect(satisfyData.evidence?.key).toBe(
      "evidence-20260615-api-contract-accepted",
    );

    const agendaAfterSatisfy = parseJsonEnvelope(
      await runOpenLoop(
        ["agenda", "list", "--kind", "dependency_blocker", "--json"],
        {
          cwd,
        },
      ),
    ).data as AgendaListData;
    expect(agendaAfterSatisfy.entries).toEqual([]);

    const close = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "close",
          "loop-20260615-ui-validation",
          "--disposition",
          "resolved",
          "--reason",
          "dependency relation is satisfied",
          "--json",
        ],
        { cwd },
      ),
    );
    expect(close.meta.command).toBe("item.close");

    const contextPath = join(cwd, "context-pack.md");
    await expectSuccessful(
      runOpenLoop(
        [
          "stage",
          "prepare",
          "loop-20260615-ui-validation",
          "--stage",
          "triaging",
          "--out",
          contextPath,
          "--json",
        ],
        { cwd },
      ),
    );
    const contextPack = await readFile(contextPath, "utf8");
    expect(contextPack).toContain("## Item Relations");
    expect(contextPack).toContain(addData.relation.key);

    const validation = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "all", "--json"], { cwd }),
    );
    expect((validation.data as { valid: boolean }).valid).toBe(true);
  }, 15000);

  test("active depends_on relations can be waived and then removed without cascading item lifecycle", async () => {
    const cwd = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd }),
    );
    await createItem(cwd, {
      key: "loop-20260615-docs",
      name: "Docs loop",
      summary: "Docs loop has a dependency that can be waived.",
    });
    await createItem(cwd, {
      key: "loop-20260615-release-note",
      name: "Release note",
      summary: "Release note relation target.",
    });

    const add = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "relation",
          "add",
          "loop-20260615-docs",
          "--kind",
          "depends_on",
          "--target",
          "loop-20260615-release-note",
          "--reason",
          "docs initially depended on release note wording",
          "--json",
        ],
        { cwd },
      ),
    ).data as RelationMutationData;

    const waive = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "relation",
          "waive",
          add.relation.key,
          "--reason",
          "release note wording is no longer required for this loop",
          "--json",
        ],
        { cwd },
      ),
    ).data as RelationMutationData;
    expect(waive.relation.status).toBe("waived");
    expect(waive.relation.source_item.status).toBe("open");
    expect(waive.relation.target_item.status).toBe("open");

    const remove = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "relation",
          "remove",
          add.relation.key,
          "--reason",
          "relation was replaced by direct evidence",
          "--json",
        ],
        { cwd },
      ),
    ).data as RelationMutationData;
    expect(remove.previous?.status).toBe("waived");
    expect(remove.relation.status).toBe("removed");

    const list = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "relation",
          "list",
          "loop-20260615-docs",
          "--direction",
          "outgoing",
          "--status",
          "removed",
          "--json",
        ],
        { cwd },
      ),
    ).data as RelationListData;
    expect(list.relations.map((relation) => relation.key)).toEqual([
      add.relation.key,
    ]);

    const agenda = parseJsonEnvelope(
      await runOpenLoop(
        ["agenda", "list", "--kind", "dependency_blocker", "--json"],
        {
          cwd,
        },
      ),
    ).data as AgendaListData;
    expect(agenda.entries).toEqual([]);

    const validation = parseJsonEnvelope(
      await runOpenLoop(["validate", "--check", "all", "--json"], { cwd }),
    );
    expect((validation.data as { valid: boolean }).valid).toBe(true);
  });

  test("portable export and import preserve item relation projections", async () => {
    const source = await tempDir();
    const destination = await tempDir();
    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd: source }),
    );
    await createItem(source, {
      key: "loop-20260615-source-relation",
      name: "Source relation",
      summary: "Source side of a portable relation.",
    });
    await createItem(source, {
      key: "loop-20260615-target-relation",
      name: "Target relation",
      summary: "Target side of a portable relation.",
    });
    const add = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "relation",
          "add",
          "loop-20260615-source-relation",
          "--kind",
          "part_of",
          "--target",
          "loop-20260615-target-relation",
          "--reason",
          "portable export should preserve this relation",
          "--json",
        ],
        { cwd: source },
      ),
    ).data as RelationMutationData;

    const exportPath = join(source, "relations-export.jsonl");
    const exported = parseJsonEnvelope(
      await runOpenLoop(["export", "--out", exportPath, "--json"], {
        cwd: source,
      }),
    ).data as ExportData;
    expect(exported.counts.relations).toBe(1);
    const packageRecords = await readPortablePackageRecords(exportPath);
    expect(
      packageRecords.some(
        (record) =>
          record.record_type === "projection" &&
          record.collection === "relations" &&
          record.path === `relations/${add.relation.id}.json`,
      ),
    ).toBe(true);

    await expectSuccessful(
      runOpenLoop(["init", "--backend", "workspace"], { cwd: destination }),
    );
    await overwriteProjectFromExport(destination, packageRecords);
    await expectSuccessful(
      runOpenLoop(["import", "--file", exportPath, "--json"], {
        cwd: destination,
      }),
    );

    const importedRelations = parseJsonEnvelope(
      await runOpenLoop(
        [
          "item",
          "relation",
          "list",
          "loop-20260615-source-relation",
          "--direction",
          "outgoing",
          "--json",
        ],
        { cwd: destination },
      ),
    ).data as RelationListData;
    expect(importedRelations.relations[0]?.key).toBe(add.relation.key);
    expect(importedRelations.relations[0]?.target_item.key).toBe(
      "loop-20260615-target-relation",
    );
  }, 15000);
});

async function createItem(
  cwd: string,
  item: Record<string, unknown>,
): Promise<void> {
  const itemFile = await writeItemFixture(cwd, item);
  await expectSuccessful(
    runOpenLoop(["item", "create", "--file", itemFile, "--json"], { cwd }),
  );
}

type RelationMutationData = {
  relation: {
    key: string;
    id: string;
    kind: string;
    status: string;
    source_item: {
      key: string;
      status: string;
    };
    target_item: {
      key: string;
      status: string;
    };
  };
  previous?: {
    status: string;
  };
  evidence?: {
    key: string;
  };
};

type RelationListData = {
  relations: Array<{
    key: string;
    source_item: {
      key: string;
    };
    target_item: {
      key: string;
    };
  }>;
};

type ExportData = {
  counts: {
    relations: number;
  };
};

type ItemShowData = {
  relations: {
    incoming: Array<{
      key: string;
    }>;
    outgoing: Array<{
      key: string;
    }>;
  };
};

type AgendaListData = {
  entries: Array<{
    id: string;
    kind: string;
    object_key: string | null;
    reason_code: string;
  }>;
};

type AgendaShowData = {
  blocking_reasons: unknown[];
  referenced_state: {
    relations?: {
      active_dependencies: Array<{
        key: string;
      }>;
    };
  };
};
