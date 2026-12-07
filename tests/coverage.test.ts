import { describe, expect, test } from "bun:test";
import { judge, summaryLines } from "../templates/.omp/scripts/coverage";
import { floorLowered, floorOf } from "../templates/.omp/scripts/gate-ratchet";

describe("coverage floor", () => {
  test("summaryLines reads vitest json-summary totals", () => {
    expect(summaryLines({ total: { lines: { total: 200, covered: 150, pct: 75 } } })).toEqual({
      total: 200,
      covered: 150,
    });
    expect(() => summaryLines({})).toThrow("no total.lines counts");
    expect(() => summaryLines({ total: { lines: { pct: 75 } } })).toThrow("no total.lines counts");
  });
  test("floorOf: committed floor, or 0 with no file", () => {
    expect(floorOf('{ "lines": 72 }')).toBe(72);
    expect(floorOf()).toBe(0);
  });
  test("below the floor fails", () => {
    expect(judge({ total: 100, covered: 71 }, 72).kind).toBe("below");
  });
  test("a gain of a whole point raises the floor to the whole percent; less holds it", () => {
    expect(judge({ total: 1000, covered: 735 }, 72)).toMatchObject({ kind: "raise", next: 73 });
    expect(judge({ total: 1000, covered: 729 }, 72).kind).toBe("ok");
  });
  test("no measured lines neither fails nor raises", () => {
    expect(judge({ total: 0, covered: 0 }, 60).kind).toBe("ok");
  });
  test("gate-ratchet: a lowered floor is a loosening", () => {
    expect(floorLowered('{ "lines": 70 }', '{ "lines": 65 }')).toEqual([
      "coverage floor lowered from 70% to 65%",
    ]);
    expect(floorLowered('{ "lines": 70 }', '{ "lines": 71 }')).toEqual([]);
    expect(floorLowered(undefined, '{ "lines": 10 }')).toEqual([]);
  });
});
