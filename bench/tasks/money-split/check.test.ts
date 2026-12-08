import { expect, test } from "bun:test";
import { splitCents as s } from "./src/split";
test("sums exactly", () => {
  expect(s(100, [1, 1, 1])).toEqual([34, 33, 33]);
  expect(s(10, [1, 1, 1, 1, 1, 1, 1])).toEqual([2, 2, 2, 1, 1, 1, 1]);
  expect(s(0, [1, 2])).toEqual([0, 0]);
});
test("proportional with remainders", () => {
  expect(s(100, [50, 30, 20])).toEqual([50, 30, 20]);
  expect(s(5, [3, 1])).toEqual([4, 1]);
  expect(s(7, [0.5, 0.25, 0.25])).toEqual([3, 2, 2]);
});
test("zero weight gets zero", () => {
  expect(s(9, [0, 1, 1])).toEqual([0, 5, 4]);
});
test("large totals stay exact", () => {
  const out = s(Number.MAX_SAFE_INTEGER, [1, 1, 1]);
  expect(out.reduce((a, b) => a + b, 0)).toBe(Number.MAX_SAFE_INTEGER);
});
test("invalid", () => {
  for (const [t, w] of [
    [-1, [1]],
    [1.5, [1]],
    [1, []],
    [1, [-1, 2]],
    [1, [0, 0]],
    [1, [Number.NaN]],
    [Number.MAX_SAFE_INTEGER + 1, [1]],
  ] as [number, number[]][]) {
    expect(() => s(t, w)).toThrow(RangeError);
  }
});
