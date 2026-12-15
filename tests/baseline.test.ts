import { describe, expect, test } from "bun:test";

import {
  count,
  overBaseline,
  shrink,
  toCounts,
  toDiagnostic,
  total,
} from "../templates/.omp/scripts/baseline";
import { loosenings as ratchet } from "../templates/.omp/scripts/gate-ratchet";
import type { Gate } from "../templates/.omp/scripts/gate-ratchet";

const noCategory = (): string | undefined => undefined;
const loosenings = (gate: Omit<Gate, "category" | "plugins">): string[] =>
  ratchet({ ...gate, category: noCategory, plugins: [] });

const hit = (filename: string, code: string): unknown => ({
  filename,
  code,
  message: "m",
  labels: [{ span: { line: 3, column: 1 } }],
});
const diagnostics = [
  hit("/repo/src/a.ts", "eslint(no-var)"),
  hit("src/a.ts", "eslint(no-var)"),
  hit("/repo/src/b.ts", "typescript(TS2322)"),
].flatMap((raw) => toDiagnostic(raw, "/repo") ?? []);
const now = count(diagnostics);
const json = (value: unknown): string => JSON.stringify(value);
const file = ".omp/baseline.json";

describe("baseline", () => {
  test("reads oxlint entries relative to the root", () => {
    expect(diagnostics[0]).toEqual({
      file: "src/a.ts",
      rule: "eslint(no-var)",
      line: 3,
      message: "m",
    });
    expect(toDiagnostic({ code: "x" }, "/repo")).toBeUndefined();
  });

  test("counts per file and rule", () => {
    expect(now).toEqual({
      "src/a.ts": { "eslint(no-var)": 2 },
      "src/b.ts": { "typescript(TS2322)": 1 },
    });
    expect(total(now)).toBe(3);
  });

  test("no baseline allows nothing; a recorded count allows up to itself", () => {
    expect([...overBaseline(now, {})]).toEqual([
      "src/a.ts eslint(no-var)",
      "src/b.ts typescript(TS2322)",
    ]);
    expect(overBaseline(now, now).size).toBe(0);
    expect([
      ...overBaseline(now, { "src/a.ts": { "eslint(no-var)": 1 } }),
    ]).toContain("src/a.ts eslint(no-var)");
  });

  test("a violation moved to another file is new there", () => {
    const moved = count([
      { file: "src/c.ts", rule: "eslint(no-var)", line: 1, message: "" },
    ]);
    expect([
      ...overBaseline(moved, { "src/a.ts": { "eslint(no-var)": 1 } }),
    ]).toEqual(["src/c.ts eslint(no-var)"]);
  });

  test("shrink lowers to the current count and drops cleared entries", () => {
    const allowed = {
      "src/a.ts": { "eslint(no-var)": 5 },
      "src/gone.ts": { "eslint(no-debugger)": 1 },
    };
    expect(shrink(now, allowed)).toEqual({
      "src/a.ts": { "eslint(no-var)": 2 },
    });
  });

  test("a hand-edited baseline keeps only numeric counts", () => {
    expect(
      toCounts({
        "src/a.ts": { "eslint(no-var)": "9", "eslint(eqeqeq)": 1 },
        x: 3,
      })
    ).toEqual({
      "src/a.ts": { "eslint(eqeqeq)": 1 },
      x: {},
    });
  });
});

describe("gate-ratchet on .omp/baseline.json", () => {
  const base = json({ "src/a.ts": { "eslint(no-var)": 2 } });

  test("raised or added entries fail", () => {
    expect(
      loosenings({
        file,
        base,
        now: json({ "src/a.ts": { "eslint(no-var)": 3 } }),
      })
    ).toHaveLength(1);
    expect(
      loosenings({
        file,
        base,
        now: json({ "src/a.ts": { "eslint(no-var)": 2, "eslint(eqeqeq)": 1 } }),
      })
    ).toHaveLength(1);
  });

  test("a baseline added after the kit was installed fails", () => {
    expect(
      loosenings({
        file,
        base: undefined,
        now: json({ "src/a.ts": { "eslint(no-var)": 1 } }),
      })
    ).toHaveLength(1);
  });

  test("shrinking or deleting it passes", () => {
    expect(
      loosenings({
        file,
        base,
        now: json({ "src/a.ts": { "eslint(no-var)": 1 } }),
      })
    ).toEqual([]);
    expect(loosenings({ file, base, now: undefined })).toEqual([]);
  });
});

const edge = (from: string): unknown => ({
  from,
  to: "src/modules/a/internal.ts",
  rule: { name: "module-front-door", severity: "error" },
});

describe("gate-ratchet on .omp/depcruise-known.json", () => {
  const known = ".omp/depcruise-known.json";
  const base = json([edge("src/modules/b/index.ts")]);

  test("an added known edge fails; dropping one passes", () => {
    expect(
      loosenings({
        file: known,
        base,
        now: json([edge("src/modules/b/index.ts"), edge("src/app/main.ts")]),
      })
    ).toEqual([
      `known dependency violation added: ${JSON.stringify(["src/app/main.ts", "src/modules/a/internal.ts", "module-front-door"])}`,
    ]);
    expect(loosenings({ file: known, base, now: json([]) })).toEqual([]);
    expect(loosenings({ file: known, base, now: undefined })).toEqual([]);
  });
});
