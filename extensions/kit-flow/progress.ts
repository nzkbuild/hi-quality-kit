import { STAGES, STEP, STEPS, nodeOf } from "./model";
import type { FlowState } from "./model";
import { effectiveStep, isDone, todoTotal } from "./tracker";
import type { Red, Tracker } from "./tracker";
import { markMs } from "./draw";
import type { Inputs } from "./draw";

/** Loop steps drawn as a chain; `fix` (6) hangs under review as a back-edge. */
export const CHAIN: number[] = Object.values(STEP).filter((s) => s !== STEP.fix);

export type Progress = {
  done: number;
  total: number;
  pct: number;
  etaMs: number | undefined;
  approx: boolean;
};

/** Effective step of the flow's task: the repo's git guess corrected by what the tracker saw run. */
export const stepOf = (flow: FlowState, t: Tracker): { cur: number; red: Red | undefined } =>
  effectiveStep(flow.step ?? 1, t);

/** Position in `CHAIN` of the node that shows `cur`; a fix sits under review. */
export const chainIdx = (cur: number): number => Math.max(0, CHAIN.indexOf(nodeOf(cur)));

/** The chain step that follows `cur`; after a fix the review runs again. */
export const stepAfter = (cur: number): number =>
  cur === STEP.fix ? STEP.review : (CHAIN[CHAIN.indexOf(cur) + 1] ?? 0);

const finishedMs = (t: Tracker, prefix: string): number[] =>
  [...t.marks]
    .filter(([key, m]) => key.startsWith(prefix) && m.end !== undefined && m.unseen !== true)
    .map(([, m]) => (m.end ?? m.start) - m.start);

export const todoCounts = (t: Tracker): { done: number; total: number } => ({
  done: t.todos.reduce((n, p) => n + p.tasks.filter((k) => isDone(k.status)).length, 0),
  total: todoTotal(t.todos),
});

type Counts = {
  done: number;
  total: number;
  durations: number[];
  /** Mark key of the node running now, whose elapsed time the estimate counts. */
  running?: string;
};

const runningTodo = (t: Tracker): string | undefined => {
  const phase = t.todos.find((p) => p.tasks.some((k) => k.status === "in_progress"));
  const task = phase?.tasks.find((k) => k.status === "in_progress");
  return phase === undefined || task === undefined ? undefined : `t:${phase.name}/${task.content}`;
};

const counts = ({ flow, t }: Inputs): Counts => {
  if (flow === undefined) {
    const running = runningTodo(t);
    return {
      ...todoCounts(t),
      durations: finishedMs(t, "t:"),
      ...(running === undefined ? {} : { running }),
    };
  }
  if (flow.step === undefined) {
    return { done: STAGES.indexOf(flow.stage), total: STAGES.length, durations: [] };
  }
  const { cur } = stepOf(flow, t);
  return {
    done: cur - 1,
    total: STEPS.length,
    durations: finishedMs(t, "step:"),
    running: `step:${cur}`,
  };
};

/** Mean of the finished nodes times the nodes left, counting the running one by what it has left; none once it overruns. */
const etaOf = (c: Counts, t: Tracker, now: number | undefined): number | undefined => {
  const left = c.total - c.done;
  if (c.durations.length < 2 || left <= 0) {
    return undefined;
  }
  const mean = c.durations.reduce((a, b) => a + b, 0) / c.durations.length;
  const spent =
    c.running === undefined || now === undefined ? undefined : markMs(t, c.running, now);
  if (spent === undefined) {
    return mean * left;
  }
  return spent > mean ? undefined : mean * (left - 1) + (mean - spent);
};

/**
 * Percent done. Kit project: done of the 8 task-loop steps of the current task (before the loop:
 * done of the 6 stages). Plain session: done of the todo items; `approx` while the list grew this
 * turn. ETA: mean duration of finished nodes times nodes left, only from 2 finished nodes on.
 */
export const progressOf = (inp: Inputs, now?: number): Progress => {
  const c = counts(inp);
  const { done, total } = c;
  return {
    done,
    total,
    pct: total === 0 ? 0 : Math.round((done / total) * 100),
    etaMs: etaOf(c, inp.t, now),
    approx: inp.flow === undefined && inp.t.todoGrew,
  };
};
