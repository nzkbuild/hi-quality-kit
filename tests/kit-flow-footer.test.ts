import { describe, expect, test } from "bun:test";
import type { TodoPhase, TodoStatus } from "@oh-my-pi/pi-coding-agent/tools/details/todo";
import { markMs } from "../extensions/kit-flow/draw";
import { panelLines } from "../extensions/kit-flow/render";
import type { Inputs, Opts } from "../extensions/kit-flow/draw";
import { footerLine } from "../extensions/kit-flow/footer";
import type { FlowState } from "../extensions/kit-flow/model";
import { progressOf } from "../extensions/kit-flow/progress";
import { newTracker, track } from "../extensions/kit-flow/tracker";
import type { Ev, Tracker } from "../extensions/kit-flow/tracker";

/**
 * The footer's promise, for every state the views can produce at every width from MIN_WIDTH up: it
 * fits, the percent and count are whole, the hint is there (`/flow` at the least) and a timer is
 * never cut. 30 columns is the smallest terminal the footer promises this for.
 */
const MIN_WIDTH = 30;
const MAX_WIDTH = 120;
const T0 = 1_000_000;
const AFTER = 3_725_000;
const GUARD = "hi-quality-kit: commit first. more";

const fold = (events: Ev[]): Tracker => {
  let t = newTracker();
  for (const ev of events) {
    t = track(t, ev);
  }
  return t;
};

const kit = (step: number | undefined, over: Partial<FlowState> = {}): FlowState => ({
  stage: "loop",
  phase: 1,
  task: { id: "1.3", title: "Sign-in form" },
  step,
  next: "",
  owner: [],
  stranded: undefined,
  base: undefined,
  branch: undefined,
  ahead: true,
  ...over,
});

const result = (at: number, name: string, text: string, extra: object = {}): Ev => ({
  t: "result",
  at,
  id: `${name}${at}`,
  name,
  input: {},
  isError: false,
  text,
  ...extra,
});
const bash = (at: number, command: string, text: string, isError = false): Ev =>
  result(at, "bash", text, { input: { command }, isError });
const loopAt = (step: number): Ev[] => [
  { t: "agent_start", at: T0 },
  { t: "flow", at: T0, step, task: "feat/a", ahead: true },
];
const todoList = (...status: TodoStatus[]): Ev => {
  const phases: TodoPhase[] = [
    { name: "Build", tasks: status.map((s, i) => ({ content: `Item ${i}`, status: s })) },
  ];
  return result(T0, "todo", "", { phases });
};

const manyItems = (n: number, done: number): TodoStatus[] =>
  Array.from({ length: n }, (_, i): TodoStatus => {
    if (i < done) {
      return "completed";
    }
    return i === done ? "in_progress" : "pending";
  });

type Case = { name: string; inp: Inputs; at: number; timer: string | undefined };

