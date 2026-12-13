import { describe, expect, test } from "bun:test";
import type { FlowState } from "../extensions/kit-flow";
import {
  fadeStep,
  footerLine,
  panelLines,
  progressOf,
  pulseHead,
  spinnerFrame,
} from "../extensions/kit-flow/render";
import type { Inputs, Opts } from "../extensions/kit-flow/render";
import { newTracker, track } from "../extensions/kit-flow/tracker";
import type { Ev, TodoPhase, Tracker } from "../extensions/kit-flow/tracker";

const T0 = 1_000_000;
const plain: Opts["paint"] = (_c, text) => text;
const opts = (width: number, now: number, extra: Partial<Opts> = {}): Opts => ({
  width,
  now,
  animate: true,
  plain: false,
  paint: plain,
  ...extra,
});

/** Folds events through the pure reducer into the tracker the test holds. */
const run = (t: Tracker, ...events: Ev[]): Tracker => {
  for (const ev of events) {
    Object.assign(t, track(t, ev));
  }
  return t;
};
const result = (
  at: number,
  name: string,
  text: string,
  extra: { isError?: boolean; command?: string; phases?: TodoPhase[]; id?: string } = {},
): Ev => ({
  t: "result",
  at,
  id: extra.id ?? `${name}${at}`,
  name,
  input: extra.command === undefined ? {} : { command: extra.command },
  isError: extra.isError ?? false,
  text,
  ...(extra.phases === undefined ? {} : { phases: extra.phases }),
});

const kit = (step: number, over: Partial<FlowState> = {}): FlowState => ({
  stage: "loop",
  phase: 1,
  task: { id: "1.3", title: "Sign-in form" },
  step,
  next: "",
  owner: [],
  stranded: undefined,
  pushed: false,
  ...over,
});

/** Loop steps 1-4 finished in 12 s, 8 s, 41 s and 72 s (prove at T0+133 s); review begun then. */
const atReview = (): Tracker => {
  const t = newTracker();
  run(
    t,
    { t: "agent_start", at: T0 },
    { t: "step", at: T0, step: 1 },
    { t: "step", at: T0 + 12_000, step: 2 },
    { t: "step", at: T0 + 20_000, step: 3 },
    { t: "step", at: T0 + 61_000, step: 4 },
    { t: "step", at: T0 + 133_000, step: 5 },
    result(T0 + 130_000, "bash", "14 pass", { command: "bun run check" }),
  );
  t.cost = 0.42;
  return t;
};

