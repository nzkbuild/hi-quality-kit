/**
 * Session tracker as a pure reducer: `track(state, event)` returns the next state. No clock, no I/O:
 * every event carries its time, so tests feed events and read states.
 */
import type { TodoPhase, TodoStatus } from "@oh-my-pi/pi-coding-agent/tools/details/todo";
import { KIND_OF_AGENT } from "../../templates/.omp/scripts/gates";
import { onBash } from "./bash";
import { STEP, committed } from "./model";

/** `unseen`: finished the first time the tracker looked, so its duration is unknown. */
export type Mark = { start: number; end?: number; unseen?: boolean };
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
export type Sub = { name: string; agent: string; model: string | undefined; since: number };

export type Tracker = {
  running: boolean;
  startedAt: number | undefined;
  cost: number;
  model: string | undefined;
  tokPerSec: number | undefined;
  turnStartedAt: number | undefined;
  /** Tools executing now, by call id (omp runs several at once). */
  tools: Map<string, { name: string; since: number }>;
  /** Subagents by the `task` call that spawned them. */
  subs: Map<string, Sub[]>;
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
  /** Start and end of loop steps (`step:4`), todo phases (`p:Name`) and todo tasks (`t:Name/task`). */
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
  ahead: boolean | undefined;
  /** Effective loop step, with start and end times in `marks`. */
  curStep: number | undefined;
  /** This session saw the branch go from unpushed to pushed: no PR can exist for it yet. */
  pushedHere: boolean;
  /** The last pushed state the repo reported. */
  pushedSeen: boolean | undefined;
  todos: TodoPhase[];
  todoGrew: boolean;
  todoTotalAtTurn: number;
};

export const newTracker = (): Tracker => ({
  running: false,
  startedAt: undefined,
  cost: 0,
  model: undefined,
  tokPerSec: undefined,
  turnStartedAt: undefined,
  tools: new Map(),
  subs: new Map(),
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
  ahead: undefined,
  curStep: undefined,
  pushedHere: false,
  pushedSeen: undefined,
  todos: [],
  todoGrew: false,
  todoTotalAtTurn: 0,
});

export type ResultEv = {
  t: "result";
  at: number;
  id: string;
  name: string;
  input: Record<string, unknown>;
  isError: boolean;
  text: string;
  phases?: TodoPhase[] | undefined;
};
type CallEv = {
  t: "call";
  at: number;
  id: string;
  name: string;
  input: Record<string, unknown>;
};
export type Ev =
  | { t: "agent_start" | "agent_end" | "turn_start" | "turn_end"; at: number }
  | { t: "tool_start"; at: number; id: string; name: string }
  | { t: "tool_end"; at: number; id: string }
  | CallEv
  | ResultEv
  | { t: "message"; at: number; model: string; output: number; cost: number }
  | { t: "reviews"; blocked: Array<{ agent: string; reviewed: string }> }
  | {
      t: "flow";
      at: number;
      step: number | undefined;
      task?: string | undefined;
      ahead?: boolean | undefined;
      pushed?: boolean | undefined;
    };

/** A spawn of a review agent (the kit's reviewers, or the plain `reviewer`) reviews, it does not write. */
const reviews = (agent: string): boolean => KIND_OF_AGENT.has(agent) || agent === "reviewer";

export const todoTotal = (phases: TodoPhase[]): number =>
  phases.reduce((sum, phase) => sum + phase.tasks.length, 0);
export const isDone = (status: TodoStatus): boolean =>
  status === "completed" || status === "abandoned";

/** Index of the first todo phase with an unfinished item; -1 when every phase is done. */
export const openPhaseIndex = (phases: TodoPhase[]): number =>
  phases.findIndex((p) => !p.tasks.every((k) => isDone(k.status)));

const withEntry = <V>(map: Map<string, V>, key: string, value: V): Map<string, V> =>
  new Map(map).set(key, value);

/** Agents a `task` call spawns: top-level `agent` or `tasks[].agent`, each with its name and optional model. */
const spawns = (
  input: Record<string, unknown>,
): Array<{ name: string; agent: string; model: string | undefined }> => {
  const items: unknown[] = Array.isArray(input["tasks"]) ? input["tasks"] : [input];
  return items.flatMap((item) => {
    if (typeof item !== "object" || item === null) {
      return [];
    }
    const rec = new Map(Object.entries(item));
    const str = (key: string): string | undefined => {
      const value: unknown = rec.get(key);
      return typeof value === "string" ? value : undefined;
    };
    const agent = str("agent") ?? "task";
    return [{ name: str("name") ?? agent, agent, model: str("model") }];
  });
};

type MarkFlags = { running: boolean; finished: boolean };

const mark = (t: Tracker, key: string, flags: MarkFlags, at: number): Tracker => {
  const m = t.marks.get(key);
  if (flags.finished && m?.end === undefined) {
    const seen: Mark = m === undefined ? { start: at, end: at, unseen: true } : { ...m, end: at };
    return { ...t, marks: withEntry(t.marks, key, seen), lastDone: { key, at } };
  }
  if (flags.running && m === undefined) {
    return { ...t, marks: withEntry(t.marks, key, { start: at }) };
  }
  return t;
};