const stepCases = [1, 2, 3, 4, 5, 6, 7, 8].map((step): Case => ({
  name: `kit step ${step}`,
  inp: { flow: kit(step), t: fold(loopAt(step)) },
  at: T0 + AFTER,
  timer: "1:02:05",
}));
const owner = ["Add the STRIPE_SECRET_KEY repository secret in GitHub settings"];
const redAt = T0 + 4_367_000;
const CASES: Case[] = [
  ...stepCases,
  {
    name: "red check, attempt 2",
    inp: {
      flow: kit(5),
      t: fold([
        ...loopAt(5),
        bash(T0, "bun run check", "2 fail", true),
        bash(T0, "bun run check", "2 fail", true),
      ]),
    },
    at: redAt,
    timer: "1:12:47",
  },
  {
    name: "red CI",
    inp: {
      flow: kit(7),
      t: fold([
        ...loopAt(7),
        bash(T0, "gh pr create", "https://github.com/o/r/pull/12"),
        bash(T0, "gh pr checks 12", "build\tfail\t1m", true),
      ]),
    },
    at: redAt,
    timer: "1:12:47",
  },
  {
    name: "red check with an owner item",
    inp: {
      flow: kit(5, { owner }),
      t: fold([...loopAt(5), bash(T0, "bun run check", "2 fail", true)]),
    },
    at: redAt,
    timer: "1:12:47",
  },
  {
    name: "open ask",
    inp: {
      flow: kit(5),
      t: fold([
        ...loopAt(5),
        { t: "call", at: T0, id: "a", name: "ask", input: { question: "Which sign-in provider?" } },
      ]),
    },
    at: redAt,
    timer: "1:12:47",
  },
  {
    name: "guard block",
    inp: {
      flow: kit(5),
      t: fold([
        ...loopAt(5),
        ...[1, 2, 3].map((n) => result(T0 + n, "task", GUARD, { isError: true })),
      ]),
    },
    at: T0 + AFTER,
    timer: undefined,
  },
  {
    name: "owner now",
    inp: { flow: kit(5, { owner }), t: fold(loopAt(5)) },
    at: T0 + AFTER,
    timer: "1:02:05",
  },
  {
    name: "design stage",
    inp: {
      flow: kit(undefined, {
        stage: "design",
        phase: undefined,
        task: undefined,
        next: "design in Doop, pass the design gate and set the frames ready for dev",
        owner: ["sign in to Doop and Mobbin"],
        ahead: false,
      }),
      t: newTracker(),
    },
    at: T0,
    timer: undefined,
  },
  {
    name: "todo running",
    inp: {
      t: fold([{ t: "agent_start", at: T0 }, todoList("in_progress", "pending", "pending")]),
    },
    at: T0 + AFTER,
    timer: "1:02:05",
  },
  {
    name: "todo done",
    inp: {
      t: fold([
        { t: "agent_start", at: T0 },
        todoList("in_progress", "pending"),
        { ...todoList("completed", "completed"), at: T0 + 60_000 },
        { t: "agent_end", at: T0 + 61_000 },
      ]),
    },
    at: T0 + AFTER,
    timer: undefined,
  },
  {
    name: "15-item todo, grown this turn, running 1:02:04",
    inp: {
      t: fold([
        { t: "agent_start", at: T0 },
        { t: "turn_start", at: T0 },
        todoList("completed", "completed", "in_progress"),
        { ...todoList(...manyItems(10, 9)), at: T0 + 1 },
        { ...todoList(...manyItems(15, 10)), at: T0 + 2 },
      ]),
    },
    at: T0 + AFTER,
    timer: "1:02:04",
  },
  {
    name: "15-item todo with an open ask",
    inp: {
      t: fold([
        { t: "agent_start", at: T0 },
        todoList(...manyItems(15, 10)),
        { t: "call", at: T0, id: "a", name: "ask", input: { question: "Which database?" } },
      ]),
    },
    at: T0 + AFTER,
    timer: "1:02:05",
  },
  {
    name: "15 of 15 done, idle",
    inp: {
      t: fold([
        { t: "agent_start", at: T0 },
        todoList(...manyItems(15, 14)),
        { ...todoList(...manyItems(15, 15)), at: T0 + 60_000 },
        { t: "agent_end", at: T0 + 61_000 },
      ]),
    },
    at: T0 + AFTER,
    timer: undefined,
  },
  {
    name: "plain session",
    inp: {
      t: fold([
        { t: "agent_start", at: T0 },
        { t: "message", at: T0, model: "opus-5.5", output: 0, cost: 12.34 },
      ]),
      model: "opus-5.5",
      ctxPct: 38,
    },
    at: T0 + AFTER,
    timer: undefined,
  },
];

const opts = (width: number, now: number): Opts => ({
  width,
  now,
  animate: false,
  plain: true,
  paint: (_c, text) => text,
});

const THERMO = "thermo-nuclear-code-quality-review";
const twoRounds: Ev = {
  t: "reviews",
  at: T0 + 1,
  blocked: [
    { agent: THERMO, reviewed: "aaaaaaa" },
    { agent: THERMO, reviewed: "bbbbbbb" },
  ],
};
const edit = (at: number): Ev => ({ t: "call", at, id: `e${at}`, name: "edit", input: {} });

