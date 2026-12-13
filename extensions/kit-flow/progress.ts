import { STAGES, STEPS } from "./model";
import type { FlowState } from "./model";
import { isDone, todoTotal } from "./tracker";
import type { Tracker } from "./tracker";
import type { Inputs } from "./draw";

/** Loop steps drawn as a chain; `fix` (6) hangs under review as a back-edge. */
export const CHAIN = [1, 2, 3, 4, 5, 7, 8];

export type Progress = {
  done: number;
  total: number;
  pct: number;
  etaMs: number | undefined;
  approx: boolean;
};

/** Effective METHOD §2 step: the repo's git guess, corrected by what the tracker saw run. */
export const stepOf = (flow: FlowState, t: Tracker): { cur: number; problem: boolean } => {
  let cur = flow.step ?? 1;
  let problem = false;
  if (t.fixing) {
    cur = 6;
  } else if (t.prove.status === "fail") {
    cur = 4;
    problem = true;
  } else if (t.prove.status === "pass" && cur < 5) {
    cur = 5;
  }
  if (t.pr !== undefined && cur < 7) {
    cur = 7;
  }
  return { cur: t.pr?.state === "merged" ? 8 : cur, problem };
};

/** The chain step that follows `cur`; after a fix the review runs again. */
export const stepAfter = (cur: number): number =>
  cur === 6 ? 5 : (CHAIN[CHAIN.indexOf(cur) + 1] ?? 0);

const finishedMs = (t: Tracker, prefix: string): number[] =>
  [...t.marks]
    .filter(([key, m]) => key.startsWith(prefix) && m.end !== undefined)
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
export const progressOf = (inp: Inputs, _now: number): Progress => {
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
