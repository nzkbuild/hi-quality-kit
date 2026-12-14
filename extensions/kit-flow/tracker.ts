/**
 * Session tracker as a pure reducer: `track(state, event)` returns the next state. No clock, no I/O:
 * every event carries its time, so tests feed events and read states.
 */
import type { TodoPhase } from "@oh-my-pi/pi-coding-agent/tools/details/todo";
import { KIND_OF_AGENT } from "../../templates/.omp/scripts/gates";
import { onBash } from "./bash";
import { STEP } from "./model";

export type Mark = { start: number; end?: number };
export type Pr = {
  n?: number | undefined;
  url?: string | undefined;
  state: "open" | "merged";
  ci?: "pass" | "fail" | "pending" | undefined;
  /** When the CI state was read. */
  ciAt?: number | undefined;
};
/** `expected`: a red the method asks for (the failing test of test-first), shown without alarm. */
export type Tone = "ok" | "fail" | "expected";
export type Last = { tone: Tone; label: string; text: string; at: number };

export type Tracker = {
  running: boolean;
  startedAt: number | undefined;
  prove: { attempts: number; status: "none" | "pass" | "fail"; at: number; detail: string };
  fixing: boolean;
  /** Blocked review verdicts on this branch for the busiest reviewer kind (the D102 hook's own count). */
  rounds: number;
  roundsHandled: number;
  pr: Pr | undefined;
  ask: { since: number; text: string } | undefined;
  blocks: Map<string, number>;
  activeBlock: string | undefined;
  last: Last | undefined;
  /** Start and end of loop steps (`step:4`). */
  marks: Map<string, Mark>;
  /** Latest node completion: its mark key and time, for the fade and the edge pulse. */
  lastDone: { key: string; at: number } | undefined;
  /** When the agent last went idle; the title's clock stops there once everything is done. */
  stoppedAt: number | undefined;
  /** The IPD task the task-scoped fields (pr, prove, fixing, rounds, step marks) belong to. */
  taskKey: string | undefined;
  /** Loop step the repo's git state suggests (a `flow` event); the tracker corrects it into `curStep`. */
  gitStep: number | undefined;
  /** The task branch has commits ahead of base; prove and fix corrections apply only then. */
  ahead: boolean;
  /** Effective loop step, with start and end times in `marks`; every view reads it from here. */
  curStep: number | undefined;
  /** What is red at `curStep`: the local check, or CI at the PR step. */
  red: Red | undefined;
  todos: TodoPhase[];
};

export const newTracker = (): Tracker => ({
  running: false,
  startedAt: undefined,
  prove: { attempts: 0, status: "none", at: 0, detail: "" },
  fixing: false,
  rounds: 0,
  roundsHandled: 0,
  pr: undefined,
  ask: undefined,
  blocks: new Map(),
  activeBlock: undefined,
  last: undefined,
  marks: new Map(),
  lastDone: undefined,
  stoppedAt: undefined,
  taskKey: undefined,
  gitStep: undefined,
  ahead: false,
  curStep: undefined,
  red: undefined,
  todos: [],
});

export type ResultEv = {
  t: "result";
  at: number;
  name: string;
  input: Record<string, unknown>;
  isError: boolean;
  text: string;
  phases?: TodoPhase[] | undefined;
};
type CallEv = {
  t: "call";
  at: number;
  name: string;
  input: Record<string, unknown>;
};
export type Ev =
  | { t: "agent_start" | "agent_end"; at: number }
  | CallEv
  | ResultEv
  | { t: "reviews"; at: number; blocked: Array<{ agent: string; reviewed: string }> }
  | {
      t: "flow";
      at: number;
      step: number | undefined;
      task: string | undefined;
      ahead: boolean;
    };

/** A spawn that only reads or reviews (the kit's reviewers, `reviewer`, scouts, explorers, memory) is no fix. */
const READ_ONLY = /^(reviewer|scout|explore|codebase-memory.*)$/u;
const readsOnly = (agent: string): boolean => KIND_OF_AGENT.has(agent) || READ_ONLY.test(agent);

const withEntry = <V>(map: Map<string, V>, key: string, value: V): Map<string, V> =>
  new Map(map).set(key, value);

/** Names of the agents a `task` call spawns: top-level `agent` or `tasks[].agent`; a spawn without one is `task`. */
const spawns = (input: Record<string, unknown>): string[] => {
  const items: unknown[] = Array.isArray(input["tasks"]) ? input["tasks"] : [input];
  return items.flatMap((item) => {
    if (typeof item !== "object" || item === null) {
      return [];
    }
    const agent: unknown = new Map(Object.entries(item)).get("agent");
    return [typeof agent === "string" ? agent : "task"];
  });
};

const finish = (t: Tracker, key: string, at: number): Tracker => {
  const m = t.marks.get(key);
  // `onStep` only finishes a step it entered, so the mark exists.
  if (m === undefined || m.end !== undefined) {
    return t;
  }
  return { ...t, marks: withEntry(t.marks, key, { ...m, end: at }), lastDone: { key, at } };
};

const askText = (input: Record<string, unknown>): string => {
  const first: unknown = Array.isArray(input["questions"]) ? input["questions"][0] : input;
  const rec = new Map(typeof first === "object" && first !== null ? Object.entries(first) : []);
  const q: unknown = rec.get("question") ?? rec.get("text");
  return typeof q === "string" ? (q.split("\n")[0] ?? "") : "question";
};

/** Reason head of a guard block: the text after `hi-quality-kit: ` up to the first sentence end. */
export const blockHead = (text: string): string =>
  (
    text
      .slice("hi-quality-kit:".length)
      .trim()
      .split(/[.:;]\s/u)[0] ?? ""
  ).slice(0, 80);

