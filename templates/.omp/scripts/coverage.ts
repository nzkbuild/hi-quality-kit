// Line-coverage floor: fails when lines drop below .omp/coverage.json, and a gain of a whole point raises the
// floor as a committed change, so the floor only climbs. gate-ratchet fails a lowered floor.
// Run through the package.json `coverage` script (init-project writes it), which runs vitest first.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { floorOf } from "./gate-ratchet";
import { isObj } from "./json";

const FILE = ".omp/coverage.json";
const SUMMARY = "coverage/coverage-summary.json";

type Lines = { total: number; covered: number };

/** Total line counts from vitest's json-summary report; any other shape throws, so a broken report never passes. */
export const summaryLines = (summary: unknown): Lines => {
  const total = isObj(summary) ? summary["total"] : undefined;
  const lines = isObj(total) ? total["lines"] : undefined;
  const count = isObj(lines) ? lines["total"] : undefined;
  const covered = isObj(lines) ? lines["covered"] : undefined;
  if (typeof count !== "number" || typeof covered !== "number") {
    throw new TypeError(
      `coverage: ${SUMMARY} has no total.lines counts; vitest's json-summary format changed?`,
    );
  }
  return { total: count, covered };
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
  return next > floor ? { kind: "raise", pct, floor, next } : { kind: "ok", pct, floor };
};

const main = (): void => {
  const verdict = judge(
    summaryLines(JSON.parse(readFileSync(SUMMARY, "utf8"))),
    floorOf(existsSync(FILE) ? readFileSync(FILE, "utf8") : undefined),
  );
  const pct = verdict.pct.toFixed(2);
  if (verdict.kind === "below") {
    console.error(
      `coverage: lines ${pct}% is below the floor ${verdict.floor}%. Test the new code; the floor never drops.`,
    );
    process.exitCode = 1;
    return;
  }
  if (verdict.kind === "raise") {
    writeFileSync(FILE, `${JSON.stringify({ lines: verdict.next }, null, 2)}\n`);
    console.error(
      `coverage: lines ${pct}% raised the floor ${verdict.floor}% → ${verdict.next}%; \`git add ${FILE}\` and commit it with this change.`,
    );
    process.exitCode = 1;
    return;
  }
  console.log(`coverage: lines ${pct}% (floor ${verdict.floor}%)`);
};

if (import.meta.main) {
  main();
}