describe("tracker", () => {
  test("cost sums over messages", () => {
    const t = run(
      newTracker(),
      { t: "message", at: 1, model: "m", output: 0, cost: 0.1 },
      { t: "message", at: 2, model: "m", output: 0, cost: 0.32 },
    );
    expect(t.cost).toBeCloseTo(0.42);
  });

  test("tok/s comes from output tokens over the turn time", () => {
    const t = run(
      newTracker(),
      { t: "turn_start", at: 1 },
      { t: "message", at: 2001, model: "m", output: 124, cost: 0 },
    );
    expect(t.tokPerSec).toBe(62);
  });

  test("prove attempts count each check run; red then green", () => {
    const t = run(
      newTracker(),
      result(1, "bash", "3 fail", { command: "bun run check", isError: true }),
      result(2, "bash", "14 pass", { command: "bun run check && bun test" }),
    );
    expect(t.prove.attempts).toBe(2);
    expect(t.prove.status).toBe("pass");
    expect(t.last?.text).toBe("bun run check green · 14 tests");
  });

  test("an edit after a red check starts the fix step; the next check ends it", () => {
    const t = run(newTracker(), result(1, "bash", "", { command: "bun test", isError: true }), {
      t: "call",
      at: 2,
      id: "e",
      name: "edit",
      input: {},
    });
    expect(t.fixing).toBe(true);
    run(t, result(3, "bash", "1 pass", { command: "bun test" }));
    expect(t.fixing).toBe(false);
  });

  test("an edit with no failure before it is not a fix", () => {
    const t = run(newTracker(), { t: "call", at: 1, id: "e", name: "edit", input: {} });
    expect(t.fixing).toBe(false);
  });

  test("a review with findings makes the next write a fix, a reviewer spawn is not", () => {
    const t = run(newTracker(), {
      t: "reviews",
      blocked: [{ agent: "thermo-nuclear-code-quality-review", reviewed: "abc1234" }],
      shas: ["abc1234def"],
    });
    run(t, {
      t: "call",
      at: 1,
      id: "r",
      name: "task",
      input: { agent: "security-auditor", name: "Sec" },
    });
    expect(t.fixing).toBe(false);
    run(t, { t: "call", at: 2, id: "w", name: "write", input: {} });
    expect(t.fixing).toBe(true);
  });

  test("review rounds: blocked verdicts per reviewer kind, this branch's commits only", () => {
    const thermo = "thermo-nuclear-code-quality-review";
    const t = run(newTracker(), {
      t: "reviews",
      blocked: [
        { agent: thermo, reviewed: "aaaaaaa" },
        { agent: thermo, reviewed: "bbbbbbb" },
        { agent: thermo, reviewed: "ccccccc" },
        { agent: "security-auditor", reviewed: "aaaaaaa" },
      ],
      shas: ["aaaaaaa1", "bbbbbbb2"],
    });
    expect(t.rounds).toBe(2);
  });

  test("ask opens on the call and closes on the result", () => {
    const t = run(newTracker(), {
      t: "call",
      at: 5,
      id: "a",
      name: "ask",
      input: { questions: [{ question: "Pick one?" }] },
    });
    expect(t.ask).toEqual({ since: 5, text: "Pick one?" });
    run(t, result(9, "ask", "ok"));
    expect(t.ask).toBeUndefined();
  });

  test("guard blocks repeat by reason head and clear on a later success", () => {
    const msg = "hi-quality-kit: commit your changes first. then spawn";
    const t = run(
      newTracker(),
      result(1, "task", msg, { isError: true }),
      result(2, "task", msg, { isError: true }),
      result(3, "task", msg, { isError: true }),
    );
    expect(t.blocks.get("commit your changes first")).toBe(3);
    expect(t.activeBlock).toBe("commit your changes first");
    run(t, result(4, "read", "ok"));
    expect(t.activeBlock).toBeUndefined();
    expect(t.blocks.get("commit your changes first")).toBe(3);
  });

  test("PR and CI come from the agent's own gh output", () => {
    const t = run(
      newTracker(),
      result(1, "bash", "https://github.com/o/r/pull/12\n", { command: "gh pr create --fill" }),
      result(2, "bash", "build\tpending\t0\nlint\tpass\t3s", { command: "gh pr checks 12" }),
    );
    expect(t.pr).toMatchObject({ n: 12, state: "open", ci: "pending" });
    run(t, result(3, "bash", "build\tfail\nlint\tpass", { command: "gh pr checks 12" }));
    expect(t.pr?.ci).toBe("fail");
    run(t, result(4, "bash", "ok", { command: ["gh", "pr", "merge 12 --squash"].join(" ") }));
    expect(t.pr?.state).toBe("merged");
  });

  test("subagents live from the task call to its result", () => {
    const t = run(newTracker(), {
      t: "call",
      at: 1,
      id: "k",
      name: "task",
      input: {
        tasks: [{ name: "FlowPanelV2", agent: "task", model: "sonnet" }, { agent: "explore" }],
      },
    });
    expect([...t.subs.values()].flat().map((s) => s.name)).toEqual(["FlowPanelV2", "explore"]);
    run(t, result(2, "task", "done", { id: "k" }));
    expect(t.subs.size).toBe(0);
  });
});

const phases = (...rows: Array<[string, string[]]>): TodoPhase[] =>
  rows.map(([name, st]) => ({
    name,
    tasks: st.map((status, i) => ({ content: `${name}${i}`, status })),
  }));

