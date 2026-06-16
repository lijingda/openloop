import { Command } from "commander";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

import { listAgenda, showAgenda } from "./app/agenda_service.js";
import {
  addArtifact,
  listArtifacts,
  showArtifact,
} from "./app/artifact_service.js";
import { showContract } from "./app/contract_service.js";
import { prepareStage } from "./app/context_pack_service.js";
import {
  addEvidence,
  listEvidence,
  showEvidence,
} from "./app/evidence_service.js";
import { checkInput } from "./app/input_check_service.js";
import { initWorkbench } from "./app/init_workbench.js";
import {
  blockItem,
  closeItem,
  createItem,
  listItems,
  reopenItem,
  searchItems,
  showItem,
  transitionItem,
} from "./app/item_service.js";
import {
  addItemRelation,
  listItemRelations,
  removeItemRelation,
  satisfyItemRelation,
  waiveItemRelation,
} from "./app/item_relation_service.js";
import { openReport } from "./app/report_service.js";
import { exportWorkbench, importWorkbench } from "./app/portable_service.js";
import {
  addSignal,
  ignoreSignal,
  linkSignal,
  listSignals,
  markSignalDuplicate,
  searchSignals,
  showSignal,
  supersedeSignal,
} from "./app/signal_service.js";
import {
  showStageResult,
  submitStageResult,
} from "./app/stage_result_service.js";
import { statusWorkbench } from "./app/status_workbench.js";
import { validateWorkbench } from "./app/validate_workbench.js";
import { assertRegisteredCommandId } from "./domain/command_registry.js";
import { toOpenLoopError } from "./domain/errors.js";
import {
  failureEnvelope,
  successEnvelope,
  type WorkbenchMeta,
} from "./domain/response.js";
import {
  resolveAnchorForCommand,
  type RootInputs,
} from "./storage/discovery.js";
import { loadWorkbench, toWorkbenchMeta } from "./storage/workbench.js";

const packageJson = createRequire(import.meta.url)("../package.json") as {
  version: string;
};
const VERSION = packageJson.version;

type CommandResult<T> = {
  data: T;
  workbench?: WorkbenchMeta;
  eventId?: string;
  idempotencyKey?: string;
  idempotentReplay?: boolean;
};

type CommonOptions = {
  json?: boolean;
  root?: string;
};

