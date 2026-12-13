import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { taskTables } from "../templates/.omp/scripts/docs-check";
import {
  CODE_FILE,
  EVIDENCE_DIR,
  UI_FILE,
  designProblem,
  evidenceProblems,
  resolveRef,
  specProblem,
} from "../templates/.omp/scripts/gates";
import type { Exec } from "../templates/.omp/scripts/gates";
import type {
  ExtensionAPI,
  ExtensionContext,
} from "@oh-my-pi/pi-coding-agent/extensibility/extensions";

export const STAGES = ["intake", "stack", "design", "setup", "loop", "release"] as const;
export type Stage = (typeof STAGES)[number];
/** METHOD §2 steps 1-8, in order. */
export const STEPS = [
  "read",
  "branch",
  "test-first",
  "prove",
  "review",
  "fix",
  "PR",
  "tell",
] as const;

export type FlowState = {
  stage: Stage;
  /** IPD phase of the current task. */
  phase: number | undefined;
  task: { id: string; title: string } | undefined;
  /** METHOD §2 step 1-8, only while a task is being worked (setup or loop). */
  step: number | undefined;
  next: string;
  owner: string[];
  stranded: string | undefined;
};

const read = (root: string, file: string): string => {
  const path = join(root, file);
  return existsSync(path) ? readFileSync(path, "utf8") : "";
};

const execIn =
  (cwd: string): Exec =>
  async (cmd, args) => {
    const proc = Bun.spawn([cmd, ...args], { cwd, stdout: "pipe", stderr: "ignore" });
    const stdout = await new Response(proc.stdout).text();
    return { code: await proc.exited, stdout };
  };

type Task = { id: string; phase: number; title: string; done: boolean };

/** Rows of the IPD task tables (a `#` column and a `Task` column); the last cell holds `[ ]` or `[x]`. */
const ipdTasks = (ipd: string): Task[] =>
  taskTables(ipd).flatMap((table) => {
    const task = table.header.findIndex((cell) => /^task$/iu.test(cell));
    return table.rows.flatMap(({ cells }) => {
      const id = cells[0] ?? "";
      return /^\d+\.\d+$/u.test(id)
        ? [
            {
              id,
              phase: Number(id.split(".")[0]),
              title: (cells[task] ?? "").replaceAll(String.raw`\|`, "|"),
              done: /^\[x\]$/iu.test(cells.at(-1) ?? ""),
            },
          ]
        : [];
    });
  });

const lines = (text: string): string[] => text.split("\n").filter((line) => line !== "");

type Loop = { step: number; stranded: string | undefined };

const dirtyCode = (porcelain: string): string[] =>
  lines(porcelain)
    .map((line) => line.slice(3))
    .filter(
      (file) =>
        !file.startsWith(`${EVIDENCE_DIR}/`) && (CODE_FILE.test(file) || UI_FILE.test(file)),
    );

/** Best-effort METHOD §2 step from the branch, working tree, commits ahead of base and review verdicts. */
const loopStep = async (root: string): Promise<Loop> => {
  const exec = execIn(root);
  const [branch, status, staging, main, head] = await Promise.all([
    exec("git", ["rev-parse", "--abbrev-ref", "HEAD"]),
    exec("git", ["status", "--porcelain"]),
    resolveRef(exec, "staging"),
    resolveRef(exec, "main"),
    exec("git", ["rev-parse", "HEAD"]),
  ]);
  const name = branch.stdout.trim();
  const onBase = ["staging", "main", "master", "HEAD", ""].includes(name);
  const dirty = dirtyCode(status.stdout);
  const dirtyNote =
    dirty.length === 0
      ? undefined
      : `${dirty.length} code file(s) changed and not committed${onBase ? ` on ${name}, not on a task branch` : ""}`;
  if (onBase) {
    return { step: dirty.length > 0 ? 2 : 1, stranded: dirtyNote };
  }
  const base = staging ?? main;
  const ahead =
    base === undefined ? undefined : await exec("git", ["rev-list", "--count", `${base}..HEAD`]);
  if (base === undefined || Number(ahead?.stdout) === 0 || dirty.length > 0) {
    return { step: 3, stranded: dirtyNote };
  }
  const problems = await evidenceProblems(exec, base, "HEAD");
  if (problems.length === 0) {
    return { step: 7, stranded: undefined };
  }
  return {
    step: 5,
    stranded: `HEAD ${head.stdout.trim().slice(0, 7)}: ${problems.join("; ")}`,
  };
};

const STEP_NEXT = [
  "read the task and the docs it names",
  "branch from staging: feat/<task> or fix/<thing>",
  "write the failing test, then the smallest code that passes",
  "tick the IPD task, commit, run `bun run check`, tests and a verify-<app> drive",
  "review the committed HEAD with the required agents, then commit .omp/evidence/",
  "fix review findings (test first), then prove again",
  "open the PR into staging",
  "tell the owner what changed, in one line",
];

