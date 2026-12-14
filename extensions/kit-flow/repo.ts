/** Where a kit project stands, worked out from local files and git only. */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { column, taskTables } from "../../templates/.omp/scripts/docs-check";
import {
  CODE_FILE,
  EVIDENCE_DIR,
  UI_FILE,
  baseRef,
  designProblem,
  evidenceProblems,
  read,
  specProblem,
} from "../../templates/.omp/scripts/gates";
import type { Exec } from "../../templates/.omp/scripts/gates";
import { STAGES, STEPS } from "./model";
import type { FlowState, Stage, Stranded } from "./model";

type Task = { id: string; phase: number; title: string; done: boolean };

/** Rows of the IPD task tables (a `#` column and a `Task` column); the last cell holds `[ ]` or `[x]`. */
const ipdTasks = (ipd: string): Task[] =>
  taskTables(ipd).flatMap((table) => {
    const task = column(table, /^task$/iu);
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

type Loop = {
  step: number;
  stranded: Stranded | undefined;
  base: string | undefined;
  branch: string | undefined;
  /** The branch has commits ahead of base: the work is committed. */
  ahead: boolean;
};

/** Code paths in `git status --porcelain -z`: entries are `XY path`; a rename or copy is followed by its old path. */
const dirtyCode = (porcelain: string): string[] => {
  const files: string[] = [];
  let skip = false;
  for (const entry of porcelain.split("\0")) {
    if (skip) {
      skip = false;
    } else if (entry.length > 3) {
      files.push(entry.slice(3));
      skip = /[RC]/u.test(entry.slice(0, 2));
    }
  }
  return files.filter(
    (file) => !file.startsWith(`${EVIDENCE_DIR}/`) && (CODE_FILE.test(file) || UI_FILE.test(file)),
  );
};

/** Branches that are a base, not a task branch. */
const BASE_BRANCHES = new Set(["staging", "main", "master", "HEAD", ""]);

/**
 * What the tracker's task state belongs to: the branch on a task branch (one branch per task, so
 * ticking the IPD row mid-task does not change it), the task id on a base branch.
 */
export const scopeOf = (flow: FlowState | undefined): string | undefined => {
  if (flow?.task === undefined) {
    return undefined;
  }
  const onBase = BASE_BRANCHES.has(flow.branch ?? "");
  return onBase ? flow.task.id : flow.branch;
};

/** Best-effort METHOD §2 step from the branch, working tree, commits ahead of base and review verdicts. */
const loopStep = async (exec: Exec): Promise<Loop> => {
  const [branch, status, base, head] = await Promise.all([
    exec("git", ["rev-parse", "--abbrev-ref", "HEAD"]),
    exec("git", ["status", "--porcelain", "-z", "--untracked-files=all"]),
    baseRef(exec),
    exec("git", ["rev-parse", "HEAD"]),
  ]);
  const name = branch.stdout.trim();
  const onBase = BASE_BRANCHES.has(name);
  const dirty = dirtyCode(status.stdout);
  const dirtyNote: Stranded | undefined =
    dirty.length === 0
      ? undefined
      : {
          kind: onBase ? "onBase" : "uncommitted",
          text: `${dirty.length} code file(s) changed and not committed${onBase ? ` on ${name}, not on a task branch` : ""}`,
        };
  if (onBase) {
    return {
      step: dirty.length > 0 ? 2 : 1,
      stranded: dirtyNote,
      base,
      branch: name,
      ahead: false,
    };
  }
  const count =
    base === undefined ? undefined : await exec("git", ["rev-list", "--count", `${base}..HEAD`]);
  const ahead = Number(count?.stdout) > 0;
  if (base === undefined || !ahead || dirty.length > 0) {
    return { step: 3, stranded: dirtyNote, base, branch: name, ahead };
  }
  const problems = await evidenceProblems(exec, base, "HEAD");
  if (problems.length === 0) {
    return { step: 7, stranded: undefined, base, branch: name, ahead };
  }
  return {
    step: 5,
    stranded: {
      kind: "review",
      text: `HEAD ${head.stdout.trim().slice(0, 7)}: ${problems.join("; ")}`,
    },
    base,
    branch: name,
    ahead,
  };
};

/** Next text per step, for the steps `loopStep` can reach (1, 2, 3, 5, 7). */
const STEP_NEXT: Record<number, (base: string) => string> = {
  1: () => "read the task and the docs it names",
  2: (base) => `branch from ${base}: feat/<task> or fix/<thing>`,
  3: () => "write the failing test, then the smallest code that passes",
  5: () => "review the committed HEAD with the required agents, then commit .omp/evidence/",
  7: (base) => `open the PR into ${base}`,
};

const STAGE_NEXT: Partial<Record<Stage, string>> = {
  intake: "product-spec: write PRD and IPD, then summarise for the owner",
  stack: "pick the stack from STACKS.md and pin it in TRD §3",
  design: "design in Doop, pass the design gate, set frames ready_for_dev",
  release: "release summary for the owner; owner-only steps via wizard",
};

const nextLine = (
  stage: Stage,
  step: number | undefined,
  task: Task | undefined,
  base: string | undefined,
): string =>
  STAGE_NEXT[stage] ??
  `task ${task?.id ?? ""}: ${STEP_NEXT[step ?? 1]?.(base ?? "the base branch") ?? ""}`;

const ownerItems = (stage: Stage, tasks: Task[]): string[] => {
  if (stage === "design") {
    return ["sign in to Doop and Mobbin"];
  }
  const phase0 = tasks.filter((task) => task.phase === 0);
  const setupDone = phase0.length > 0 && phase0.every((task) => task.done);
  const loopTouched = tasks.some((task) => task.phase > 0 && task.done);
  return [
    ...(setupDone && !loopTouched
      ? ["run the GitHub protection commands (METHOD §8.4; policy only if the repo is public)"]
      : []),
    ...(stage === "release" ? ["do the release steps"] : []),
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
export const flowState = async (dir: string, exec: Exec): Promise<FlowState | undefined> => {
  const root = resolve(dir);
  if (!existsSync(join(root, ".omp", "kit-lock.json"))) {
    return undefined;
  }
  const tasks = ipdTasks(read(root, "docs/IPD.md"));
  const open = tasks.find((task) => !task.done);
  const stage = stageOf(root, tasks, open);
  const working = stage === "setup" || stage === "loop";
  const loop: Partial<Loop> = working ? await loopStep(exec) : {};
  return {
    stage,
    phase: working ? open?.phase : undefined,
    task: working && open !== undefined ? { id: open.id, title: open.title } : undefined,
    step: loop.step,
    next: nextLine(stage, loop.step, open, loop.base),
    owner: ownerItems(stage, tasks),
    stranded: loop.stranded,
    base: loop.base,
    branch: loop.branch,
    ahead: loop.ahead === true,
  };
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
    ...(state.stranded === undefined ? [] : [`- left open: ${state.stranded.text}`]),
  ].join("\n");

/** One reminder per stranded state; a step that waits on the owner, a commit or a branch says so and stops there. */
export const strandMessage = (state: FlowState, stranded: Stranded): string => {
  const said = `The last turn ended with the IPD task loop half done: ${stranded.text}.`;
  if (state.owner.length > 0) {
    return `${said} It waits on the owner (${state.owner.join("; ")}): tell them in one line, do not repeat it.`;
  }
  if (stranded.kind === "onBase") {
    const base = state.base ?? "the base branch";
    return `${said} Branch from ${base} (feat/<task> or fix/<thing>), carry the changes over, then commit.`;
  }
  if (stranded.kind === "uncommitted") {
    return `${said} The review waits for the commit: commit first, then review.`;
  }
  return `${said} Finish that step first, or tell the owner in one line why it stays open.`;
};