export async function runCli(
  argv: string[] = process.argv,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const program = new Command();

  program
    .name("openloop")
    .description(
      "OpenLoop CLI: deterministic loop engineering workbench state.",
    )
    .version(VERSION)
    .option("--root <path>", "project root or .openloop anchor override")
    .showHelpAfterError();

  program
    .command("init")
    .description("initialize an OpenLoop workbench")
    .option("--backend <backend>", "explicit state backend")
    .option(
      "--workflow-profile <profile>",
      "default workflow profile for new loop items",
    )
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        options: CommonOptions & {
          backend?: string;
          workflowProfile?: string;
        },
      ) => {
        await execute("init", options, program, env, async (roots) =>
          initWorkbench({
            roots,
            ...(options.backend ? { backend: options.backend } : {}),
            ...(options.workflowProfile
              ? { workflowProfile: options.workflowProfile }
              : {}),
          }),
        );
      },
    );

  program
    .command("status")
    .description("show resolved OpenLoop workbench status")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(async (options: CommonOptions) => {
      await execute("status", options, program, env, async (roots) =>
        statusWorkbench({ roots }),
      );
    });

  program
    .command("validate")
    .description("validate OpenLoop workbench structure and consistency")
    .option("--check <check>", "validation check name", "all")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(async (options: CommonOptions & { check?: string }) => {
      await execute("validate", options, program, env, async (roots) =>
        validateWorkbench({
          roots,
          ...(options.check ? { check: options.check } : {}),
        }),
      );
    });

  const contract = program
    .command("contract")
    .description("show minimal accepted input contracts");

  contract
    .command("show")
    .description("show a minimal input contract")
    .argument("<kind>", "signal, item, stage-result, evidence, or artifact")
    .option("--stage <stage>", "stage-result stage context")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        kind: string,
        options: CommonOptions & {
          stage?: string;
        },
      ) => {
        await execute("contract.show", options, program, env, async () =>
          showContract({
            kind,
            ...(options.stage ? { stage: options.stage } : {}),
          }),
        );
      },
    );

  const check = program
    .command("check")
    .description("run non-mutating OpenLoop preflight checks");

  const checkInputCommand = check
    .command("input")
    .description("check whether an input file would be accepted");

  checkInputCommand
    .command("signal")
    .description("check a signal input file")
    .requiredOption("--file <path>", "signal JSON file")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        options: CommonOptions & {
          file: string;
        },
      ) => {
        await execute(
          "check.input.signal",
          options,
          program,
          env,
          async (roots) =>
            checkInput({ roots, kind: "signal", file: options.file }),
        );
      },
    );

  checkInputCommand
    .command("item")
    .description("check an item input file")
    .requiredOption("--file <path>", "item JSON file")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        options: CommonOptions & {
          file: string;
        },
      ) => {
        await execute(
          "check.input.item",
          options,
          program,
          env,
          async (roots) =>
            checkInput({ roots, kind: "item", file: options.file }),
        );
      },
    );

  checkInputCommand
    .command("stage-result")
    .description("check a stage result input file against an item")
    .argument("<id-or-key>", "item id or key")
    .requiredOption("--file <path>", "stage result JSON file")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          file: string;
        },
      ) => {
        await execute(
          "check.input.stage-result",
          options,
          program,
          env,
          async (roots) =>
            checkInput({
              roots,
              kind: "stage-result",
              selector,
              file: options.file,
            }),
        );
      },
    );

  checkInputCommand
    .command("evidence")
    .description("check an evidence input file against an item")
    .argument("<id-or-key>", "item id or key")
    .requiredOption("--file <path>", "evidence JSON file")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          file: string;
        },
      ) => {
        await execute(
          "check.input.evidence",
          options,
          program,
          env,
          async (roots) =>
            checkInput({
              roots,
              kind: "evidence",
              selector,
              file: options.file,
            }),
        );
      },
    );

  checkInputCommand
    .command("artifact")
    .description("check an artifact input file against an item")
    .argument("<id-or-key>", "item id or key")
    .requiredOption("--file <path>", "artifact JSON file")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          file: string;
        },
      ) => {
        await execute(
          "check.input.artifact",
          options,
          program,
          env,
          async (roots) =>
            checkInput({
              roots,
              kind: "artifact",
              selector,
              file: options.file,
            }),
        );
      },
    );

  program
    .command("export")
    .description("export a portable OpenLoop state package")
    .requiredOption("--out <path>", "portable JSONL export output path")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        options: CommonOptions & {
          out: string;
        },
      ) => {
        await execute("export", options, program, env, async (roots) =>
          exportWorkbench({ roots, out: options.out }),
        );
      },
    );

  program
    .command("import")
    .description("import a portable OpenLoop state package")
    .requiredOption("--file <path>", "portable JSONL export package")
    .option("--dry-run", "validate and plan without writing active state")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        options: CommonOptions & {
          file: string;
          dryRun?: boolean;
        },
      ) => {
        await execute("import", options, program, env, async (roots) =>
          importWorkbench({
            roots,
            file: options.file,
            dryRun: Boolean(options.dryRun),
          }),
        );
      },
    );

  const agenda = program
    .command("agenda")
    .description("show deterministic next-work recovery views");

  agenda
    .command("list")
    .description("list deterministic agenda entries")
    .option("--kind <kind>", "filter by agenda entry kind")
    .option("--stage <stage>", "filter item entries by lifecycle stage")
    .option("--include-background", "include non-actionable background entries")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        options: CommonOptions & {
          kind?: string;
          stage?: string;
          includeBackground?: boolean;
        },
      ) => {
        await execute("agenda.list", options, program, env, async (roots) =>
          listAgenda({
            roots,
            ...(options.kind ? { kind: options.kind } : {}),
            ...(options.stage ? { stage: options.stage } : {}),
            includeBackground: Boolean(options.includeBackground),
          }),
        );
      },
    );

  agenda
    .command("show")
    .description("show a deterministic agenda entry with referenced state")
    .argument("<agenda-entry-id>", "agenda entry id from agenda list")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(async (selector: string, options: CommonOptions) => {
      await execute("agenda.show", options, program, env, async (roots) =>
        showAgenda({ roots, selector }),
      );
    });

  const report = program.command("report").description("show recovery reports");

  report
    .command("open")
    .description("show open workbench recovery report")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(async (options: CommonOptions) => {
      await execute("report.open", options, program, env, async (roots) =>
        openReport({ roots }),
      );
    });

  const stage = program
    .command("stage")
    .description("prepare lifecycle stage handoff materials");

  stage
    .command("prepare")
    .description("render a deterministic context pack for an item and stage")
    .argument("<id-or-key>", "item id or key")
    .option("--stage <stage>", "requested lifecycle stage")
    .option("--out <path>", "context pack output path")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          stage?: string;
          out?: string;
        },
      ) => {
        await execute("stage.prepare", options, program, env, async (roots) =>
          prepareStage({
            roots,
            selector,
            ...(options.stage ? { stage: options.stage } : {}),
            ...(options.out ? { out: options.out } : {}),
          }),
        );
      },
    );

  const stageResult = stage
    .command("result")
    .description("manage lifecycle stage result records");

  stageResult
    .command("submit")
    .description("submit a stage result for an item")
    .argument("<id-or-key>", "item id or key")
    .option("--file <path>", "stage result JSON file")
    .option("--data-json <json>", "stage result JSON object")
    .option("--idempotency-key <key>", "caller-controlled retry key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          file?: string;
          dataJson?: string;
          idempotencyKey?: string;
        },
      ) => {
        await execute(
          "stage.result.submit",
          options,
          program,
          env,
          async (roots) =>
            submitStageResult({
              roots,
              selector,
              ...(options.file !== undefined ? { file: options.file } : {}),
              ...(options.dataJson !== undefined
                ? { dataJson: options.dataJson }
                : {}),
              ...(options.idempotencyKey
                ? { idempotencyKey: options.idempotencyKey }
                : {}),
            }),
        );
      },
    );

  stageResult
    .command("show")
    .description("show a stage result for an item")
    .argument("<id-or-key>", "item id or key")
    .option("--latest", "show the latest stage result for the item")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          latest?: boolean;
        },
      ) => {
        await execute(
          "stage.result.show",
          options,
          program,
          env,
          async (roots) =>
            showStageResult({
              roots,
              selector,
              latest: Boolean(options.latest),
            }),
        );
      },
    );

  const signal = program
    .command("signal")
    .description("manage first-class OpenLoop signals");

  signal
    .command("add")
    .description("add a signal from a JSON file")
    .requiredOption("--file <path>", "signal JSON file")
    .option("--idempotency-key <key>", "caller-controlled retry key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        options: CommonOptions & {
          file: string;
          idempotencyKey?: string;
        },
      ) => {
        await execute("signal.add", options, program, env, async (roots) =>
          addSignal({
            roots,
            file: options.file,
            ...(options.idempotencyKey
              ? { idempotencyKey: options.idempotencyKey }
              : {}),
          }),
        );
      },
    );

  signal
    .command("list")
    .description("list stored signals")
    .option("--disposition <disposition>", "filter by signal disposition")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        options: CommonOptions & {
          disposition?: string;
        },
      ) => {
        await execute("signal.list", options, program, env, async (roots) =>
          listSignals({
            roots,
            ...(options.disposition
              ? { disposition: options.disposition }
              : {}),
          }),
        );
      },
    );

  signal
    .command("search")
    .description("search stored signals by recovery text")
    .argument("<query>", "search query")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(async (query: string, options: CommonOptions) => {
      await execute("signal.search", options, program, env, async (roots) =>
        searchSignals({ roots, query }),
      );
    });

  signal
    .command("show")
    .description("show a signal by exact id or key")
    .argument("<id-or-key>", "signal id or key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(async (selector: string, options: CommonOptions) => {
      await execute("signal.show", options, program, env, async (roots) =>
        showSignal({ roots, selector }),
      );
    });

  signal
    .command("link")
    .description("link a signal to an existing open loop item")
    .argument("<signal-id-or-key>", "signal id or key")
    .requiredOption("--item <id-or-key>", "item id or key")
    .option("--reason <reason>", "link reason")
    .option("--idempotency-key <key>", "caller-controlled retry key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          item: string;
          reason?: string;
          idempotencyKey?: string;
        },
      ) => {
        await execute("signal.link", options, program, env, async (roots) =>
          linkSignal({
            roots,
            selector,
            itemSelector: options.item,
            ...(options.reason ? { reason: options.reason } : {}),
            ...(options.idempotencyKey
              ? { idempotencyKey: options.idempotencyKey }
              : {}),
          }),
        );
      },
    );

  signal
    .command("ignore")
    .description("mark a signal as intentionally ignored")
    .argument("<signal-id-or-key>", "signal id or key")
    .option("--reason <reason>", "ignore reason")
    .option("--idempotency-key <key>", "caller-controlled retry key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          reason?: string;
          idempotencyKey?: string;
        },
      ) => {
        await execute("signal.ignore", options, program, env, async (roots) =>
          ignoreSignal({
            roots,
            selector,
            ...(options.reason ? { reason: options.reason } : {}),
            ...(options.idempotencyKey
              ? { idempotencyKey: options.idempotencyKey }
              : {}),
          }),
        );
      },
    );

  signal
    .command("mark-duplicate")
    .description("mark a signal as duplicate of another signal")
    .argument("<signal-id-or-key>", "signal id or key")
    .requiredOption("--of <signal-id-or-key>", "duplicate source signal")
    .option("--reason <reason>", "duplicate reason")
    .option("--idempotency-key <key>", "caller-controlled retry key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          of: string;
          reason?: string;
          idempotencyKey?: string;
        },
      ) => {
        await execute(
          "signal.mark-duplicate",
          options,
          program,
          env,
          async (roots) =>
            markSignalDuplicate({
              roots,
              selector,
              of: options.of,
              ...(options.reason ? { reason: options.reason } : {}),
              ...(options.idempotencyKey
                ? { idempotencyKey: options.idempotencyKey }
                : {}),
            }),
        );
      },
    );

  signal
    .command("supersede")
    .description("mark a signal as superseded by another signal or item")
    .argument("<signal-id-or-key>", "signal id or key")
    .requiredOption(
      "--by <signal-or-item-id-or-key>",
      "superseding signal or item",
    )
    .option("--reason <reason>", "supersede reason")
    .option("--idempotency-key <key>", "caller-controlled retry key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          by: string;
          reason?: string;
          idempotencyKey?: string;
        },
      ) => {
        await execute(
          "signal.supersede",
          options,
          program,
          env,
          async (roots) =>
            supersedeSignal({
              roots,
              selector,
              by: options.by,
              ...(options.reason ? { reason: options.reason } : {}),
              ...(options.idempotencyKey
                ? { idempotencyKey: options.idempotencyKey }
                : {}),
            }),
        );
      },
    );

  const evidence = program
    .command("evidence")
    .description("manage item evidence records");

  evidence
    .command("add")
    .description("add evidence to a loop item from a JSON file")
    .argument("<item-id-or-key>", "item id or key")
    .requiredOption("--file <path>", "evidence JSON file")
    .option("--idempotency-key <key>", "caller-controlled retry key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          file: string;
          idempotencyKey?: string;
        },
      ) => {
        await execute("evidence.add", options, program, env, async (roots) =>
          addEvidence({
            roots,
            selector,
            file: options.file,
            ...(options.idempotencyKey
              ? { idempotencyKey: options.idempotencyKey }
              : {}),
          }),
        );
      },
    );

  evidence
    .command("list")
    .description("list evidence attached to a loop item")
    .argument("<item-id-or-key>", "item id or key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(async (selector: string, options: CommonOptions) => {
      await execute("evidence.list", options, program, env, async (roots) =>
        listEvidence({ roots, selector }),
      );
    });

  evidence
    .command("show")
    .description("show evidence by exact id or key")
    .argument("<evidence-id-or-key>", "evidence id or key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(async (selector: string, options: CommonOptions) => {
      await execute("evidence.show", options, program, env, async (roots) =>
        showEvidence({ roots, selector }),
      );
    });

  const artifact = program
    .command("artifact")
    .description("manage item artifact references");

  artifact
    .command("add")
    .description("add an artifact reference to a loop item from a JSON file")
    .argument("<item-id-or-key>", "item id or key")
    .requiredOption("--file <path>", "artifact JSON file")
    .option("--idempotency-key <key>", "caller-controlled retry key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          file: string;
          idempotencyKey?: string;
        },
      ) => {
        await execute("artifact.add", options, program, env, async (roots) =>
          addArtifact({
            roots,
            selector,
            file: options.file,
            ...(options.idempotencyKey
              ? { idempotencyKey: options.idempotencyKey }
              : {}),
          }),
        );
      },
    );

  artifact
    .command("list")
    .description("list artifacts attached to a loop item")
    .argument("<item-id-or-key>", "item id or key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(async (selector: string, options: CommonOptions) => {
      await execute("artifact.list", options, program, env, async (roots) =>
        listArtifacts({ roots, selector }),
      );
    });

  artifact
    .command("show")
    .description("show an artifact by exact id or key")
    .argument("<artifact-id-or-key>", "artifact id or key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(async (selector: string, options: CommonOptions) => {
      await execute("artifact.show", options, program, env, async (roots) =>
        showArtifact({ roots, selector }),
      );
    });

  const item = program
    .command("item")
    .description("manage OpenLoop loop items");

  item
    .command("create")
    .description("create a loop item from a JSON file")
    .requiredOption("--file <path>", "item JSON file")
    .option(
      "--from-signal <id-or-key>",
      "create and link from an exact signal id or key",
    )
    .option("--idempotency-key <key>", "caller-controlled retry key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        options: CommonOptions & {
          file: string;
          fromSignal?: string;
          idempotencyKey?: string;
        },
      ) => {
        await execute("item.create", options, program, env, async (roots) =>
          createItem({
            roots,
            file: options.file,
            ...(options.fromSignal ? { fromSignal: options.fromSignal } : {}),
            ...(options.idempotencyKey
              ? { idempotencyKey: options.idempotencyKey }
              : {}),
          }),
        );
      },
    );

  item
    .command("list")
    .description("list stored loop items")
    .option("--open", "only show open items")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(async (options: CommonOptions & { open?: boolean }) => {
      await execute("item.list", options, program, env, async (roots) =>
        listItems({ roots, open: Boolean(options.open) }),
      );
    });

  item
    .command("search")
    .description("search stored loop items by recovery text")
    .argument("<query>", "search query")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(async (query: string, options: CommonOptions) => {
      await execute("item.search", options, program, env, async (roots) =>
        searchItems({ roots, query }),
      );
    });

  item
    .command("show")
    .description("show a loop item by exact id or key")
    .argument("<id-or-key>", "item id or key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(async (selector: string, options: CommonOptions) => {
      await execute("item.show", options, program, env, async (roots) =>
        showItem({ roots, selector }),
      );
    });

  item
    .command("transition")
    .description("transition an open loop item to another lifecycle stage")
    .argument("<id-or-key>", "item id or key")
    .option("--to <stage>", "target lifecycle stage")
    .option("--reason <reason>", "transition reason")
    .option("--idempotency-key <key>", "caller-controlled retry key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          to?: string;
          reason?: string;
          idempotencyKey?: string;
        },
      ) => {
        await execute("item.transition", options, program, env, async (roots) =>
          transitionItem({
            roots,
            selector,
            ...(options.to ? { to: options.to } : {}),
            ...(options.reason ? { reason: options.reason } : {}),
            ...(options.idempotencyKey
              ? { idempotencyKey: options.idempotencyKey }
              : {}),
          }),
        );
      },
    );

  item
    .command("block")
    .description("mark an open loop item as blocked")
    .argument("<id-or-key>", "item id or key")
    .option("--reason <reason>", "blocking reason")
    .option("--idempotency-key <key>", "caller-controlled retry key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          reason?: string;
          idempotencyKey?: string;
        },
      ) => {
        await execute("item.block", options, program, env, async (roots) =>
          blockItem({
            roots,
            selector,
            ...(options.reason ? { reason: options.reason } : {}),
            ...(options.idempotencyKey
              ? { idempotencyKey: options.idempotencyKey }
              : {}),
          }),
        );
      },
    );

  item
    .command("reopen")
    .description("reopen a blocked or closed loop item")
    .argument("<id-or-key>", "item id or key")
    .option("--reason <reason>", "reopen reason")
    .option("--idempotency-key <key>", "caller-controlled retry key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          reason?: string;
          idempotencyKey?: string;
        },
      ) => {
        await execute("item.reopen", options, program, env, async (roots) =>
          reopenItem({
            roots,
            selector,
            ...(options.reason ? { reason: options.reason } : {}),
            ...(options.idempotencyKey
              ? { idempotencyKey: options.idempotencyKey }
              : {}),
          }),
        );
      },
    );

  item
    .command("close")
    .description("close a loop item with an explicit disposition")
    .argument("<id-or-key>", "item id or key")
    .option("--disposition <disposition>", "close disposition")
    .option("--reason <reason>", "close reason")
    .option("--idempotency-key <key>", "caller-controlled retry key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          disposition?: string;
          reason?: string;
          idempotencyKey?: string;
        },
      ) => {
        await execute("item.close", options, program, env, async (roots) =>
          closeItem({
            roots,
            selector,
            ...(options.disposition
              ? { disposition: options.disposition }
              : {}),
            ...(options.reason ? { reason: options.reason } : {}),
            ...(options.idempotencyKey
              ? { idempotencyKey: options.idempotencyKey }
              : {}),
          }),
        );
      },
    );

  const itemRelation = item
    .command("relation")
    .description("manage structural relations between loop items");

  itemRelation
    .command("add")
    .description("add a structural relation from one loop item to another")
    .argument("<source-item-id-or-key>", "source item id or key")
    .requiredOption(
      "--kind <kind>",
      "depends_on, part_of, relates_to, or supersedes",
    )
    .requiredOption("--target <id-or-key>", "target item id or key")
    .option("--key <key>", "readable stable relation key")
    .option("--reason <reason>", "relation reason")
    .option("--idempotency-key <key>", "caller-controlled retry key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        sourceSelector: string,
        options: CommonOptions & {
          kind?: string;
          target?: string;
          key?: string;
          reason?: string;
          idempotencyKey?: string;
        },
      ) => {
        await execute(
          "item.relation.add",
          options,
          program,
          env,
          async (roots) =>
            addItemRelation({
              roots,
              sourceSelector,
              ...(options.target ? { targetSelector: options.target } : {}),
              ...(options.kind ? { kind: options.kind } : {}),
              ...(options.key ? { key: options.key } : {}),
              ...(options.reason ? { reason: options.reason } : {}),
              ...(options.idempotencyKey
                ? { idempotencyKey: options.idempotencyKey }
                : {}),
            }),
        );
      },
    );

  itemRelation
    .command("list")
    .description("list structural relations for a loop item")
    .argument("<item-id-or-key>", "item id or key")
    .option("--direction <direction>", "incoming, outgoing, or all", "all")
    .option(
      "--status <status>",
      "active, satisfied, waived, removed, or all",
      "all",
    )
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          direction?: string;
          status?: string;
        },
      ) => {
        await execute(
          "item.relation.list",
          options,
          program,
          env,
          async (roots) =>
            listItemRelations({
              roots,
              selector,
              ...(options.direction ? { direction: options.direction } : {}),
              ...(options.status ? { status: options.status } : {}),
            }),
        );
      },
    );

  itemRelation
    .command("satisfy")
    .description("mark an active item relation as satisfied")
    .argument("<relation-id-or-key>", "relation id or key")
    .option("--reason <reason>", "satisfaction reason")
    .option("--evidence <id-or-key>", "supporting evidence id or key")
    .option("--idempotency-key <key>", "caller-controlled retry key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          reason?: string;
          evidence?: string;
          idempotencyKey?: string;
        },
      ) => {
        await execute(
          "item.relation.satisfy",
          options,
          program,
          env,
          async (roots) =>
            satisfyItemRelation({
              roots,
              selector,
              ...(options.reason ? { reason: options.reason } : {}),
              ...(options.evidence ? { evidence: options.evidence } : {}),
              ...(options.idempotencyKey
                ? { idempotencyKey: options.idempotencyKey }
                : {}),
            }),
        );
      },
    );

  itemRelation
    .command("waive")
    .description("mark an active item relation as waived")
    .argument("<relation-id-or-key>", "relation id or key")
    .option("--reason <reason>", "waiver reason")
    .option("--evidence <id-or-key>", "supporting evidence id or key")
    .option("--idempotency-key <key>", "caller-controlled retry key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          reason?: string;
          evidence?: string;
          idempotencyKey?: string;
        },
      ) => {
        await execute(
          "item.relation.waive",
          options,
          program,
          env,
          async (roots) =>
            waiveItemRelation({
              roots,
              selector,
              ...(options.reason ? { reason: options.reason } : {}),
              ...(options.evidence ? { evidence: options.evidence } : {}),
              ...(options.idempotencyKey
                ? { idempotencyKey: options.idempotencyKey }
                : {}),
            }),
        );
      },
    );

  itemRelation
    .command("remove")
    .description("mark an item relation as removed")
    .argument("<relation-id-or-key>", "relation id or key")
    .option("--reason <reason>", "removal reason")
    .option("--idempotency-key <key>", "caller-controlled retry key")
    .option("--root <path>", "project root or .openloop anchor override")
    .option("--json", "print a JSON response envelope")
    .action(
      async (
        selector: string,
        options: CommonOptions & {
          reason?: string;
          idempotencyKey?: string;
        },
      ) => {
        await execute(
          "item.relation.remove",
          options,
          program,
          env,
          async (roots) =>
            removeItemRelation({
              roots,
              selector,
              ...(options.reason ? { reason: options.reason } : {}),
              ...(options.idempotencyKey
                ? { idempotencyKey: options.idempotencyKey }
                : {}),
            }),
        );
      },
    );

  await program.parseAsync(argv);
}