const onGuard = (t: Tracker, ev: ResultEv): Tracker => {
  if (ev.isError && ev.text.startsWith("hi-quality-kit:")) {
    const head = blockHead(ev.text);
    return {
      ...t,
      blocks: withEntry(t.blocks, head, (t.blocks.get(head) ?? 0) + 1),
      activeBlock: head,
    };
  }
  return ev.isError ? t : { ...t, activeBlock: undefined };
};

const onResult = (before: Tracker, ev: ResultEv): Tracker => {
  const t = onGuard(before, ev);
  if (ev.name === "bash") {
    return onBash(t, ev);
  }
  if (ev.name === "ask") {
    return { ...t, ask: undefined };
  }
  return ev.name === "todo" && ev.phases !== undefined ? { ...t, todos: ev.phases } : t;
};

const onCall = (t: Tracker, ev: CallEv): Tracker => {
  const agents = ev.name === "task" ? spawns(ev.input) : [];
  const next: Tracker =
    ev.name === "ask" ? { ...t, ask: { since: ev.at, text: askText(ev.input) } } : t;
  const reading = agents.length > 0 && agents.every((s) => readsOnly(s));
  const writes = ev.name === "edit" || ev.name === "write" || (ev.name === "task" && !reading);
  if (t.ahead && writes && (t.prove.status === "fail" || t.rounds > t.roundsHandled)) {
    return { ...next, fixing: true, roundsHandled: t.rounds };
  }
  return next;
};

/**
 * Effective METHOD §2 step: the repo's git guess, corrected by what the tracker saw run. `red`: the
 * local check is red (no fix started yet), or CI failed at the PR step.
 */
export type Red = "check" | "ci";
type Stepped = { cur: number; red: Red | undefined };

/** The step the local check and fix imply. A red check before the first commit is METHOD §2's failing test. */
const fromCheck = (git: number, t: Tracker): Stepped => {
  if (!t.ahead) {
    return { cur: git, red: undefined };
  }
  if (t.fixing) {
    return { cur: STEP.fix, red: undefined };
  }
  if (t.prove.status === "fail") {
    return { cur: STEP.prove, red: "check" };
  }
  return {
    cur: t.prove.status === "pass" && git < STEP.review ? STEP.review : git,
    red: undefined,
  };
};

export const effectiveStep = (git: number, t: Tracker): Stepped => {
  let { cur, red } = fromCheck(git, t);
  if (t.pr !== undefined && cur < STEP.pr) {
    cur = STEP.pr;
  }
  if (t.pr?.state === "merged") {
    cur = STEP.tell;
  }
  if (red === undefined && cur === STEP.pr && t.pr?.ci === "fail") {
    red = "ci";
  }
  return { cur, red };
};

const onStep = (t: Tracker, at: number): Tracker => {
  const eff = t.gitStep === undefined ? undefined : effectiveStep(t.gitStep, t);
  const step = eff?.cur;
  const red = eff?.red;
  if (step === t.curStep) {
    return red === t.red ? t : { ...t, red };
  }
  let next = t;
  if (t.curStep !== undefined) {
    next = finish(next, `step:${t.curStep}`, at);
  }
  // A step entered for the first time, or again (review after a fix), starts its clock.
  const entered = step === undefined ? undefined : next.marks.get(`step:${step}`);
  if (step !== undefined && (entered === undefined || entered.end !== undefined)) {
    next = { ...next, marks: withEntry(next.marks, `step:${step}`, { start: at }) };
  }
  return { ...next, curStep: step, red };
};

/** `blocked` is already limited to this branch's commits (`blockedOnBranch`); rounds = the busiest reviewer. */
const onReviews = (t: Tracker, ev: Extract<Ev, { t: "reviews" }>): Tracker => {
  const counts = new Map<string, number>();
  for (const { agent } of ev.blocked) {
    counts.set(agent, (counts.get(agent) ?? 0) + 1);
  }
  return { ...t, rounds: Math.max(0, ...counts.values()) };
};

/** A new task or branch starts clean: its PR, check, fix, review rounds and step times are its own. */
const onFlow = (t: Tracker, ev: Extract<Ev, { t: "flow" }>): Tracker => {
  const changed = t.taskKey !== ev.task;
  const base: Tracker = changed
    ? {
        ...t,
        pr: undefined,
        prove: newTracker().prove,
        fixing: false,
        rounds: 0,
        roundsHandled: 0,
        curStep: undefined,
        marks: new Map([...t.marks].filter(([key]) => !key.startsWith("step:"))),
      }
    : t;
  return { ...base, taskKey: ev.task, gitStep: ev.step, ahead: ev.ahead };
};

const reduce = (t: Tracker, ev: Ev): Tracker => {
  switch (ev.t) {
    case "agent_start": {
      return { ...t, running: true, startedAt: t.startedAt ?? ev.at, stoppedAt: undefined };
    }
    case "agent_end": {
      return { ...t, running: false, stoppedAt: ev.at };
    }
    case "call": {
      return onCall(t, ev);
    }
    case "result": {
      return onResult(t, ev);
    }
    case "reviews": {
      return onReviews(t, ev);
    }
    case "flow": {
      return onFlow(t, ev);
    }
    default: {
      return ev satisfies never;
    }
  }
};

/** Next state. After every event the effective loop step is re-derived, so step marks follow what ran. */
export const track = (t: Tracker, ev: Ev): Tracker => onStep(reduce(t, ev), ev.at);
