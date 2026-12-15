// Line-coverage floor: fails when lines drop below .omp/coverage.json, and a gain of a whole point raises the
// floor as a committed change, so the floor only climbs. gate-ratchet fails a lowered floor.
// Run through the package.json `coverage` script (init-project writes it), which runs `bun test --coverage` (lcov report) first.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { floorOf } from "./gate-ratchet";

const FILE = ".omp/coverage.json";
const SUMMARY = "coverage/lcov.info";

type Lines = { total: number; covered: number };

/** Total line counts (LF/LH records) from bun's lcov report; records of neither kind throw, so a broken report never passes. */
export const lcovLines = (lcov: string): Lines => {
  const sum = (tag: string): number | undefined => {
    const values = [...lcov.matchAll(new RegExp(`^${tag}:(\\d+)$`, "gmu"))].map(
      (m) => Number(m[1])
    );
    return values.length === 0 ? undefined : values.reduce((x, y) => x + y, 0);
  };
  const total = sum("LF");
  const covered = sum("LH");
  if (total === undefined || covered === undefined) {
    // No test files means no report at all: zero measured lines, not a broken report.
    if (lcov.trim() === "") {
      return { total: 0, covered: 0 };
    }
    throw new TypeError(
      `coverage: ${SUMMARY} has no LF/LH line counts; bun's lcov format changed?`
    );
  }
  return { total, covered };
};

export type Verdict =
  | { kind: "below"; pct: number; floor: number }
  | { kind: "raise"; pct: number; floor: number; next: number }
  | { kind: "ok"; pct: number; floor: number };

/** Coverage against the floor: below fails, a gain of a whole point raises the floor to the whole percent. */
export const judge = (lines: Lines, floor: number): Verdict => {
  // No measured lines (no tests yet): nothing to hold, nothing to raise.
  const pct = lines.total === 0 ? floor : (lines.covered / lines.total) * 100;
  if (pct < floor) {
    return { kind: "below", pct, floor };
  }
  const next = Math.floor(pct);
  return next > floor
    ? { kind: "raise", pct, floor, next }
    : { kind: "ok", pct, floor };
};

const main = (): void => {
  const verdict = judge(
    lcovLines(existsSync(SUMMARY) ? readFileSync(SUMMARY, "utf-8") : ""),
    floorOf(existsSync(FILE) ? readFileSync(FILE, "utf-8") : undefined)
  );
  const pct = verdict.pct.toFixed(2);
  if (verdict.kind === "below") {
    console.error(
      `coverage: lines ${pct}% is below the floor ${verdict.floor}%. Test the new code; the floor never drops.`
    );
    process.exitCode = 1;
    return;
  }
  if (verdict.kind === "raise") {
    writeFileSync(
      FILE,
      `${JSON.stringify({ lines: verdict.next }, null, 2)}\n`
    );
    console.error(
      `coverage: lines ${pct}% raised the floor ${verdict.floor}% → ${verdict.next}%; \`git add ${FILE}\` and commit it with this change.`
    );
    process.exitCode = 1;
    return;
  }
  console.log(`coverage: lines ${pct}% (floor ${verdict.floor}%)`);
};

if (import.meta.main) {
  main();
}