describe("what the tracker and views count", () => {
  test("a read-only spawn after a red check is not a fix, an edit is", () => {
    const red = fold([...loopAt(5), bash(T0, "bun run check", "1 fail", true)]);
    for (const agent of ["scout", "explore", "codebase-memory-search"]) {
      const spawn: Ev = {
        t: "call",
        at: T0 + 1,
        id: agent,
        name: "task",
        input: { agent, name: "A" },
      };
      expect(track(red, spawn).fixing).toBe(false);
    }
    expect(track(red, edit(T0 + 2)).fixing).toBe(true);
  });

  test("the done count reaches 8 of 8 once the PR is merged", () => {
    const t = fold([
      ...loopAt(7),
      bash(T0, "gh pr create", "https://github.com/o/r/pull/5"),
      bash(T0 + 1, "gh pr merge 5", "merged"),
    ]);
    expect(progressOf({ flow: kit(7), t }, T0 + 2)).toMatchObject({ done: 8, total: 8, pct: 100 });
  });

  test("an idle agent stops the step clock", () => {
    const t = fold([...loopAt(5), { t: "agent_end", at: T0 + 10_000 }]);
    expect(markMs(t, "step:5", T0 + 1_000_000)).toBe(10_000);
  });

  test("the first hint names the real base branch", () => {
    const flow = kit(1, { base: "main" });
    const text = panelLines({ flow, t: fold(loopAt(1)) }, opts(120, T0)).join("\n");
    expect(text).toContain("from main");
    expect(text).not.toContain("staging");
  });

  test("a review node over its limit keeps the warning colour while it is next", () => {
    const t = fold([...loopAt(5), twoRounds, edit(T0 + 2)]);
    const seen: string[] = [];
    const paint: Opts["paint"] = (c, text) => {
      if (text.includes("◆ review")) {
        seen.push(c);
      }
      return text;
    };
    panelLines({ flow: kit(5), t }, { ...opts(120, T0 + 3), paint });
    expect(seen).toEqual(["warning"]);
  });

  test("an idle plain session still leads with a glyph", () => {
    const plain = footerLine({ t: newTracker() }, { ...opts(60, T0), panel: false });
    expect(plain).toMatch(/^\S \S/u);
    expect(plain).toContain("no todo");
  });
});

describe("plain session bits", () => {
  test("go one by one, the last first, and all before the cost", () => {
    const plain = CASES.find((c) => c.name === "plain session");
    expect(plain).toBeDefined();
    for (let width = MIN_WIDTH; width <= MAX_WIDTH; width += 1) {
      const line = footerLine(plain?.inp ?? { t: newTracker() }, {
        ...opts(width, T0 + AFTER),
        panel: false,
      });
      const bits = ["opus-5.5", "ctx 38%"].filter((b) => line.includes(b));
      if (!line.includes("$12.34")) {
        expect(bits, line).toEqual([]);
      }
      if (line.includes("ctx 38%")) {
        expect(line, line).toContain("opus-5.5");
      }
    }
  });
});

describe("the estimate after a fix round", () => {
  test("counts the review's new start, not its old end", () => {
    const t = fold([
      { t: "agent_start", at: T0 },
      { t: "flow", at: T0, step: 3, task: "b", ahead: true },
      { t: "flow", at: T0 + 10_000, step: 4, task: "b", ahead: true },
      { t: "flow", at: T0 + 20_000, step: 5, task: "b", ahead: true },
      {
        t: "reviews",
        at: T0 + 25_000,
        blocked: [{ agent: "thermo-nuclear-code-quality-review", reviewed: "abc1234" }],
      },
      { t: "call", at: T0 + 30_000, id: "e", name: "edit", input: {} },
      bash(T0 + 40_000, "bun run check", "14 pass"),
    ]);
    expect(markMs(t, "step:5", T0 + 50_000)).toBe(10_000);
  });
});

describe("the footer at every width from 30 to 120", () => {
  for (const c of CASES) {
    for (const panel of [true, false]) {
      test(`${c.name}, panel ${panel ? "shown" : "hidden"}`, () => {
        const p = progressOf(c.inp, c.at);
        const wide = footerLine(c.inp, { ...opts(MAX_WIDTH, c.at), panel });
        const lead = wide.replace(/^\S+ /u, "").slice(0, 2);
        for (let width = MIN_WIDTH; width <= MAX_WIDTH; width += 1) {
          const line = footerLine(c.inp, { ...opts(width, c.at), panel });
          const why = `${c.name} at ${width}: ${line}`;
          expect(Bun.stringWidth(line), why).toBeLessThanOrEqual(width);
          if (c.inp.flow !== undefined || c.inp.t.todos.length > 0) {
            expect(line, why).toContain(`${p.approx ? "~" : ""}${p.pct}%`);
            expect(line, why).toContain(`${p.done}/${p.total}`);
          }
          expect(line, why).toMatch(/\/flow( hides| shows)?$/u);
          if (c.timer !== undefined) {
            expect(line, why).toContain(c.timer);
          }
          // From 40 columns the lead keeps some of its own text (its first two letters).
          if (width >= 40) {
            expect(line, why).toContain(lead);
          }
        }
      });
    }
  }
});
