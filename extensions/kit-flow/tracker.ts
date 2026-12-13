/**
 * Session tracker as a pure reducer: `track(state, event)` returns the next state. No clock, no I/O:
 * every event carries its time, so tests feed events and read states.
 */
import type { TodoPhase, TodoStatus } from "@oh-my-pi/pi-coding-agent/tools/details/todo";

export type Mark = { start: number; end?: number };
export type Pr = {
  n?: number | undefined;
  url?: string | undefined;
  state: "open" | "merged";
  ci?: "pass" | "fail" | "pending" | undefined;
};
export type Last = { ok: boolean; label: string; text: string; at: number };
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
  /** Loop step the repo's git state suggests (a `flow` event); the tracker corrects it into `curStep`. */
  gitStep: number | undefined;
  /** Effective loop step, with start and end times in `marks`. */
  curStep: number | undefined;
  /** The agent ran a successful `git push` this session. */
  pushedHere: boolean;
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
  gitStep: undefined,
  curStep: undefined,
  pushedHere: false,
  todos: [],
  todoGrew: false,
  todoTotalAtTurn: 0,
});

type ResultEv = {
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
  | { t: "reviews"; blocked: Array<{ agent: string; reviewed: string }>; shas: string[] }
  | { t: "flow"; at: number; step: number | undefined };

export const REVIEWERS = [
  "thermo-nuclear-code-quality-review",
  "reviewer",
  "interface-reviewer",
  "security-auditor",
];
const PROVE = /\bbun (?:run check|test)\b/u;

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
    return {
      ...t,
      marks: withEntry(t.marks, key, { start: m?.start ?? at, end: at }),
      lastDone: { key, at },
    };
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

const CI_FAIL = /^(?:fail|failure|failed|error|cancel|cancelled|timed_out)/iu;
const CI_PENDING = /^(?:pending|in_progress|queued|waiting|requested)/iu;
const CI_PASS = /^(?:pass|passed|success|skipping|skipped|neutral)/iu;

const verdict = (statuses: string[]): Pr["ci"] => {
  if (statuses.some((s) => CI_FAIL.test(s))) {
    return "fail";
  }
  if (statuses.some((s) => CI_PENDING.test(s))) {
    return "pending";
  }
  return statuses.some((s) => CI_PASS.test(s)) ? "pass" : undefined;
};

/** Tab-separated rows of `gh` output; lines without a tab (such as `[exit code 8]`) are not rows. */
const rowsOf = (text: string): string[][] =>
  text
    .split("\n")
    .map((line) => line.split("\t"))
    .filter((cells) => cells.length >= 2);

/**
 * CI state from `gh pr checks` (the status column of every check) or `gh run list` (the newest run
 * only: its status, then its conclusion). `gh run watch` and `view` print a single run: whole text.
 */
const ciOf = (text: string, cmd: string): Pr["ci"] => {
  const rows = rowsOf(text);
  if (/\bgh pr checks\b/u.test(cmd)) {
    return verdict(rows.map((cells) => cells[1] ?? ""));
  }
  if (/\bgh run list\b/u.test(cmd)) {
    const [status = "", conclusion = ""] = rows[0] ?? [];
    return verdict(/^completed$/iu.test(status) ? [conclusion] : [status]);
  }
  return verdict(text.split(/\s+/u));
};

const counted = (text: string, word: "pass" | "fail"): string => {
  const hit = new RegExp(String.raw`(\d+) ${word}\b`, "u").exec(text);
  return hit === null ? "" : ` · ${hit[1]} ${word === "pass" ? "tests" : "failing"}`;
};

const onProve = (t: Tracker, ev: ResultEv, cmd: string, failed: boolean): Tracker => {
  const label = /bun run check/u.test(cmd) ? "bun run check" : "bun test";
  const detail = failed
    ? `${label} red${counted(ev.text, "fail")}`
    : `${label} green${counted(ev.text, "pass")}`;
  return {
    ...t,
    prove: {
      attempts: t.prove.attempts + 1,
      status: failed ? "fail" : "pass",
      at: ev.at,
      detail,
    },
    fixing: false,
    last: { ok: !failed, label: "prove", text: detail, at: ev.at },
  };
};

/** PR state from the agent's own `gh pr create` and `gh pr merge`; the panel makes no network call. */
const onGh = (t: Tracker, ev: ResultEv, cmd: string): Tracker => {
  if (/\bgh pr create\b/u.test(cmd)) {
    const hit = /(https:\/\/\S+\/pull\/(\d+))/u.exec(ev.text);
    const text = hit === null ? "PR opened" : `PR #${hit[2]} opened`;
    return {
      ...t,
      pr: { n: hit === null ? undefined : Number(hit[2]), url: hit?.[1], state: "open" },
      last: { ok: true, label: "PR", text, at: ev.at },
    };
  }
  if (/\bgh pr merge\b/u.test(cmd)) {
    const n = /gh pr merge\s+(\d+)/u.exec(cmd)?.[1];
    const pr: Pr = { ...t.pr, n: n === undefined ? t.pr?.n : Number(n), state: "merged" };
    return { ...t, pr, last: { ok: true, label: "PR", text: "PR merged", at: ev.at } };
  }
  return t;
};

/** CI state from `gh pr checks` and `gh run`: read whatever the exit code, since `gh` exits 1 on a failed check and 8 on a pending one. */
const onCi = (t: Tracker, ev: ResultEv, cmd: string): Tracker => {
  const ci = ciOf(ev.text, cmd);
  if (ci === undefined) {
    return t;
  }
  return {
    ...t,
    pr: { ...t.pr, state: t.pr?.state ?? "open", ci },
    last: { ok: ci !== "fail", label: "CI", text: `ci ${ci}`, at: ev.at },
  };
};

const onBash = (t: Tracker, ev: ResultEv): Tracker => {
  const cmd = typeof ev.input["command"] === "string" ? ev.input["command"] : "";
  const failed = ev.isError || /\[exit code [1-9]/u.test(ev.text);
  if (PROVE.test(cmd)) {
    return onProve(t, ev, cmd, failed);
  }
  if (/\bgh (?:pr checks|run (?:list|watch|view))\b/u.test(cmd)) {
    return onCi(t, ev, cmd);
  }
  if (failed) {
    return t;
  }
  return /\bgit push\b/u.test(cmd) ? { ...t, pushedHere: true } : onGh(t, ev, cmd);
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
  const reviewing = agents.some((s) => REVIEWERS.includes(s.agent));
  const writes = ev.name === "edit" || ev.name === "write" || (ev.name === "task" && !reviewing);
  if (writes && (t.prove.status === "fail" || t.rounds > t.roundsHandled)) {
    return { ...next, fixing: true, roundsHandled: t.rounds };
  }
  return next;
};

/** Effective METHOD §2 step: the repo's git guess, corrected by what the tracker saw run. */
export const effectiveStep = (git: number, t: Tracker): { cur: number; problem: boolean } => {
  let cur = git;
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

const onReviews = (t: Tracker, ev: Extract<Ev, { t: "reviews" }>): Tracker => {
  const counts = new Map<string, number>();
  for (const { agent, reviewed } of ev.blocked) {
    if (ev.shas.length === 0 || ev.shas.some((sha) => sha.startsWith(reviewed))) {
      counts.set(agent, (counts.get(agent) ?? 0) + 1);
    }
  }
  return { ...t, rounds: Math.max(0, ...counts.values()) };
};

/** Session lifecycle events: agent and turn boundaries and the running tool. */
const onLifecycle = (t: Tracker, ev: Ev): Tracker | undefined => {
  if (ev.t === "agent_start") {
    return { ...t, running: true, startedAt: t.startedAt ?? ev.at };
  }
  if (ev.t === "agent_end") {
    return { ...t, running: false, tools: new Map() };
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
  return ev.t === "flow" ? { ...t, gitStep: ev.step } : t;
};

/** Next state. After every event the effective loop step is re-derived, so step marks follow what ran. */
export const track = (t: Tracker, ev: Ev): Tracker => {
  const next = reduce(t, ev);
  return ev.t === "reviews" ? next : onStep(next, ev.at);
};
