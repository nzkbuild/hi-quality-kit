import { expect, test } from "bun:test";
import { parseDuration as p } from "./src/duration";
test("valid", () => {
  expect(p("1h30m")).toBe(5_400_000);
  expect(p("2d 4h")).toBe(2 * 86_400_000 + 4 * 3_600_000);
  expect(p("1.5s")).toBe(1500);
  expect(p("250ms")).toBe(250);
  expect(p("1m 1s 1ms")).toBe(61_001);
});
test("ms is not m then s", () => {
  expect(p("5ms")).toBe(5);
});
test("invalid", () => {
  for (const bad of ["", "30m1h", "1h1h", "-1s", "10", "5x", "1h junk", "h", "1 h30"]) {
    expect(() => p(bad), bad).toThrow(SyntaxError);
  }
});
