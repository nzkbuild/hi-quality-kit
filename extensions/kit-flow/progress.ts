import { STAGES, STEP, STEPS, nodeOf } from "./model";
import type { FlowState } from "./model";
import { effectiveStep, isDone, todoTotal } from "./tracker";
import type { Red, Tracker } from "./tracker";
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

const counts = ({ flow, t }: Inputs): { done: number; total: number; durations: number[] } => {
  if (flow === undefined) {
    return { ...todoCounts(t), durations: finishedMs(t, "t:") };
  }
  if (flow.step === undefined) {
    return { done: STAGES.indexOf(flow.stage), total: STAGES.length, durations: [] };
  }
  return {
    done: stepOf(flow, t).cur - 1,
    total: STEPS.length,
    durations: finishedMs(t, "step:"),
  };
};

/**
 * Percent done. Kit project: done of the 8 task-loop steps of the current task (before the loop:
 * done of the 6 stages). Plain session: done of the todo items; `approx` while the list grew this
 * turn. ETA: mean duration of finished nodes times nodes left, only from 2 finished nodes on.
 */
export const progressOf = (inp: Inputs): Progress => {
  const { done, total, durations } = counts(inp);
  const mean = durations.reduce((a, b) => a + b, 0) / Math.max(1, durations.length);
  return {
    done,
    total,
    pct: total === 0 ? 0 : Math.round((done / total) * 100),
    etaMs: durations.length >= 2 && total > done ? mean * (total - done) : undefined,
    approx: inp.flow === undefined && inp.t.todoGrew,
  };
};