describe("progress", () => {
  test("kit: done steps of the 8 loop steps; no ETA under 2 finished nodes", () => {
    const t = newTracker();
    run(t, { t: "step", at: T0, step: 1 }, { t: "step", at: T0 + 60_000, step: 2 });
    const p = progressOf({ flow: kit(2), t }, T0 + 70_000);
    expect(p).toMatchObject({ done: 1, total: 8, pct: 13, approx: false });
    expect(p.etaMs).toBeUndefined();
  });

  test("kit: ETA is the mean duration of finished nodes times the nodes left", () => {
    const p = progressOf({ flow: kit(5), t: atReview() }, T0 + 140_000);
    expect(p.done).toBe(4);
    expect(p.pct).toBe(50);
    expect(p.etaMs).toBeCloseTo((133_000 / 4) * 4);
  });

  test("todo: a list growing 4 to 6 shows ~ until a turn ends unchanged", () => {
    const t = newTracker();
    run(
      t,
      { t: "turn_start", at: 1 },
      result(2, "todo", "", {
        phases: phases(["A", ["completed", "completed", "pending", "pending"]]),
      }),
      { t: "turn_end", at: 3 },
      { t: "turn_start", at: 4 },
      result(5, "todo", "", {
        phases: phases([
          "A",
          ["completed", "completed", "pending", "pending", "pending", "pending"],
        ]),
      }),
    );
    expect(progressOf({ t }, 6)).toMatchObject({ done: 2, total: 6, pct: 33, approx: true });
    expect(panelLines({ t }, opts(120, 6)).join("\n")).toContain("~33%");
    run(t, { t: "turn_end", at: 7 }, { t: "turn_start", at: 8 }, { t: "turn_end", at: 9 });
    expect(progressOf({ t }, 10).approx).toBe(false);
    const foot = footerLine({ t }, { ...opts(120, 10), panel: true });
    expect(foot).toContain(" 33%");
    expect(foot).not.toContain("~33%");
  });

  test("todo: ETA appears only after 2 finished items", () => {
    const t = newTracker();
    run(
      t,
      result(0, "todo", "", {
        phases: phases(["A", ["in_progress", "pending", "pending", "pending"]]),
      }),
      result(60_000, "todo", "", {
        phases: phases(["A", ["completed", "in_progress", "pending", "pending"]]),
      }),
    );
    expect(progressOf({ t }, 61_000).etaMs).toBeUndefined();
    expect(panelLines({ t }, opts(120, 61_000)).join("\n")).not.toContain("left");
    run(
      t,
      result(120_000, "todo", "", {
        phases: phases(["A", ["completed", "completed", "in_progress", "pending"]]),
      }),
    );
    expect(progressOf({ t }, 121_000).etaMs).toBe(120_000);
    expect(panelLines({ t }, opts(120, 121_000)).join("\n")).toContain("~2m left");
  });
});

describe("no ETA when nothing is left", () => {
  test("a finished list shows 100% and no time left", () => {
    const t = run(
      newTracker(),
      result(0, "todo", "", { phases: phases(["A", ["in_progress", "pending"]]) }),
      result(60_000, "todo", "", { phases: phases(["A", ["completed", "in_progress"]]) }),
      result(120_000, "todo", "", { phases: phases(["A", ["completed", "completed"]]) }),
    );
    const p = progressOf({ t }, 121_000);
    expect(p).toMatchObject({ pct: 100, etaMs: undefined });
    expect(panelLines({ t }, opts(120, 121_000)).join("\n")).not.toContain("left");
  });
});