async function execute<T>(
  commandName: string,
  options: CommonOptions,
  program: Command,
  env: NodeJS.ProcessEnv,
  run: (roots: RootInputs) => Promise<CommandResult<T>>,
): Promise<void> {
  const rootFlag =
    options.root ?? (program.opts<CommonOptions>().root || undefined);
  const roots = {
    cwd: process.cwd(),
    ...(rootFlag ? { rootFlag } : {}),
    ...(env.OPENLOOP_ROOT ? { envRoot: env.OPENLOOP_ROOT } : {}),
    ...(env.OPENLOOP_HOME ? { envHome: env.OPENLOOP_HOME } : {}),
  };
  const json = Boolean(options.json);

  try {
    assertRegisteredCommandId(commandName);
    const result = await run(roots);
    if (json) {
      const envelopeInput = {
        command: commandName,
        data: result.data,
        ...(result.workbench ? { workbench: result.workbench } : {}),
        ...(result.eventId ? { eventId: result.eventId } : {}),
        ...(result.idempotencyKey
          ? { idempotencyKey: result.idempotencyKey }
          : {}),
        ...(result.idempotentReplay === undefined
          ? {}
          : { idempotentReplay: result.idempotentReplay }),
      };

      console.log(JSON.stringify(successEnvelope(envelopeInput), null, 2));
      return;
    }

    renderHuman(commandName, result.data);
  } catch (error) {
    const openLoopError = toOpenLoopError(error);
    const workbench = await tryResolveWorkbenchMeta(roots);
    if (json) {
      console.log(
        JSON.stringify(
          failureEnvelope({
            command: commandName,
            error: openLoopError,
            ...(workbench ? { workbench } : {}),
          }),
          null,
          2,
        ),
      );
    } else {
      console.error(`error: ${openLoopError.message}`);
    }
    process.exitCode = openLoopError.exitCode;
  }
}