const syncTodos = (t: Tracker, phases: TodoPhase[], at: number): Tracker => {
  const grew = todoTotal(t.todos) > 0 && todoTotal(phases) > todoTotal(t.todos);
  let next: Tracker = { ...t, todos: phases, todoGrew: t.todoGrew || grew };
  for (const phase of phases) {
    const started = phase.tasks.some((task) => task.status !== "pending");
    const finished = phase.tasks.length > 0 && phase.tasks.every((task) => isDone(task.status));
    next = mark(next, `p:${phase.name}`, { running: started, finished }, at);
    for (const task of phase.tasks) {
      const flags = { running: task.status === "in_progress", finished: isDone(task.status) };
      next = mark(next, `t:${phase.name}/${task.content}`, flags, at);
    }
  }
  return next;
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
  if (ev.name === "task") {
    const subs = new Map(t.subs);
    subs.delete(ev.id);
    return { ...t, subs };
  }
  return ev.name === "todo" && ev.phases !== undefined ? syncTodos(t, ev.phases, ev.at) : t;
};

const onCall = (t: Tracker, ev: CallEv): Tracker => {
  const agents = ev.name === "task" ? spawns(ev.input) : [];
  let next = t;
  if (ev.name === "ask") {
    next = { ...t, ask: { since: ev.at, text: askText(ev.input) } };
  } else if (ev.name === "task") {
    next = {
      ...t,
      subs: withEntry(
        t.subs,
        ev.id,
        agents.map((s) => ({ ...s, since: ev.at })),
      ),
    };
  }
  const reviewing = agents.some((s) => reviews(s.agent));
  const writes = ev.name === "edit" || ev.name === "write" || (ev.name === "task" && !reviewing);
  if (committed(t.ahead) && writes && (t.prove.status === "fail" || t.rounds > t.roundsHandled)) {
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
  if (!committed(t.ahead)) {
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
  const step = t.gitStep === undefined ? undefined : effectiveStep(t.gitStep, t).cur;
  if (step === t.curStep) {
    return t;
  }
  let next = t;
  if (t.curStep !== undefined) {
    next = mark(next, `step:${t.curStep}`, { running: false, finished: true }, at);
  }
  if (step !== undefined && !next.marks.has(`step:${step}`)) {
    next = { ...next, marks: withEntry(next.marks, `step:${step}`, { start: at }) };
  }
  return { ...next, curStep: step };
};

const onMessage = (t: Tracker, ev: Extract<Ev, { t: "message" }>): Tracker => {
  const start = t.turnStartedAt;
  const rate =
    start !== undefined && ev.at > start && ev.output > 0
      ? ev.output / ((ev.at - start) / 1000)
      : t.tokPerSec;
  return { ...t, cost: t.cost + ev.cost, model: ev.model, tokPerSec: rate };
};

/** `blocked` is already limited to this branch's commits (`blockedOnBranch`); rounds = the busiest reviewer. */
const onReviews = (t: Tracker, ev: Extract<Ev, { t: "reviews" }>): Tracker => {
  const counts = new Map<string, number>();
  for (const { agent } of ev.blocked) {
    counts.set(agent, (counts.get(agent) ?? 0) + 1);
  }
  return { ...t, rounds: Math.max(0, ...counts.values()) };
};

/** A new task or branch starts clean: its PR, check, fix, review rounds, push and step times are its own. */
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
        pushedHere: false,
        pushedSeen: undefined,
        curStep: undefined,
        marks: new Map([...t.marks].filter(([key]) => !key.startsWith("step:"))),
      }
    : t;
  const pushedHere = base.pushedHere || (base.pushedSeen === false && ev.pushed === true);
  return {
    ...base,
    taskKey: ev.task,
    gitStep: ev.step,
    ahead: ev.ahead,
    pushedHere,
    pushedSeen: ev.pushed,
  };
};

/** Session lifecycle events: agent and turn boundaries and the running tool. */
const onLifecycle = (t: Tracker, ev: Ev): Tracker | undefined => {
  if (ev.t === "agent_start") {
    return { ...t, running: true, startedAt: t.startedAt ?? ev.at, stoppedAt: undefined };
  }
  if (ev.t === "agent_end") {
    return { ...t, running: false, stoppedAt: ev.at, tools: new Map() };
  }
  if (ev.t === "turn_start") {
    return { ...t, turnStartedAt: ev.at, todoTotalAtTurn: todoTotal(t.todos) };
  }
  if (ev.t === "turn_end") {
    return todoTotal(t.todos) === t.todoTotalAtTurn ? { ...t, todoGrew: false } : t;
  }
  if (ev.t === "tool_start") {
    return { ...t, tools: withEntry(t.tools, ev.id, { name: ev.name, since: ev.at }) };
  }
  if (ev.t === "tool_end") {
    const tools = new Map(t.tools);
    tools.delete(ev.id);
    return { ...t, tools };
  }
  return undefined;
};

/** The tool started last among those still running. */
export const currentTool = (t: Tracker): { name: string; since: number } | undefined =>
  [...t.tools.values()].at(-1);

const reduce = (t: Tracker, ev: Ev): Tracker => {
  const life = onLifecycle(t, ev);
  if (life !== undefined) {
    return life;
  }
  if (ev.t === "call") {
    return onCall(t, ev);
  }
  if (ev.t === "result") {
    return onResult(t, ev);
  }
  if (ev.t === "message") {
    return onMessage(t, ev);
  }
  if (ev.t === "reviews") {
    return onReviews(t, ev);
  }
  return ev.t === "flow" ? onFlow(t, ev) : t;
};

/** Next state. After every event the effective loop step is re-derived, so step marks follow what ran. */
export const track = (t: Tracker, ev: Ev): Tracker => {
  const next = reduce(t, ev);
  return ev.t === "reviews" ? next : onStep(next, ev.at);
};