describe("animation frames", () => {
  test("spinner advances every 100 ms and wraps over 10 frames; static is ▸", () => {
    expect(spinnerFrame(0, true)).toBe("⠋");
    expect(spinnerFrame(100, true)).toBe("⠙");
    expect(spinnerFrame(999, true)).toBe("⠏");
    expect(spinnerFrame(1000, true)).toBe("⠋");
    expect(spinnerFrame(500, false)).toBe("▸");
  });

  test("fade is two steps over 200 ms, then settled", () => {
    expect([0, 99, 100, 199, 200].map((age) => fadeStep(age))).toEqual([0, 0, 1, 1, 2]);
  });

  test("pulse head moves one cell per tick over 300 ms and stops", () => {
    expect([0, 100, 200, 300].map((age) => pulseHead(age))).toEqual([0, 1, 2, undefined]);
  });
});

const view = (inp: Inputs, width: number, now: number, extra: Partial<Opts> = {}): string[] =>
  panelLines(inp, opts(width, now, extra));

const fits = (lines: string[], width: number): void => {
  expect(lines.length).toBeLessThanOrEqual(10);
  for (const line of lines) {
    expect(line.length).toBeLessThanOrEqual(width);
  }
};

describe("kit frames", () => {
  const now = T0 + 140_000;
  const inp: Inputs = {
    flow: kit(5, { owner: ["sign off before release"] }),
    t: run(atReview(), { t: "agent_end", at: T0 + 139_000 }),
    ctxPct: 38,
    model: "opus-5.5",
  };

  test("a: review running, graph, owner branch, back-edge, expect, last (120)", () => {
    const lines = view(inp, 120, now);
    const text = lines.join("\n");
    fits(lines, 120);
    expect(lines[0]).toContain("Phase 1 · task 1.3 Sign-in form");
    expect(lines[0]).toContain("50%");
    expect(lines[0]).toContain("4/8");
    expect(lines[0]).toContain("ctx 38%");
    expect(lines[0]).toContain("$0.42");
    expect(text).toContain("✓ intake");
    expect(text).toContain("▶ LOOP");
    expect(text).toContain("◇ owner: sign off before release");
    expect(text).toContain("loop ╰▶");
    expect(text).toContain("✓ prove");
    expect(text).toContain("review 0:07");
    expect(text).toContain("◆ PR");
    expect(text).toContain("findings → fix, re-review");
    expect(text).toContain("expect: clean → PR, CI runs");
    expect(text).toContain("last ✓ prove  bun run check green · 14 tests");
  });

  test("the spinner glyph follows the frame", () => {
    const a = view(inp, 120, now).join("\n");
    const b = view(inp, 120, now + 100).join("\n");
    expect(a).toContain(`${spinnerFrame(now, true)} review`);
    expect(b).toContain(`${spinnerFrame(now + 100, true)} review`);
  });

  test("a done node fades: bold success, then success, then settled", () => {
    const seen: string[] = [];
    const paint: Opts["paint"] = (c, text, bold) => {
      if (text.includes("✓ review")) {
        seen.push(`${c}${bold === true ? "!" : ""}`);
      }
      return text;
    };
    const t = atReview();
    run(t, { t: "step", at: T0 + 200_000, step: 7 });
    const i: Inputs = { flow: kit(7), t };
    view(i, 120, T0 + 200_050, { paint });
    view(i, 120, T0 + 200_150, { paint });
    view(i, 120, T0 + 200_250, { paint });
    expect(seen).toEqual(["success!", "success"]);
  });

  test("f: prove red shows ⚠ node, reason row, attempt 2 and an error footer (120)", () => {
    const tf = newTracker();
    run(
      tf,
      { t: "agent_start", at: T0 },
      { t: "step", at: T0, step: 4 },
      result(T0 + 1000, "bash", "", { command: "bun run check", isError: true }),
      result(T0 + 2000, "bash", "", { command: "bun run check", isError: true }),
    );
    const lines = view({ flow: kit(4), t: tf, ctxPct: 38 }, 120, T0 + 14_000);
    const text = lines.join("\n");
    fits(lines, 120);
    expect(text).toContain("⚠ prove 0:12");
    expect(text).toContain("bun run check red");
    expect(text).toContain("last ✗ prove  bun run check red · attempt 2");
    expect(lines[0]).toContain("blocked 0:12");
    const foot = footerLine({ flow: kit(4), t: tf }, { ...opts(120, T0 + 14_000), panel: true });
    expect(foot).toMatch(/^⚠ 1\.3 prove blocked 0:12/);
  });

  test("fix step runs after an edit that follows a red check", () => {
    const tf = newTracker();
    run(
      tf,
      { t: "agent_start", at: T0 },
      { t: "step", at: T0, step: 4 },
      result(T0 + 1000, "bash", "", { command: "bun test", isError: true }),
      { t: "call", at: T0 + 2000, id: "e", name: "edit", input: {} },
    );
    const text = view({ flow: kit(4), t: tf }, 120, T0 + 5000).join("\n");
    expect(text).toContain(`${spinnerFrame(T0 + 5000, true)} fix`);
    expect(text).not.toContain("⚠ prove");
  });

  test("review round suffix, warning label at the third", () => {
    const t2 = atReview();
    t2.rounds = 1;
    expect(view({ flow: kit(5), t: t2 }, 120, now).join("\n")).toContain("review 2/2");
    t2.rounds = 2;
    expect(view({ flow: kit(5), t: t2 }, 120, now).join("\n")).toContain("review 3/2");
  });

  test("PR node shows number and CI", () => {
    const t2 = atReview();
    run(
      t2,
      { t: "step", at: T0 + 150_000, step: 7 },
      result(T0 + 151_000, "bash", "https://github.com/o/r/pull/12", { command: "gh pr create" }),
      result(T0 + 152_000, "bash", "build\tpending", { command: "gh pr checks 12" }),
    );
    expect(view({ flow: kit(7), t: t2 }, 120, T0 + 153_000).join("\n")).toContain(
      "PR #12 ci pending",
    );
  });

  test("open ask shows needs you with elapsed time", () => {
    const t2 = atReview();
    run(t2, {
      t: "call",
      at: now - 130_000,
      id: "a",
      name: "ask",
      input: { question: "Which stack?" },
    });
    const text = view({ flow: kit(5), t: t2 }, 120, now).join("\n");
    expect(text).toContain("needs you 2:10");
    const foot = footerLine({ flow: kit(5), t: t2 }, { ...opts(120, now), panel: true });
    expect(foot).toContain("needs you 2:10");
  });

  test("guard blocks show count and reason head", () => {
    const t2 = atReview();
    const msg = "hi-quality-kit: commit first. more";
    run(
      t2,
      result(now - 3, "task", msg, { isError: true }),
      result(now - 2, "task", msg, { isError: true }),
      result(now - 1, "task", msg, { isError: true }),
    );
    expect(view({ flow: kit(5), t: t2 }, 120, now).join("\n")).toContain(
      "blocked 3x: commit first",
    );
  });

  test("agent row: model, role, tool, tok/s and subagents", () => {
    const t2 = atReview();
    run(
      t2,
      { t: "turn_start", at: now - 2000 },
      { t: "message", at: now, model: "opus-5.5", output: 124, cost: 0 },
      { t: "tool_start", at: now - 1000, id: "b", name: "bash" },
      { t: "tool_start", at: now - 3000, id: "td", name: "todo" },
      { t: "tool_end", at: now - 2000, id: "td" },
      {
        t: "call",
        at: now - 74_000,
        id: "k",
        name: "task",
        input: {
          tasks: [
            { name: "FlowPanelV2", agent: "task", model: "sonnet" },
            { name: "B", agent: "task" },
          ],
        },
      },
    );
    const lines = view({ flow: kit(5), t: t2, model: "opus-5.5" }, 120, now);
    const row = lines.find((l) => l.includes(" main")) ?? "";
    expect(row).toContain("opus-5.5 main · bash 0:01 · 62 tok/s");
    expect(row).toContain("+2 sub: sonnet FlowPanelV2 1:14");
  });

  test("d: 80 columns is compact: one graph row, expect, last", () => {
    const lines = view(inp, 80, now);
    fits(lines, 80);
    const text = lines.join("\n");
    expect(lines[0]).toContain("4/8");
    expect(lines[0]).not.toContain("ctx");
    expect(text).toContain("✓ stages");
    expect(text).toContain("▶ LOOP");
    expect(text).toContain("expect: clean → PR, CI runs");
    expect(text).not.toContain("owner:");
    expect(lines.length).toBeLessThanOrEqual(7);
  });

  test("height cap holds with every optional row present", () => {
    const t2 = atReview();
    run(t2, { t: "tool_start", at: now, id: "b", name: "bash" });
    t2.rounds = 1;
    const lines = view({ flow: kit(5, { owner: ["x"] }), t: t2, model: "m" }, 120, now);
    fits(lines, 120);
  });

  test("NO_COLOR / static: no spinner, ▸ current, ═▶ lit edge", () => {
    const text = view(inp, 120, now, { animate: false, plain: true }).join("\n");
    expect(text).toContain("▸ review");
    expect(text).toContain("═▶");
    expect(text).not.toMatch(/[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/u);
  });
});

describe("todo frames", () => {
  const list = phases(
    ["Plan", ["completed", "completed", "completed"]],
    ["Build", ["in_progress", "in_progress", "in_progress", "pending", "pending"]],
    ["Verify", ["pending"]],
    ["Ship", ["pending"]],
  );
  const mk = (): Tracker => {
    const t = newTracker();
    run(
      t,
      { t: "agent_start", at: T0 },
      result(T0, "todo", "", { phases: phases(["Plan", ["in_progress", "pending", "pending"]]) }),
      result(T0 + 65_000, "todo", "", { phases: list }),
    );
    t.cost = 0.58;
    return t;
  };

  test("b: phases, three parallel branches with timers, join, expect (120)", () => {
    const lines = view({ t: mk(), ctxPct: 41 }, 120, T0 + 200_000);
    const text = lines.join("\n");
    fits(lines, 120);
    expect(lines[0]).toContain("todo · 3/10");
    expect(lines[0]).toContain("30%");
    expect(lines[0]).toContain("$0.58");
    expect(text).toContain("✓ Plan 3/3");
    expect(text).toContain("Build 0/5");
    expect(text).toContain("◆ Verify");
    expect(text).toContain("○ Ship");
    for (const glyph of ["╭─", "├─", "╰─", "╮", "╯"]) {
      expect(text).toContain(glyph);
    }
    expect(text).toContain("expect:");
  });

  test("c: one tick later the spinner moved", () => {
    const t = mk();
    expect(view({ t }, 120, T0 + 200_000).join("\n")).not.toBe(
      view({ t }, 120, T0 + 200_100).join("\n"),
    );
  });

  test("more than 3 parallel branches: last row … +N more", () => {
    const t = newTracker();
    run(
      t,
      { t: "agent_start", at: T0 },
      result(T0, "todo", "", {
        phases: phases([
          "Build",
          ["in_progress", "in_progress", "in_progress", "in_progress", "in_progress"],
        ]),
      }),
    );
    expect(view({ t }, 120, T0 + 1000).join("\n")).toContain("… +2 more");
  });

  test("e: collapsed footer keeps current, percent and cost", () => {
    const foot = footerLine({ t: mk() }, { ...opts(120, T0 + 200_000), panel: false });
    expect(foot).toContain("Build");
    expect(foot).toContain("30%");
    expect(foot).toContain("$0.58");
    expect(foot).toContain("/flow shows");
  });

  test("non-kit with no todo: no panel, footer only", () => {
    const t = run(newTracker(), { t: "message", at: 1, model: "m", output: 0, cost: 0.1 });
    expect(view({ t }, 120, 5)).toEqual([]);
    expect(footerLine({ t }, { ...opts(120, 5), panel: true })).toContain("no todo");
  });

  test("80 columns: no line wider than 80", () => {
    fits(view({ t: mk(), ctxPct: 41 }, 80, T0 + 200_000), 80);
  });
});