async function tryResolveWorkbenchMeta(
  roots: RootInputs,
): Promise<WorkbenchMeta | undefined> {
  try {
    const resolution = await resolveAnchorForCommand(roots);
    return toWorkbenchMeta(await loadWorkbench(resolution));
  } catch {
    return undefined;
  }
}

function renderHuman(commandName: string, data: unknown): void {
  if (commandName === "init" && isRecord(data)) {
    const backend = isRecord(data.backend) ? data.backend : {};
    const created =
      data.created === true ? "Initialized" : "Already initialized";
    console.log(
      `${created} OpenLoop workbench at ${String(backend.anchor ?? "")}`,
    );
    return;
  }

  if (commandName === "status" && isRecord(data)) {
    const project = isRecord(data.project) ? data.project : {};
    const backend = isRecord(data.backend) ? data.backend : {};
    console.log(`OpenLoop workbench: ${String(project.name ?? "")}`);
    console.log(`backend: ${String(backend.type ?? "")}`);
    console.log(`anchor: ${String(backend.anchor ?? "")}`);
    console.log(`state_root: ${String(backend.state_root ?? "")}`);
    return;
  }

  if (commandName === "validate" && isRecord(data)) {
    console.log(
      data.valid === true
        ? "OpenLoop workbench is valid."
        : "OpenLoop workbench is invalid.",
    );
    return;
  }

  if (commandName === "contract.show" && isRecord(data)) {
    const contract = isRecord(data.contract) ? data.contract : {};
    console.log(`Input contract: ${String(contract.kind ?? "")}`);
    return;
  }

  if (commandName.startsWith("check.input.") && isRecord(data)) {
    const accepted = data.would_be_accepted === true;
    console.log(accepted ? "Input would be accepted." : "Input needs changes.");
    return;
  }

  if (commandName === "export" && isRecord(data)) {
    const exported = isRecord(data.export) ? data.export : {};
    console.log(`Exported OpenLoop state to ${String(exported.path ?? "")}`);
    return;
  }

  if (commandName === "import" && isRecord(data)) {
    const dryRun = data.dry_run === true;
    console.log(
      dryRun ? "OpenLoop import dry run complete." : "Imported OpenLoop state.",
    );
    return;
  }

  if (commandName === "report.open" && isRecord(data)) {
    const counts = isRecord(data.counts) ? data.counts : {};
    console.log("OpenLoop open report");
    console.log(`open_items: ${String(counts.open_items ?? 0)}`);
    console.log(`blocked_items: ${String(counts.blocked_items ?? 0)}`);
    console.log(
      `unprocessed_signals: ${String(counts.unprocessed_signals ?? 0)}`,
    );
    console.log(
      `validation_blockers: ${String(counts.validation_blockers ?? 0)}`,
    );
    return;
  }

  if (commandName === "agenda.list" && isRecord(data)) {
    const entries = Array.isArray(data.entries) ? data.entries : [];
    console.log(`Agenda entries: ${entries.length}`);
    return;
  }

  if (commandName === "agenda.show" && isRecord(data)) {
    const entry = isRecord(data.entry) ? data.entry : {};
    console.log(`Agenda entry: ${String(entry.id ?? "")}`);
    return;
  }

  if (commandName === "stage.prepare" && isRecord(data)) {
    const contextPack = isRecord(data.context_pack) ? data.context_pack : {};
    console.log(
      `Wrote OpenLoop context pack to ${String(contextPack.path ?? "")}`,
    );
    return;
  }

  if (commandName === "stage.result.submit" && isRecord(data)) {
    const stageResult = isRecord(data.stage_result) ? data.stage_result : {};
    console.log(`Submitted stage result ${String(stageResult.id ?? "")}`);
    return;
  }

  if (commandName === "stage.result.show" && isRecord(data)) {
    const stageResult = isRecord(data.stage_result) ? data.stage_result : {};
    console.log(`Latest stage result: ${String(stageResult.id ?? "none")}`);
    return;
  }

  if (commandName === "signal.search" && isRecord(data)) {
    const signals = Array.isArray(data.signals) ? data.signals : [];
    console.log(`Signals matched: ${signals.length}`);
    return;
  }

  if (commandName === "item.search" && isRecord(data)) {
    const items = Array.isArray(data.items) ? data.items : [];
    console.log(`Items matched: ${items.length}`);
    return;
  }

  if (commandName === "item.relation.list" && isRecord(data)) {
    const relations = Array.isArray(data.relations) ? data.relations : [];
    console.log(`Item relations: ${relations.length}`);
    return;
  }

  if (commandName.startsWith("item.relation.") && isRecord(data)) {
    const relation = isRecord(data.relation) ? data.relation : {};
    console.log(`Updated item relation ${String(relation.key ?? "")}`);
    return;
  }

  if (
    [
      "signal.link",
      "signal.ignore",
      "signal.mark-duplicate",
      "signal.supersede",
    ].includes(commandName) &&
    isRecord(data)
  ) {
    const signal = isRecord(data.signal) ? data.signal : {};
    console.log(`Updated signal ${String(signal.key ?? "")}`);
    return;
  }

  if (commandName === "evidence.add" && isRecord(data)) {
    const evidence = isRecord(data.evidence) ? data.evidence : {};
    console.log(`Added evidence ${String(evidence.key ?? "")}`);
    return;
  }

  if (commandName === "evidence.list" && isRecord(data)) {
    const evidence = Array.isArray(data.evidence) ? data.evidence : [];
    console.log(`Evidence records: ${evidence.length}`);
    return;
  }

  if (commandName === "evidence.show" && isRecord(data)) {
    const evidence = isRecord(data.evidence) ? data.evidence : {};
    console.log(`Evidence: ${String(evidence.key ?? "")}`);
    return;
  }

  if (commandName === "artifact.add" && isRecord(data)) {
    const artifact = isRecord(data.artifact) ? data.artifact : {};
    console.log(`Added artifact ${String(artifact.key ?? "")}`);
    return;
  }

  if (commandName === "artifact.list" && isRecord(data)) {
    const artifacts = Array.isArray(data.artifacts) ? data.artifacts : [];
    console.log(`Artifacts: ${artifacts.length}`);
    return;
  }

  if (commandName === "artifact.show" && isRecord(data)) {
    const artifact = isRecord(data.artifact) ? data.artifact : {};
    console.log(`Artifact: ${String(artifact.key ?? "")}`);
    return;
  }

  console.log(String(data));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runCli();
}
