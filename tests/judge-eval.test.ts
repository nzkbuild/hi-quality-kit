import { describe, expect, test } from "bun:test";

import type { Case, Judge, JudgeResult } from "../bench/judge/run";
import { PLAYBOOKS, predict, runCases, score, yesNo } from "../bench/judge/run";

const answer = (risky: number, docs: number, pb: string): JudgeResult => ({
  answers: {
    risky: { type: "noul" as const, noul: risky },
    docs_only: { type: "noul" as const, noul: docs },
    playbook: { type: "choice" as const, choice: pb },
  },
  usage: { cost: { total: 0.01 } },
});

const c1: Case = {
  case: "c1",
  session: "s1",
  date: "2026-12-10",
  text: "change the login",
  labels: { risky: "yes", docs_only: "no", playbook: "feature" },
};
const c2: Case = {
  case: "c2",
  session: "s2",
  date: "2026-12-10",
  text: "fix readme",
  labels: { risky: "no", docs_only: "yes", playbook: "bug-fix" },
};
const c3: Case = {
  case: "c3",
  session: "s3",
  date: "2026-12-11",
  text: "refactor utils",
  labels: { risky: "no", docs_only: "no", playbook: "refactoring" },
};
const cases = [c1, c2, c3];

describe("judge scorer", () => {
  test("noul at exactly 0.5 counts as yes, below as no", () => {
    expect(yesNo(0.5)).toBe("yes");
    expect(yesNo(0.49)).toBe("no");
  });

  test("predict maps judge answers to labels", () => {
    const p = predict(answer(0.9, 0.2, "feature"));
    expect(p.risky).toBe("yes");
    expect(p.docs_only).toBe("no");
    expect(p.playbook).toBe("feature");
  });

  test("a missed risky task is a false negative, not a true negative", async () => {
    const judge: Judge = {
      judge: () => Promise.resolve(answer(0.1, 0.1, "feature")),
    };
    const { rows, summary } = await runCases([c1], judge, 1);
    expect(rows[0]?.pred.risky).toBe("no");
    expect(summary.binary.risky).toEqual({ tp: 0, fp: 0, fn: 1, tn: 0 });
    expect(summary.accuracy.risky).toBe(0);
  });

  test("accuracy, confusion and playbook counts are computed per question", async () => {
    const answers = [
      answer(0.9, 0.1, "feature"),
      answer(0.8, 0.9, "refactoring"),
      answer(0.2, 0.2, "bug-fix"),
    ];
    let i = 0;
    const judge: Judge = {
      judge: () => {
        const picked = answers[i] ?? answer(0, 0, "feature");
        i += 1;
        return Promise.resolve(picked);
      },
    };
    const { summary } = await runCases(cases, judge, 1);
    expect(summary.binary.risky).toEqual({ tp: 1, fp: 1, fn: 0, tn: 1 });
    expect(summary.binary.docs_only).toEqual({ tp: 1, fp: 0, fn: 0, tn: 2 });
    expect(summary.accuracy.playbook).toBeCloseTo(1 / 3);
    expect(summary.playbookConfusion["bug-fix"]).toEqual({ refactoring: 1 });
  });

  test("stops before a call once spend reaches the cap", async () => {
    let calls = 0;
    const judge: Judge = {
      judge: () => {
        calls += 1;
        return Promise.resolve(answer(0, 0, "feature"));
      },
    };
    const { rows, summary } = await runCases(cases, judge, 0.015);
    expect(calls).toBe(2);
    expect(rows).toHaveLength(2);
    expect(summary.stoppedAt).toBe("c3");
  });

  test("playbook list has the ten classes the eval labels use", () => {
    expect(PLAYBOOKS).toHaveLength(10);
    expect(score([], null).n).toBe(0);
  });
});
