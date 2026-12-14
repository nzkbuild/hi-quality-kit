import { describe, expect, test } from "bun:test";
import type { TodoPhase, TodoStatus } from "@oh-my-pi/pi-coding-agent/tools/details/todo";
import { fadeStep, pulseHead, spinnerFrame } from "../extensions/kit-flow/draw";
import type { Inputs, KitInputs, Opts } from "../extensions/kit-flow/draw";
import { motion } from "../extensions/kit-flow/env";
import { footerLine } from "../extensions/kit-flow/footer";
import type { FlowState } from "../extensions/kit-flow/model";
import { progressOf } from "../extensions/kit-flow/progress";
import { scopeOf } from "../extensions/kit-flow/repo";
import { panelLines } from "../extensions/kit-flow/render";
import { effectiveStep, newTracker, track } from "../extensions/kit-flow/tracker";
import type { Ev, Tracker } from "../extensions/kit-flow/tracker";

const T0 = 1_000_000;
const THERMO = "thermo-nuclear-code-quality-review";
const plain: Opts["paint"] = (_c, text) => text;
const opts = (width: number, now: number, extra: Partial<Opts> = {}): Opts => ({
  width,
  now,
  animate: true,
  plain: false,
  paint: plain,
  ...extra,
});

/** Folds events through the pure reducer, from `from` (a fresh tracker by default). */
const fold = (events: Ev[], from: Tracker = newTracker()): Tracker => {
  let t = from;
  for (const ev of events) {
    t = track(t, ev);
  }
  return t;
};

type Extra = { isError?: boolean; command?: string; phases?: TodoPhase[] };
const result = (at: number, name: string, text: string, extra: Extra = {}): Ev => ({
  t: "result",
  at,
  name,
  input: extra.command === undefined ? {} : { command: extra.command },
  isError: extra.isError ?? false,
  text,
  ...(extra.phases === undefined ? {} : { phases: extra.phases }),
});
const bash = (at: number, command: string, text: string, isError = false): Ev =>
  result(at, "bash", text, { command, isError });
const todo = (at: number, phases: TodoPhase[]): Ev => result(at, "todo", "", { phases });
const rounds = (n: number): Ev => ({
  t: "reviews",
  at: 1,
  blocked: Array.from({ length: n }, () => ({ agent: THERMO, reviewed: "abc1234" })),
});