const STAGE_NEXT: Partial<Record<Stage, string>> = {
  intake: "product-spec: write PRD and IPD, then summarise for the owner",
  stack: "pick the stack from STACKS.md and pin it in TRD §3",
  design: "design in Doop, pass the design gate, set frames ready_for_dev",
  release: "release summary for the owner; owner-only steps via wizard",
};

const nextLine = (stage: Stage, step: number | undefined, task: Task | undefined): string =>
  STAGE_NEXT[stage] ?? `task ${task?.id ?? ""}: ${STEP_NEXT[(step ?? 1) - 1] ?? ""}`;

const ownerItems = (stage: Stage, tasks: Task[]): string[] => {
  if (stage === "design") {
    return ["sign in to Doop and Mobbin"];
  }
  const phase0 = tasks.filter((task) => task.phase === 0);
  const setupDone = phase0.length > 0 && phase0.every((task) => task.done);
  const loopTouched = tasks.some((task) => task.phase > 0 && task.done);
  return [
    ...(setupDone && !loopTouched ? ["METHOD §8.4: server-side protection (once per repo)"] : []),
    ...(stage === "release" ? ["release steps"] : []),
  ];
};

const stageOf = (root: string, tasks: Task[], open: Task | undefined): Stage => {
  const trd = read(root, "docs/TRD.md");
  if (specProblem(root) !== undefined || tasks.length === 0) {
    return "intake";
  }
  if (trd === "" || trd.includes("<product>")) {
    return "stack";
  }
  if (designProblem(root) !== undefined && !tasks.some((task) => task.done)) {
    return "design";
  }
  if (open === undefined) {
    return "release";
  }
  return open.phase === 0 ? "setup" : "loop";
};

/** Where a kit project stands in METHOD §1 and §2; undefined outside a kit project. Local files and git only. */
export const flowState = async (dir: string): Promise<FlowState | undefined> => {
  const root = resolve(dir);
  if (!existsSync(join(root, ".omp", "kit-lock.json"))) {
    return undefined;
  }
  const tasks = ipdTasks(read(root, "docs/IPD.md"));
  const open = tasks.find((task) => !task.done);
  const stage = stageOf(root, tasks, open);
  const working = stage === "setup" || stage === "loop";
  const { step, stranded } = working
    ? await loopStep(root)
    : { step: undefined, stranded: undefined };
  return {
    stage,
    phase: working ? open?.phase : undefined,
    task: working && open !== undefined ? { id: open.id, title: open.title } : undefined,
    step,
    next: nextLine(stage, step, open),
    owner: ownerItems(stage, tasks),
    stranded,
  };
};

export type Paint = (color: "success" | "accent" | "muted" | "warning", text: string) => string;
const plain: Paint = (_color, text) => text;

const clip = (text: string, width: number): string =>
  text.length <= width ? text : `${text.slice(0, width - 1)}…`;

/** Footer: `▶ loop 4/8 prove · task 1.3 · next: review · owner: 1`. */
export const statusLine = (state: FlowState, paint: Paint = plain): string => {
  const at = STAGES.indexOf(state.stage) + 1;
  const where =
    state.step === undefined
      ? `${state.stage} ${at}/${STAGES.length}`
      : `${state.stage} ${state.step}/${STEPS.length} ${STEPS[state.step - 1]}`;
  const parts = [
    `▶ ${where}`,
    ...(state.task === undefined ? [] : [`task ${state.task.id}`]),
    ...(state.step !== undefined && state.step < STEPS.length
      ? [`next: ${STEPS[state.step] ?? ""}`]
      : []),
    ...(state.owner.length > 0 ? [`owner: ${state.owner.length}`] : []),
  ];
  const text = parts.join(" · ");
  return state.stranded === undefined
    ? paint("accent", text)
    : `${paint("warning", "⚠")} ${paint("accent", text)}`;
};

/** Terminal tab title: `hqk · 1.3 prove`. */
export const titleLine = (state: FlowState): string =>
  `hqk · ${state.task?.id ?? state.stage}${state.step === undefined ? "" : ` ${STEPS[state.step - 1]}`}`;

type Color = Parameters<Paint>[0];
type Segment = [Color | undefined, string];

const INNER = 74;

const progress = (index: number, now: number): [string, Color] => {
  if (index < now) {
    return ["✓", "success"];
  }
  return index === now ? ["▶", "accent"] : ["○", "muted"];
};

/** One box row: segments padded to the inner width, painted after padding so columns hold. */
const boxRow = (segments: Segment[], paint: Paint): string => {
  const used = segments.reduce((sum, [, text]) => sum + text.length, 0);
  const body = segments.map(([color, text]) => (color === undefined ? text : paint(color, text)));
  return `│ ${body.join("")}${" ".repeat(Math.max(0, INNER - used))} │`;
};

