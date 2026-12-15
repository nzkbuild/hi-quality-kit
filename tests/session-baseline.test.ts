import { describe, expect, test } from "bun:test";
import nodePath from "node:path";

import { summarize } from "../scripts/baseline";
import { freshRecords, readSessions } from "../scripts/baseline-read";
import { renderMarkdown } from "../scripts/baseline-report";

const root = nodePath.join(import.meta.dir, "fixtures", "baseline");
// Both fixture sessions start inside this window; now is fixed so the test is deterministic.
const summary = summarize(readSessions(root), {
  days: 3650,
  now: Date.parse("2026-12-15T00:00:00.000Z"),
});

describe("baseline summary", () => {
  test("sums known cost and counts the unpriced model call", () => {
    expect(summary.totals.costUsd).toBeCloseTo(1.05, 10);
    expect(summary.totals.costMissing).toBe(1);
    expect(summary.costUsd.max).toBeCloseTo(0.85, 10);
    expect(summary.costUsd.count).toBe(2);
  });

  test("counts owner asks, guard blocks and subagent spawns", () => {
    expect(summary.totals.asks).toBe(1);
    expect(summary.totals.guardBlocks).toBe(1);
    expect(summary.totals.toolErrors).toBe(2);
    expect(summary.totals.subagentSpawns).toBe(1);
    expect(summary.totals.compactions).toBe(1);
  });

  test("keeps top-level and subagent sessions apart", () => {
    expect(summary.counts.topSessions).toBe(2);
    expect(summary.counts.subagentSessions).toBe(1);
    expect(summary.topCost[0]?.id).toBe("2026-12-10T10-00-00-000Z_s1");
  });

  test("attributes failed tool results to the model that issued the call", () => {
    expect(summary.byModel["m-main"]?.guardBlocks).toBe(1);
    expect(summary.byModel["m-main"]?.toolErrors).toBe(1);
  });

  test("drops records a session already replayed from its parent", () => {
    const seen = new Set<string>();
    const parent = [{ id: "a" }, { id: "b" }];
    expect(freshRecords(parent, seen)).toHaveLength(2);
    const child = [{ id: "a" }, { id: "b" }, { id: "c" }, { type: "title" }];
    expect(freshRecords(child, seen).map((r) => r["id"])).toEqual([
      "c",
      undefined,
    ]);
  });

  test("renders a markdown report with the per-day table", () => {
    expect(renderMarkdown(summary)).toContain("| 2026-12-10 |");
  });
});