const kit = (step: number, over: Partial<FlowState> = {}): FlowState => ({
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

/** Loop steps 1-4 finished in 12 s, 8 s, 41 s and 72 s (the check passes at T0+133 s); review runs since. */
const reviewEvents = (): Ev[] => [
  { t: "agent_start", at: T0 },
  { t: "flow", at: T0, step: 1, task: undefined, ahead: true },
  { t: "flow", at: T0 + 12_000, step: 2, task: undefined, ahead: true },
  { t: "flow", at: T0 + 20_000, step: 3, task: undefined, ahead: true },
  { t: "flow", at: T0 + 61_000, step: 4, task: undefined, ahead: true },
  { t: "flow", at: T0 + 133_000, step: 5, task: undefined, ahead: true },
  bash(T0 + 133_000, "bun run check", "14 pass"),
];
const atReview = (): Tracker => fold(reviewEvents());
const idleReview = (): Tracker => fold([{ t: "agent_end", at: T0 + 139_000 }], atReview());
/** A task branch with commits: checks and fixes count from here on. */
const loopOn = (): Ev => ({ t: "flow", at: 0, step: 5, task: "t", ahead: true });
/** A tracker that has heard the repo say the task is at `step`, as the session does. */
const stepAt = (step: number): Tracker =>
  fold([{ t: "flow", at: 0, step, task: "t", ahead: true }]);

const reviewEta = (after: number): number | undefined =>
  progressOf({ flow: kit(5), t: atReview() }, T0 + 133_000 + after).etaMs;

describe("tracker", () => {
  test("prove attempts count each check run; red then green", () => {
    const t = fold([
      loopOn(),
      bash(1, "bun run check", "3 fail", true),
      bash(2, "bun run check && bun test", "14 pass"),
    ]);
    expect(t.prove.attempts).toBe(2);
    expect(t.prove.status).toBe("pass");
    expect(t.last?.text).toBe("bun run check green · 14 tests");
  });

  test("an edit after a red check starts the fix step; the next check ends it", () => {
    const t = fold([
      loopOn(),
      bash(1, "bun test", "", true),
      { t: "call", at: 2, name: "edit", input: {} },
    ]);
    expect(t.fixing).toBe(true);
    expect(fold([bash(3, "bun test", "1 pass")], t).fixing).toBe(false);
  });

  test("an edit with no failure before it is not a fix", () => {
    const t = fold([{ t: "call", at: 1, name: "edit", input: {} }]);
    expect(t.fixing).toBe(false);
  });

  test("a review with findings makes the next write a fix, a reviewer spawn is not", () => {
    const spawned = fold([
      loopOn(),
      rounds(1),
      {
        t: "call",
        at: 1,
        name: "task",
        input: { agent: "security-auditor", name: "Sec" },
      },
    ]);
    expect(spawned.fixing).toBe(false);
    expect(fold([{ t: "call", at: 2, name: "write", input: {} }], spawned).fixing).toBe(true);
  });

  test("review rounds are the blocked verdicts of the busiest reviewer", () => {
    const t = fold([
      {
        t: "reviews",
        at: 1,
        blocked: [
          { agent: THERMO, reviewed: "aaaaaaa" },
          { agent: THERMO, reviewed: "bbbbbbb" },
          { agent: "security-auditor", reviewed: "aaaaaaa" },
        ],
      },
    ]);
    expect(t.rounds).toBe(2);
    expect(fold([{ t: "reviews", at: 1, blocked: [] }], t).rounds).toBe(0);
  });

  test("ask opens on the call and closes on the result", () => {
    const open = fold([
      { t: "call", at: 5, name: "ask", input: { questions: [{ question: "Pick one?" }] } },
    ]);
    expect(open.ask).toEqual({ since: 5, text: "Pick one?" });
    expect(fold([result(9, "ask", "ok")], open).ask).toBeUndefined();
  });

  test("guard blocks repeat by reason head and clear on a later success", () => {
    const msg = "hi-quality-kit: commit your changes first. then spawn";
    const blocked = fold([1, 2, 3].map((at) => result(at, "task", msg, { isError: true })));
    expect(blocked.blocks.get("commit your changes first")).toBe(3);
    expect(blocked.activeBlock).toBe("commit your changes first");
    const cleared = fold([result(4, "read", "ok")], blocked);
    expect(cleared.activeBlock).toBeUndefined();
    expect(cleared.blocks.get("commit your changes first")).toBe(3);
  });

  test("PR state comes from the agent's own gh output", () => {
    const open = fold([bash(1, "gh pr create --fill", "https://github.com/o/r/pull/12\n")]);
    expect(open.pr).toMatchObject({ n: 12, state: "open" });
    const merged = fold([bash(4, ["gh", "pr", "merge 12 --squash"].join(" "), "ok")], open);
    expect(merged.pr?.state).toBe("merged");
  });

  test("a failed gh pr create is not a PR", () => {
    expect(fold([bash(1, "gh pr create", "boom", true)]).pr).toBeUndefined();
  });

  test("gh pr checks is read whatever the exit code: 1 is a failure, 8 is pending", () => {
    const opened = fold([bash(1, "gh pr create", "https://github.com/o/r/pull/12")]);
    const failed = fold(
      [bash(2, "gh pr checks 12", "build\tfail\t1m\nlint\tpass\t3s\n[exit code 1]", true)],
      opened,
    );
    expect(failed.pr?.ci).toBe("fail");
    const pending = fold(
      [bash(3, "gh pr checks 12", "build\tpending\t0\nlint\tpass\t3s\n[exit code 8]", true)],
      opened,
    );
    expect(pending.pr?.ci).toBe("pending");
    expect(
      fold([bash(4, "gh pr checks 12", "build\tpass\t5s\nlint\tpass\t3s")], opened).pr?.ci,
    ).toBe("pass");
  });

  test("gh run is not read: no PR record, no CI, the step stays", () => {
    const rows = "completed\tfailure\told\tCI\tfeat/x\ncompleted\tsuccess\tfix\tCI\tfeat/x";
    for (const cmd of ["gh run list --limit 2", "gh run watch 9", "gh run view 9"]) {
      const t = fold([
        { t: "flow", at: 0, step: 3, task: undefined, ahead: true },
        bash(5, cmd, rows),
      ]);
      expect(t.pr).toBeUndefined();
      expect(t.last).toBeUndefined();
      expect(t.curStep).toBe(3);
    }
  });

  test("status is the second column only: a check named password-reset that passes is a pass", () => {
    const rows = "password-reset\tpass\t5s\turl\nfailover-test\tpass\t2s\turl";
    expect(fold([bash(1, "gh pr checks", rows)]).pr?.ci).toBe("pass");
    expect(fold([bash(1, "gh pr checks", "lint\tpassword\t1s")]).pr?.ci).toBeUndefined();
  });

  test("checks for a PR opened in an earlier session still record CI", () => {
    const t = fold([bash(1, "gh pr checks", "build\tpass\t5s")]);
    expect(t.pr).toMatchObject({ state: "open", ci: "pass" });
  });

  test("the effective step is re-derived after every event, so step marks follow what ran", () => {
    const t = fold([
      { t: "flow", at: 0, step: 5, task: undefined, ahead: true },
      bash(5000, "bun run check", "1 fail", true),
    ]);
    expect(t.curStep).toBe(4);
    expect(t.marks.get("step:5")).toEqual({ start: 0, end: 5000 });
    expect(t.marks.get("step:4")).toEqual({ start: 5000 });
  });

  test("TDD: red and green runs before the first commit are not a problem, a fix or a review", () => {
    const sequence = fold([
      { t: "flow", at: 0, step: 3, task: "feat/a", ahead: false },
      bash(1, "bun test tests/x.test.ts", "1 fail", true),
      { t: "call", at: 2, name: "edit", input: {} },
      bash(3, "bun test tests/x.test.ts", "1 pass"),
    ]);
    expect(sequence.curStep).toBe(3);
    expect(sequence.prove).toMatchObject({ status: "none", attempts: 0 });
    expect(sequence.fixing).toBe(false);
    expect(sequence.last).toMatchObject({ tone: "ok", label: "test" });
    expect(effectiveStep(3, sequence)).toEqual({ cur: 3, red: undefined });
    const red = fold(
      [bash(1, "bun test", "1 fail", true)],
      fold([{ t: "flow", at: 0, step: 3, task: undefined, ahead: false }]),
    );
    expect(effectiveStep(3, red).red).toBeUndefined();
    expect(red.last?.tone).toBe("expected");
  });

  test("a dirty tree after a blocked review keeps the fix step and a red check is a problem", () => {
    const fixing = fold([
      { t: "flow", at: 0, step: 5, task: "feat/a", ahead: true },
      rounds(1),
      { t: "call", at: 1, name: "edit", input: {} },
      { t: "flow", at: 2, step: 3, task: "feat/a", ahead: true },
    ]);
    expect(effectiveStep(3, fixing)).toEqual({ cur: 6, red: undefined });
    const red = fold(
      [bash(3, "bun run check", "2 fail", true), bash(4, "bun run check", "1 fail", true)],
      fixing,
    );
    expect(effectiveStep(3, red)).toEqual({ cur: 4, red: "check" });
    expect(red.prove.attempts).toBe(2);
  });

  test("after the commit a red check is a problem again", () => {
    const t = fold([
      { t: "flow", at: 0, step: 5, task: undefined, ahead: true },
      bash(1, "bun test", "1 fail", true),
    ]);
    expect(effectiveStep(5, t)).toEqual({ cur: 4, red: "check" });
  });
});

const phases = (...rows: Array<[string, TodoStatus[]]>): TodoPhase[] =>
  rows.map(([name, st]) => ({
    name,
    tasks: st.map((status, i) => ({ content: `${name}${i}`, status })),
  }));

describe("progress", () => {
  test("kit: done steps of the 8 loop steps; no ETA under 2 finished nodes", () => {
    const t = fold([
      { t: "flow", at: T0, step: 1, task: undefined, ahead: true },
      { t: "flow", at: T0 + 60_000, step: 2, task: undefined, ahead: true },
    ]);
    expect(progressOf({ flow: kit(2), t }, T0)).toMatchObject({
      done: 1,
      total: 8,
      pct: 13,
    });
    expect(progressOf({ flow: kit(2), t }, T0).etaMs).toBeUndefined();
  });

  test("kit: ETA is the mean duration of finished nodes times the nodes left", () => {
    const p = progressOf({ flow: kit(5), t: atReview() }, T0 + 133_000);
    expect(p.done).toBe(4);
    expect(p.pct).toBe(50);
    expect(p.etaMs).toBeCloseTo((133_000 / 4) * 4);
  });

  test("kit: the estimate counts the running step, then disappears once it overruns the mean", () => {
    const mean = 133_000 / 4;
    expect(reviewEta(0)).toBeCloseTo(mean * 4);
    expect(reviewEta(10_000)).toBeCloseTo(mean * 3 + (mean - 10_000));
    expect(reviewEta(60_000)).toBeUndefined();
    for (const after of [60_000, 300_000, 600_000]) {
      const lines = panelLines({ flow: kit(5), t: atReview() }, opts(120, T0 + 133_000 + after));
      expect(lines[0]).not.toContain("left");
    }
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

const tty = (env: Record<string, string>): boolean => motion(env, true).animate;

describe("motion", () => {
  test("animates on a TTY with a clean environment", () => {
    expect(tty({})).toBe(true);
    expect(motion({}, false).animate).toBe(false);
  });

  test("static under each of NO_COLOR, CI, TERM=dumb, NO_MOTION, REDUCED_MOTION, HQK_FLOW_STATIC", () => {
    for (const env of [
      { NO_COLOR: "1" },
      { CI: "true" },
      { TERM: "dumb" },
      { NO_MOTION: "1" },
      { REDUCED_MOTION: "1" },
      { HQK_FLOW_STATIC: "1" },
    ]) {
      expect(tty(env)).toBe(false);
    }
  });

  test("an empty variable does not count; only NO_COLOR makes the glyphs plain", () => {
    expect(tty({ CI: "" })).toBe(true);
    expect(motion({ CI: "true" }, true).plain).toBe(false);
    expect(motion({ NO_COLOR: "1" }, true).plain).toBe(true);
  });
});

const view = (inp: Inputs, width: number, now: number, extra: Partial<Opts> = {}): string[] =>
  panelLines(inp, opts(width, now, extra));

const reviewAfter = (blocked: number, now: number): string =>
  view({ flow: kit(5), t: fold([rounds(blocked)], atReview()) }, 120, now).join("\n");

const fits = (lines: string[], width: number): void => {
  expect(lines.length).toBeLessThanOrEqual(10);
  for (const line of lines) {
    expect(Bun.stringWidth(line)).toBeLessThanOrEqual(width);
  }
};

describe("kit frames", () => {
  const now = T0 + 140_000;
  const owner = { owner: ["sign off before release"] };
  const idle: KitInputs = { flow: kit(5, owner), t: idleReview() };
  const live: KitInputs = {
    flow: kit(5, owner),
    t: atReview(),
  };

  test("a: review step, graph, owner branch, back-edge, expect, last (120)", () => {
    const lines = view(idle, 120, now);
    const text = lines.join("\n");
    fits(lines, 120);
    expect(lines[0]).toContain("Phase 1 · task 1.3 Sign-in form");
    for (const part of ["50%", "4/8"]) {
      expect(lines[0]).toContain(part);
    }
    expect(lines[0]).not.toMatch(/ctx|\$/u);
    expect(text).toContain("✓ intake");
    expect(text).toContain("▶ LOOP");
    expect(text).toContain("◇ owner now: sign off before release");
    expect(text).toContain("loop ╰▶");
    expect(text).toContain("✓ prove");
    expect(text).toContain("▶ review 0:06");
    expect(text).toContain("◆ PR");
    expect(text).toContain("findings → fix, re-review");
    expect(text).toContain("expect: clean → PR, CI runs");
    expect(text).toContain("last ✓ prove  bun run check green · 14 tests");
  });

  test("the spinner shows only while the agent works; idle the panel and footer show ▶", () => {
    const spin = spinnerFrame(now, true);
    expect(view(live, 120, now).join("\n")).toContain(`${spin} review`);
    expect(view(live, 120, now + 100).join("\n")).toContain(
      `${spinnerFrame(now + 100, true)} review`,
    );
    expect(footerLine(live, { ...opts(160, now) })).toContain(`${spin} 1.3 review`);
    expect(view(idle, 120, now).join("\n")).not.toMatch(/[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/u);
    expect(view(idle, 120, now + 100)).toEqual(view(idle, 120, now));
    expect(footerLine(idle, { ...opts(160, now) })).toContain("▶ 1.3 review");
  });

  test("a done node fades: bold success, then success, then settled", () => {
    const seen: string[] = [];
    const paint: Opts["paint"] = (c, text, bold) => {
      if (text.includes("✓ review")) {
        seen.push(`${c}${bold === true ? "!" : ""}`);
      }
      return text;
    };
    const t = fold(
      [{ t: "flow", at: T0 + 200_000, step: 7, task: undefined, ahead: true }],
      atReview(),
    );
    const i: KitInputs = { flow: kit(7), t };
    for (const ms of [50, 150, 250]) {
      view(i, 120, T0 + 200_000 + ms, { paint });
    }
    expect(seen).toEqual(["success!", "success"]);
  });

  test("f: a red check shows ⚠ node, reason, fix as the next step and an error footer", () => {
    const tf = fold([
      { t: "agent_start", at: T0 },
      { t: "flow", at: T0, step: 5, task: undefined, ahead: true },
      bash(T0 + 1000, "bun run check", "", true),
      bash(T0 + 2000, "bun run check", "", true),
    ]);
    const inp: KitInputs = { flow: kit(5), t: tf };
    const lines = view(inp, 120, T0 + 14_000);
    const text = lines.join("\n");
    fits(lines, 120);
    expect(text).toContain("⚠ prove 0:12");
    expect(text).toContain("bun run check red");
    expect(text).toContain("expect: fix the errors, re-run bun run check, then review");
    expect(text).not.toContain("◆ review");
    expect(lines.find((l) => l.includes("loop ╰▶"))).not.toContain("━━▶");
    expect(text).toContain("last ✗ prove  bun run check red · attempt 2");
    expect(lines[0]).toContain("blocked 0:12");
    expect(footerLine(inp, { ...opts(160, T0 + 14_000) })).toMatch(
      /^⚠ 1\.3 prove blocked · bun run check red 0:12 · attempt 2/u,
    );
  });

  test("fix step runs after an edit that follows a red check", () => {
    const tf = fold([
      { t: "agent_start", at: T0 },
      { t: "flow", at: T0, step: 5, task: undefined, ahead: true },
      bash(T0 + 1000, "bun test", "", true),
      { t: "call", at: T0 + 2000, name: "edit", input: {} },
    ]);
    const text = view({ flow: kit(5), t: tf }, 120, T0 + 5000).join("\n");
    expect(text).toContain(`${spinnerFrame(T0 + 5000, true)} fix`);
    expect(text).not.toContain("⚠ prove");
  });

  test("review round suffix, warning label at the third", () => {
    expect(reviewAfter(1, now)).toContain("review 2/2");
    expect(reviewAfter(2, now)).toContain("review round 3, limit 2");
  });

  test("PR node shows number and CI", () => {
    const t = fold(
      [
        { t: "flow", at: T0 + 150_000, step: 7, task: undefined, ahead: true },
        bash(T0 + 151_000, "gh pr create", "https://github.com/o/r/pull/12"),
        bash(T0 + 152_000, "gh pr checks 12", "build\tpending", true),
      ],
      atReview(),
    );
    expect(view({ flow: kit(7), t }, 120, T0 + 153_000).join("\n")).toContain("PR #12 ci pending");
  });

  test("open ask shows needs you with elapsed time", () => {
    const t = fold(
      [{ t: "call", at: now - 130_000, name: "ask", input: { question: "Which stack?" } }],
      atReview(),
    );
    expect(view({ flow: kit(5), t }, 120, now).join("\n")).toContain("needs you 2:10");
    expect(footerLine({ flow: kit(5), t }, { ...opts(160, now) })).toContain(
      "needs you · Which stack? 2:10",
    );
  });

  test("guard blocks show count and reason head, in the footer too", () => {
    const msg = "hi-quality-kit: commit first. more";
    const t = fold(
      [1, 2, 3].map((n) => result(now - n, "task", msg, { isError: true })),
      atReview(),
    );
    expect(view({ flow: kit(5), t }, 120, now).join("\n")).toContain("blocked 3x: commit first");
    expect(footerLine({ flow: kit(5), t }, { ...opts(160, now) })).toContain(
      "blocked 3x: commit first",
    );
  });

  test("the panel has no agent row: omp shows the running tool, tok/s and subagents", () => {
    const t = fold(
      [
        { t: "agent_start", at: now - 5000 },
        {
          t: "call",
          at: now - 74_000,
          name: "task",
          input: { tasks: [{ name: "FlowPanelV2", agent: "task", model: "sonnet" }] },
        },
      ],
      atReview(),
    );
    const text = view({ flow: kit(5), t }, 120, now).join("\n");
    expect(text).not.toMatch(/tok\/s|\+\d+ sub|FlowPanelV2/u);
  });

  test("d: 80 columns is compact: one graph row, one owner row, expect, last", () => {
    const lines = view(idle, 80, now);
    const text = lines.join("\n");
    fits(lines, 80);
    expect(lines[0]).toContain("4/8");
    expect(lines[0]).not.toContain("ctx");
    expect(text).toContain("✓ stages");
    expect(text).toContain("▶ LOOP");
    expect(text).toContain("◇ owner now: sign off before release");
    expect(text).toContain("expect: clean → PR, CI runs");
    expect(lines.length).toBeLessThanOrEqual(7);
  });

  test("the footer is built at the width it is given: percent kept, owner text cut", () => {
    const long = { owner: ["run the GitHub protection commands, then more words"] };
    const line = footerLine({ ...live, flow: kit(5, long) }, { ...opts(80, now) });
    expect(Bun.stringWidth(line)).toBeLessThanOrEqual(80);
    expect(line).toContain("50%");
    expect(line).toContain("◇ owner now: run the Git");
    expect(line).toContain("/flow shows");
  });

  test("stages before the loop show what comes next, in the panel and the footer", () => {
    const flow = kit(1, {
      stage: "design",
      step: undefined,
      task: undefined,
      next: "design in Doop, pass the design gate",
      owner: ["sign in to Doop and Mobbin"],
    });
    for (const width of [120, 80]) {
      const text = view({ flow, t: newTracker() }, width, now).join("\n");
      expect(text).toContain("expect: design in Doop, pass the design gate");
      expect(text).toContain("◇ owner now: sign in to Doop and Mobbin");
    }
    expect(footerLine({ flow, t: newTracker() }, { ...opts(200, now) })).toContain(
      "next: design in Doop, pass the design gate",
    );
  });

  test("NO_COLOR / static: ▸ current while working, ═▶ lit edge, no spinner", () => {
    const text = view(live, 120, now, { animate: false, plain: true }).join("\n");
    expect(text).toContain("▸ review");
    expect(text).toContain("═▶");
    expect(text).not.toMatch(/[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/u);
  });
});

describe("task scope", () => {
  test("the same task on a new branch starts at its own step (D')", () => {
    const old = fold([
      { t: "flow", at: 0, step: 5, task: "feat/a", ahead: true },
      bash(5, "bun run check", "3 fail", true),
    ]);
    expect(old.curStep).toBe(4);
    const next = fold([{ t: "flow", at: 9, step: 1, task: "feat/b", ahead: true }], old);
    expect(next.curStep).toBe(1);
    expect(next.prove.status).toBe("none");
  });

  test("ticking the IPD row mid-task keeps the task's check count and step times", () => {
    const events: Ev[] = [
      { t: "flow", at: 0, step: 5, task: "feat/a", ahead: true },
      bash(1, "bun run check", "1 fail", true),
      bash(2, "bun run check", "1 fail", true),
      bash(3, "bun run check", "1 fail", true),
    ];
    const t = fold([...events, { t: "flow", at: 9, step: 5, task: "feat/a", ahead: true }]);
    expect(t.prove.attempts).toBe(3);
    expect(t.marks.has("step:5")).toBe(true);
  });

  test("a handled review round stays handled when the next refresh re-reads the rounds", () => {
    const t = fold([
      { t: "flow", at: 0, step: 5, task: "feat/a", ahead: true },
      rounds(1),
      { t: "call", at: 1, name: "edit", input: {} },
      bash(2, "bun run check", "9 pass"),
      { t: "flow", at: 3, step: 5, task: "feat/a", ahead: true },
      rounds(1),
      { t: "call", at: 4, name: "edit", input: {} },
    ]);
    expect(t.fixing).toBe(false);
  });

  test("leaving the no-task stages starts clean", () => {
    const stale = fold([
      { t: "flow", at: 0, step: undefined, task: undefined, ahead: true },
      bash(1, "gh pr create", "https://github.com/o/r/pull/3"),
    ]);
    expect(stale.pr?.n).toBe(3);
    const task = fold([{ t: "flow", at: 2, step: 1, task: "1.1", ahead: true }], stale);
    expect(task.pr).toBeUndefined();
  });

  test("scope is the branch on a task branch and the task id on a base branch", () => {
    const flow = (branch: string, id: string): FlowState =>
      kit(3, { branch, task: { id, title: "t" } });
    expect(scopeOf(flow("feat/a", "1.1"))).toBe("feat/a");
    expect(scopeOf(flow("feat/a", "1.2"))).toBe("feat/a");
    expect(scopeOf(flow("staging", "1.1"))).toBe("1.1");
    expect(scopeOf(kit(3, { task: undefined }))).toBeUndefined();
  });

  test("a merged PR belongs to its task: the next task starts at its own step", () => {
    const merged = fold([
      { t: "flow", at: 1, step: 7, task: "1.2", ahead: true },
      bash(2, "gh pr merge 5 --squash", "ok"),
    ]);
    expect(merged.curStep).toBe(8);
    const next = fold([{ t: "flow", at: 3, step: 1, task: "1.3", ahead: true }], merged);
    expect(next.pr).toBeUndefined();
    expect(next.curStep).toBe(1);
    expect(effectiveStep(1, next).cur).toBe(1);
  });

  test("a passed check, step marks, review rounds and a fix do not carry into the next task", () => {
    const old = fold([
      { t: "flow", at: 0, step: 5, task: "1.2", ahead: true },
      bash(5, "bun run check", "3 pass"),
      rounds(2),
      { t: "call", at: 6, name: "edit", input: {} },
      bash(7, "git push", "ok"),
    ]);
    expect(old.curStep).toBe(6);
    const next = fold([{ t: "flow", at: 9, step: 1, task: "1.3", ahead: true }], old);
    expect(next).toMatchObject({ curStep: 1, rounds: 0, fixing: false });
    expect(next.prove.status).toBe("none");
    expect(next.marks.has("step:5")).toBe(false);
    expect(fold([{ t: "call", at: 10, name: "write", input: {} }], next).fixing).toBe(false);
  });

  test("the same task keeps its state across refreshes", () => {
    const t = fold([
      { t: "flow", at: 0, step: 3, task: "1.2", ahead: true },
      bash(5, "gh pr create", "https://github.com/o/r/pull/5"),
      { t: "flow", at: 9, step: 7, task: "1.2", ahead: true },
    ]);
    expect(t.pr?.n).toBe(5);
  });
});

describe("compound commands", () => {
  const url = "https://github.com/o/r/pull/5";

  test("a git push and a PR in one command line: the PR is seen", () => {
    const t = fold([bash(1, "git push -u origin feat/x && gh pr create --fill", url)]);
    expect(t.pr).toMatchObject({ n: 5, state: "open" });
  });

  test("check and PR in one command line are both seen", () => {
    const t = fold([
      loopOn(),
      bash(1, "bun run check && git push && gh pr create --fill", `14 pass\n${url}`),
    ]);
    expect(t.prove).toMatchObject({ status: "pass", attempts: 1 });
    expect(t.pr?.n).toBe(5);
  });

  test("a failed command line records the red check, and no PR", () => {
    const t = fold([
      loopOn(),
      bash(1, "bun run check && git push && gh pr create", "3 fail", true),
    ]);
    expect(t.prove.status).toBe("fail");
    expect(t.pr).toBeUndefined();
  });

  test("checks read in a compound line count whatever the exit code", () => {
    const t = fold([bash(1, "git push && gh pr checks", "build\tfail\t1m\n[exit code 1]", true)]);
    expect(t.pr?.ci).toBe("fail");
  });
});

const failing = (): Tracker =>
  fold([
    { t: "agent_start", at: T0 },
    { t: "flow", at: T0, step: 7, task: "1.3", ahead: true },
    bash(T0 + 5000, "gh pr create", "https://github.com/o/r/pull/12"),
    bash(T0 + 10_000, "gh pr checks 12", "build\tfail\t1m\nlint\tpass\t3s", true),
  ]);

const inp = (): KitInputs => ({ flow: kit(7), t: failing() });

describe("a failed CI is a problem", () => {
  test("the expect row does not hang directly under the owner branch", () => {
    const flow = kit(1, {
      stage: "setup",
      step: undefined,
      task: undefined,
      next: "do the setup",
      owner: ["run the commands"],
    });
    const lines = view({ flow, t: newTracker() }, 120, T0);
    const branch = lines.find((l) => l.includes("╰┄▶")) ?? "";
    const expectRow = lines.find((l) => l.includes("expect:")) ?? "";
    expect(expectRow.indexOf("╰")).not.toBe(branch.indexOf("╰"));
  });

  test("the PR node is red with its age, the title and footer say so, and nothing is next", () => {
    const lines = view(inp(), 120, T0 + 31_000);
    const text = lines.join("\n");
    expect(text).toContain("⚠ PR #12 ci fail 0:21");
    expect(lines[0]).toContain("blocked 0:21");
    expect(text).toContain("expect: fix the failing checks, push, re-run gh pr checks");
    expect(text).not.toContain("◆ tell");
    expect(footerLine(inp(), { ...opts(160, T0 + 31_000) })).toMatch(
      /^⚠ 1\.3 PR blocked · checks failing 0:21/u,
    );
  });

  test("the last row says what happened once", () => {
    const text = view(inp(), 120, T0 + 31_000).join("\n");
    expect(text).toContain("last ✗ CI  checks failing");
    expect(text).not.toContain("ci fail  ");
  });

  test("a pending or passing CI is not a problem", () => {
    const calm = fold([bash(1, "gh pr checks", "build\tpending\t0", true)]);
    const text = view({ flow: kit(7), t: calm }, 120, 5000).join("\n");
    expect(text).not.toContain("⚠");
  });
});

describe("the current and next node are never cut", () => {
  test("the kit loop at 60 columns keeps review and PR", () => {
    const lines = view({ flow: kit(5), t: idleReview() }, 60, T0 + 140_000);
    fits(lines, 60);
    const text = lines.join("\n");
    expect(text).toContain("▶ review 0:06");
    expect(text).toContain("◆ PR");
    expect(text).toContain("expect: clean → PR, CI runs");
  });

  test("the loop at 120 with a failed CI keeps the PR node whole", () => {
    const t = fold([
      { t: "flow", at: T0, step: 7, task: "1.3", ahead: true },
      bash(T0 + 1, "gh pr create", "https://github.com/o/r/pull/42"),
      bash(T0 + 2, "gh pr checks", "build\tfail\t1m", true),
    ]);
    expect(view({ flow: kit(7), t }, 120, T0 + 20_000).join("\n")).toContain("PR #42 ci fail");
  });
});

describe("the footer never drops the percent", () => {
  const long =
    "Which of the three sign-in providers should the first release support before launch?";
  const ask = (): Tracker =>
    fold([{ t: "call", at: T0, name: "ask", input: { question: long } }], atReview());

  test("a long question is shortened, not the percent", () => {
    for (const width of [120, 80, 60]) {
      const foot = footerLine({ flow: kit(5), t: ask() }, { ...opts(width, T0 + 5000) });
      expect(Bun.stringWidth(foot)).toBeLessThanOrEqual(width);
      expect(foot).toContain("50%");
    }
  });

  test("a red check at 60 columns keeps the percent", () => {
    const t = fold([
      { t: "flow", at: T0, step: 5, task: undefined, ahead: true },
      bash(T0 + 1, "bun run check", "", true),
      bash(T0 + 2, "bun run check", "", true),
    ]);
    const foot = footerLine({ flow: kit(5), t }, { ...opts(60, T0 + 5000) });
    expect(foot).toContain("38%");
  });

  test("the hint is not cut mid-word at 120 columns", () => {
    const foot = footerLine({ flow: kit(5), t: atReview() }, { ...opts(120, T0 + 140_000) });
    expect(foot).toContain("/flow shows");
  });
});

const foot = (state: KitInputs, width: number, now = T0 + 5000): string =>
  footerLine(state, opts(width, now));

const widest = (state: KitInputs, has: (line: string) => boolean): number => {
  for (let width = 120; width >= 20; width -= 1) {
    if (!has(foot(state, width, T0 + 140_000))) {
      return width + 1;
    }
  }
  return 20;
};
const keeps = (line: string): boolean =>
  line.includes("0:07") && line.includes("50%") && line.includes("4/8");

describe("the footer gives way in one fixed order", () => {
  const long = { owner: ["Approve the Stripe live-mode keys in the dashboard"] };

  test("next step, owner text, hint verb, owner cue; the timer, percent and count stay", () => {
    const state: KitInputs = { flow: kit(5, long), t: atReview() };
    expect(widest(state, keeps)).toBeLessThanOrEqual(34);
    const order = [
      widest(state, (l) => l.includes("owner now: Approve the Stripe live-mode")),
      widest(state, (l) => l.includes("→ PR")),
      widest(state, (l) => l.includes("owner now: ")),
      widest(state, (l) => l.includes("/flow shows")),
      widest(state, (l) => l.includes("owner now")),
    ];
    expect(order).toEqual(order.toSorted((a, b) => b - a));
    expect(new Set(order).size).toBe(order.length);
  });
});

describe("40 columns", () => {
  test("the compact kit view drops its stages fold before cutting the next node", () => {
    const text = view({ flow: kit(5), t: atReview() }, 40, T0 + 140_000).join("\n");
    expect(text).toContain("◆ PR");
    expect(text).not.toContain("✓ stages");
  });

  test("a cut label ends in one ellipsis, not two", () => {
    const lines = view(inp(), 40, T0 + 31_000);
    for (const line of lines) {
      expect(line).not.toContain("……");
    }
  });

  test("the header stops spinning while a question is open", () => {
    const t = fold([
      { t: "agent_start", at: T0 },
      { t: "call", at: T0, name: "ask", input: { question: "Which?" } },
    ]);
    const text = view({ flow: kit(5), t }, 120, T0 + 500).join("\n");
    expect(text).not.toMatch(/[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/u);
  });
});

describe("the footer keeps what matters", () => {
  const owner = { owner: ["Approve the Stripe live-mode keys in the dashboard"] };
  const question = "Which of the three sign-in providers should the first release support?";
  const asked = (): Tracker =>
    fold([{ t: "call", at: T0, name: "ask", input: { question } }], atReview());

  test("the hint and the count survive at 80 and 60 columns, panel shown or hidden", () => {
    const cases: KitInputs[] = [
      { flow: kit(5, owner), t: asked() },
      { flow: kit(5, owner), t: atReview() },
      { flow: kit(5), t: failing() },
    ];
    for (const state of cases) {
      for (const width of [80, 60]) {
        const line = foot(state, width);
        expect(Bun.stringWidth(line)).toBeLessThanOrEqual(width);
        expect(line).toMatch(/ \d+\/8 /u);
        expect(line).toMatch(/\/flow/u);
        expect(line.endsWith("…")).toBe(false);
      }
    }
  });

  test("the owner text is sized from what the lead leaves, not a fixed width", () => {
    const text = "Approve keys";
    const wide = foot({ flow: kit(5, { owner: [text] }), t: atReview() }, 120);
    expect(wide).toContain(`◇ owner now: ${text}`);
    const tight = foot({ flow: kit(5, owner), t: atReview() }, 80);
    expect(tight).toContain("review");
    expect(tight).toContain("◇ owner now: Approve");
    expect(wide).toContain("→ PR");
  });

  test("timers are never cut mid-number and an open question keeps its timer", () => {
    const red = foot({ flow: kit(5), t: failing() }, 60, T0 + 31_000);
    expect(red).toContain(" 0:21 ");
    const q = foot({ flow: kit(5, owner), t: asked() }, 60, T0 + 140_000);
    expect(q).toMatch(/^◇ needs you.* \d+:\d\d · /u);
  });
});

const fixing = (): Tracker =>
  fold([
    { t: "agent_start", at: T0 },
    { t: "flow", at: T0, step: 5, task: "feat/a", ahead: true },
    rounds(1),
    { t: "call", at: T0 + 1000, name: "edit", input: {} },
  ]);

describe("compact view", () => {
  test("a setup task shows its own stage, not a finished stage list", () => {
    const flow = kit(3, { stage: "setup", phase: 0, task: { id: "0.2", title: "CI" } });
    const text = view({ flow, t: stepAt(3) }, 80, T0).join("\n");
    expect(text).toContain("▶ SETUP 0.2");
    expect(text).not.toContain("○ loop");
  });

  test("a running fix is the current node and review the next, at 80 and 60 columns", () => {
    for (const width of [80, 60]) {
      const text = view({ flow: kit(5), t: fixing() }, width, T0 + 31_000).join("\n");
      expect(text).toContain("fix 0:30");
      expect(text).toContain("◆ review 2/2");
    }
  });

  test("a spawn of a review agent is not a write", () => {
    const t = fold([
      { t: "flow", at: 0, step: 5, task: "feat/a", ahead: true },
      rounds(1),
      { t: "call", at: 1, name: "task", input: { agent: "interface-reviewer" } },
    ]);
    expect(t.fixing).toBe(false);
  });

  test("a red test before the first commit is not shown in the error colour", () => {
    const t = fold([
      { t: "flow", at: 0, step: 3, task: undefined, ahead: false },
      bash(1, "bun test", "1 fail", true),
    ]);
    const colours: string[] = [];
    const paint: Opts["paint"] = (c, text) => {
      if (text === "○") {
        colours.push(c);
      }
      return text;
    };
    view({ flow: kit(3), t }, 120, 5000, { paint });
    expect(colours).toEqual(["muted"]);
  });
});

const ownerStripe = { owner: ["Add the STRIPE_SECRET_KEY repository secret in GitHub settings"] };
const prOpen = (...more: Ev[]): Tracker =>
  fold([
    { t: "agent_start", at: T0 },
    { t: "flow", at: T0, step: 7, task: "b", ahead: true },
    bash(T0, "gh pr create --fill", "https://github.com/o/r/pull/12"),
    ...more,
  ]);

describe("a red check after the PR is open", () => {
  const t = prOpen(bash(T0 + 5000, "bun run check", "2 fail", true));

  test("is a red check, not failing CI, timed from the check", () => {
    expect(effectiveStep(7, t)).toEqual({ cur: 7, red: "check" });
    const text = view({ flow: kit(7), t }, 120, T0 + 65_000).join("\n");
    expect(text).toContain("blocked 1:00");
    expect(text).toContain("bun run check red");
    expect(text).toContain("expect: fix the errors, re-run bun run check, then review");
    expect(text).not.toContain("checks failing");
  });

  test("failing CI stays CI", () => {
    const ci = prOpen(bash(T0 + 5000, "gh pr checks", "build\tfail\t5s"));
    expect(effectiveStep(7, ci)).toEqual({ cur: 7, red: "ci" });
  });
});

describe("a problem keeps the owner and the running fix on screen", () => {
  const red = prOpen(bash(T0 + 5000, "gh pr checks", "build\tfail\t5s"));

  test("owner action and red CI together, at 120, 80 and 60 columns", () => {
    for (const width of [120, 80, 60]) {
      const text = view({ flow: kit(7, ownerStripe), t: red }, width, T0 + 31_000).join("\n");
      expect(text).toContain("◇ owner now");
      expect(text).toContain("checks failing");
    }
  });

  test("the height cap drops the owner row last", () => {
    const lines = view({ flow: kit(7, ownerStripe), t: red }, 120, T0 + 31_000);
    expect(lines.length).toBeLessThanOrEqual(10);
    expect(lines.join("\n")).toContain("STRIPE_SECRET_KEY");
  });

  test("a running fix and a guard block together at 120", () => {
    const msg = "hi-quality-kit: commit first. more";
    const t = fold(
      [1, 2, 3].map((at) => result(T0 + at, "task", msg, { isError: true })),
      fixing(),
    );
    const text = view({ flow: kit(5), t }, 120, T0 + 31_000).join("\n");
    expect(text).toContain("blocked 3x");
    expect(text).toMatch(/[▸▶⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] fix/u);
  });
});

describe("the footer never cuts its hint", () => {
  test("red check, owner item and a 1:12:47 timer at 60 columns", () => {
    const t = fold([
      { t: "flow", at: T0, step: 5, task: "b", ahead: true },
      bash(T0, "bun run check", "2 fail", true),
    ]);
    const line = foot({ flow: kit(5, ownerStripe), t }, 60, T0 + 4_367_000);
    expect(line).toMatch(/\/flow( shows)?$/u);
    expect(line).not.toContain("…/flow");
    expect(Bun.stringWidth(line)).toBeLessThanOrEqual(60);
  });
});

describe("plain sessions and labels", () => {
  test("a red test outside a kit project is a plain failure, not a red prove", () => {
    const t = fold([
      { t: "flow", at: 0, step: undefined, task: undefined, ahead: false },
      bash(1, "bun test", "1 fail", true),
    ]);
    expect(t.prove.status).toBe("none");
    expect(t.last).toMatchObject({ tone: "fail", text: "bun test red" });
  });

  test("a red test before the first commit reads as written, with no cross", () => {
    const t = fold([
      { t: "flow", at: 0, step: 3, task: "b", ahead: false },
      bash(1, "bun test", "1 fail", true),
    ]);
    const text = view({ flow: kit(3), t }, 120, 5000).join("\n");
    expect(text).toContain("last ○ test  failing test written (expected)");
    expect(text).not.toContain("✗");
  });

  test("round three reads as a limit, not a fraction", () => {
    expect(reviewAfter(2, T0 + 139_000)).toContain("review round 3, limit 2");
  });

  test("the time left is hidden while blocked", () => {
    const open = view({ flow: kit(5), t: atReview() }, 120, T0 + 139_000)[0];
    expect(open).toContain("left");
    const t = fold([bash(T0 + 134_000, "bun run check", "1 fail", true)], atReview());
    expect(view({ flow: kit(5), t }, 120, T0 + 139_000)[0]).not.toContain("left");
  });

  test("running nodes stop spinning while a question is open", () => {
    const t = fold([
      { t: "agent_start", at: T0 },
      { t: "flow", at: T0, step: 5, task: "b", ahead: true },
      { t: "call", at: T0, name: "ask", input: { question: "Which?" } },
    ]);
    const text = view({ flow: kit(5), t }, 120, T0 + 500).join("\n");
    expect(text).not.toMatch(/[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/u);
  });
});

describe("the step lead gives up its next step before the hint", () => {
  const owner = {
    owner: ["run the GitHub protection commands (policy only if the repo is public)"],
  };

  test("steps 2 and 3 with an owner item and an hour-long timer keep /flow at 60 columns", () => {
    for (const step of [2, 3]) {
      const t = fold([
        { t: "agent_start", at: T0 },
        { t: "flow", at: T0, step, task: "feat/a", ahead: false },
      ]);
      const line = foot({ flow: kit(step, owner), t }, 60, T0 + 3_725_000);
      expect(line).toContain("1:02:05");
      expect(line).toContain("/flow");
      expect(Bun.stringWidth(line)).toBeLessThanOrEqual(60);
      expect(line).not.toMatch(/ → \S*…/u);
    }
  });

  test("an emptied next text takes its label with it, an emptied owner keeps its cue", () => {
    const flow = kit(1, {
      stage: "design",
      step: undefined,
      task: undefined,
      next: "design in Doop, pass the design gate and set the frames ready for dev",
      owner: ["sign in to Doop and Mobbin"],
    });
    const line = foot({ flow, t: newTracker() }, 46);
    expect(line).not.toMatch(/next ·|next:\s*·/u);
    expect(line).toContain("◇ owner now");
  });
});

describe("owner and titles", () => {
  const protect = { owner: ["run the GitHub protection commands"] };

  test("an item due now says so and keeps its full text at 120 columns", () => {
    const text = view({ flow: kit(3, protect), t: newTracker() }, 120, T0).join("\n");
    expect(text).toContain("◇ owner now: run the GitHub protection commands");
    expect(text).not.toContain("§");
    const line = footerLine({ flow: kit(3, protect), t: newTracker() }, { ...opts(160, T0) });
    expect(line).toContain("owner now: run the GitHub protection commands");
  });

  test("the footer keeps the owner item right after the percent, at 80 and 60 columns, panel hidden", () => {
    const hidden = { flow: kit(3, protect), t: stepAt(3) };
    for (const width of [80, 60]) {
      const line = footerLine(hidden, { ...opts(width, T0) });
      expect(Bun.stringWidth(line)).toBeLessThanOrEqual(width);
      expect(line).toMatch(/\d+% · \d\/8 · ◇ owner now/u);
    }
  });

  test("the owner item hangs under the current stage", () => {
    const lines = view({ flow: kit(3, protect), t: stepAt(3) }, 120, T0);
    const loop = (lines[1] ?? "").indexOf("▶ LOOP");
    const owner = lines.find((l) => l.includes("╰┄▶ ◇ owner now:")) ?? "";
    expect(loop).toBeGreaterThan(0);
    expect(owner.indexOf("╰┄▶")).toBe(loop);
  });

  test("the compact loop separator is not the running glyph", () => {
    const text = view({ flow: kit(3), t: newTracker() }, 80, T0, {
      animate: false,
      plain: true,
    }).join("\n");
    expect(text).not.toContain("▸ ▸");
  });

  test("an unknown model leaves no bare chip", () => {
    const t = fold([{ t: "agent_start", at: T0 }]);
    expect(view({ flow: kit(3), t }, 120, T0).join("\n")).not.toMatch(/[⠋▶] main/u);
  });

  test("a long title is cut with …", () => {
    const flow = kit(3, {
      task: { id: "2.11", title: "Guest checkout without an account or email" },
    });
    for (const width of [80, 60]) {
      const title = view({ flow, t: newTracker() }, width, T0)[0] ?? "";
      expect(title).toContain("…");
    }
  });

  test("an unknown model is left out of the agent row", () => {
    const t = fold([{ t: "agent_start", at: T0 }]);
    const text = view({ flow: kit(3), t }, 120, T0).join("\n");
    expect(text).not.toContain("model?");
    expect(text).not.toContain(" main");
  });
});

describe("todo frames", () => {
  const mk: Tracker = fold([
    { t: "agent_start", at: T0 },
    todo(T0, phases(["Plan", ["in_progress", "pending", "pending"]])),
    todo(
      T0 + 65_000,
      phases(
        ["Plan", ["completed", "completed", "completed"]],
        ["Build", ["in_progress", "in_progress", "in_progress", "pending", "pending"]],
        ["Verify", ["pending"]],
        ["Ship", ["pending"]],
      ),
    ),
  ]);

  test("non-kit: no panel", () => {
    expect(view({ t: mk }, 120, 5)).toEqual([]);
  });
});