const label = (state: FlowState): string => {
  const { task } = state;
  return task === undefined
    ? `Now · ${state.stage}`
    : `Phase ${state.phase} · task ${task.id} ${task.title}`;
};

/** The pipeline panel: done stages collapsed on one line, the active stage expanded in a box. */
export const panelLines = (state: FlowState, paint: Paint = plain): string[] => {
  const now = STAGES.indexOf(state.stage);
  const stages = STAGES.map((name, index) => {
    let tie = " ─ ";
    if (index === 0) {
      tie = " ";
    } else if (index === now) {
      tie = " ─";
    }
    const [mark, color] = progress(index, now);
    return (
      paint("muted", tie) + paint(color, `${mark} ${index === now ? name.toUpperCase() : name}`)
    );
  });
  const title = clip(label(state), INNER - 4);
  const body: string[] = [];
  if (state.step !== undefined) {
    const current = state.step;
    const steps = STEPS.flatMap((name, index): Segment[] => {
      const n = index + 1;
      const [mark, color] = progress(n, current);
      return [
        [color, `${mark} ${name}`],
        [undefined, n < STEPS.length ? " " : ""],
      ];
    });
    body.push(boxRow(steps, paint));
  }
  const owner = state.owner.length === 0 ? "nothing" : state.owner.join("; ");
  body.push(
    boxRow(
      [
        ["muted", "next   "],
        [undefined, clip(state.next, INNER - 7)],
      ],
      paint,
    ),
    boxRow(
      [
        ["muted", "owner  "],
        [undefined, clip(owner, INNER - 7)],
      ],
      paint,
    ),
  );
  if (state.stranded !== undefined) {
    body.push(boxRow([["warning", clip(`⚠ ${state.stranded}`, INNER)]], paint));
  }
  return [
    stages.join(""),
    `╭─ ${title} ${"─".repeat(INNER - title.length - 1)}╮`,
    ...body,
    `╰${"─".repeat(INNER + 2)}╯`,
  ];
};

/** The system-prompt block: where the project stands, so the AI starts from it. */
export const promptBlock = (state: FlowState): string =>
  [
    "## Flow state",
    `- stage: ${state.stage} (${STAGES.indexOf(state.stage) + 1}/${STAGES.length})`,
    ...(state.task === undefined
      ? []
      : [`- task: ${state.task.id} ${state.task.title} (phase ${state.phase})`]),
    ...(state.step === undefined
      ? []
      : [
          `- loop step: ${state.step}/${STEPS.length} ${STEPS[state.step - 1]} (best guess from git)`,
        ]),
    `- next: ${state.next}`,
    ...(state.owner.length > 0 ? [`- waiting on the owner: ${state.owner.join("; ")}`] : []),
    ...(state.stranded === undefined ? [] : [`- left open: ${state.stranded}`]),
  ].join("\n");

export const strandMessage = (stranded: string): string =>
  `The last turn ended with the IPD task loop half done: ${stranded}. Finish that step first, or tell the owner in one line why it stays open.`;

const KEY = "hqk-flow";

export default function kitFlow(pi: ExtensionAPI): void {
  let panel = true;
  let last: FlowState | undefined;

  const refresh = async (ctx: ExtensionContext): Promise<void> => {
    last = await flowState(ctx.cwd);
    const { theme } = ctx.ui;
    const paint: Paint = (color, text) => theme.fg(color, text);
    ctx.ui.setStatus(KEY, last === undefined ? undefined : statusLine(last, paint));
    ctx.ui.setWidget(KEY, last === undefined || !panel ? undefined : panelLines(last, paint));
    if (last !== undefined) {
      ctx.ui.setTitle(titleLine(last));
    }
  };

  pi.on("session_start", async (_event, ctx) => {
    if (ctx.agent.kind !== "sub") {
      await refresh(ctx);
    }
  });

  pi.on("before_agent_start", async (event, ctx) => {
    const state = await flowState(ctx.cwd);
    return state === undefined
      ? undefined
      : { systemPrompt: [...event.systemPrompt, promptBlock(state)] };
  });

  pi.on("agent_end", async (_event, ctx) => {
    if (ctx.agent.kind === "sub") {
      return;
    }
    await refresh(ctx);
    if (last?.stranded !== undefined) {
      pi.sendMessage(
        { customType: KEY, content: strandMessage(last.stranded), display: true },
        { deliverAs: "nextTurn" },
      );
    }
  });

  pi.registerCommand("flow", {
    description: "Show or hide the pipeline panel above the editor",
    handler: async (_args, ctx) => {
      panel = !panel;
      await refresh(ctx);
    },
  });
}
