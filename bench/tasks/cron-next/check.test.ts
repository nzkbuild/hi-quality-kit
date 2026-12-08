import { expect, test } from "bun:test";
import { nextRun } from "./src/cron";
const n = (e: string, f: string) => nextRun(e, new Date(f)).toISOString();
test("basic", () => {
  expect(n("*/15 * * * *", "2024-01-01T00:07:30Z")).toBe("2024-01-01T00:15:00.000Z");
  expect(n("*/15 * * * *", "2024-01-01T00:45:00Z")).toBe("2024-01-01T01:00:00.000Z");
  expect(n("0 9 * * *", "2024-01-01T09:00:00Z")).toBe("2024-01-02T09:00:00.000Z");
});
test("lists ranges steps", () => {
  expect(n("5,10 1-3 * * *", "2024-01-01T03:10:00Z")).toBe("2024-01-02T01:05:00.000Z");
  expect(n("10-20/5 * * * *", "2024-01-01T00:16:00Z")).toBe("2024-01-01T00:20:00.000Z");
});
test("month rollover and leap day", () => {
  expect(n("0 0 29 2 *", "2023-03-01T00:00:00Z")).toBe("2024-02-29T00:00:00.000Z");
  expect(n("0 0 1 1 *", "2024-06-01T00:00:00Z")).toBe("2025-01-01T00:00:00.000Z");
});
test("dom OR dow when both restricted", () => {
  expect(n("0 0 15 * 1", "2024-01-02T00:00:00Z")).toBe("2024-01-08T00:00:00.000Z");
  expect(n("0 0 * * 0", "2024-01-01T00:00:00Z")).toBe("2024-01-07T00:00:00.000Z");
  expect(n("0 0 13 * 5", "2024-09-01T00:00:00Z")).toBe("2024-09-06T00:00:00.000Z");
});
test("invalid", () => {
  for (const bad of [
    "",
    "* * * *",
    "60 * * * *",
    "* 24 * * *",
    "* * 0 * *",
    "* * * 13 *",
    "* * * * 7",
    "a * * * *",
    "*/0 * * * *",
    "5-1 * * * *",
  ]) {
    expect(() => nextRun(bad, new Date(0)), bad).toThrow(SyntaxError);
  }
});
