import { expect, test } from "bun:test";

import { formatDuration } from "./src/index";

test("formats days, hours, minutes, seconds", () => {
  expect(formatDuration(90_061_000)).toBe("1d 1h 1m 1s");
});
test("omits zero units", () => {
  expect(formatDuration(3_600_000)).toBe("1h");
  expect(formatDuration(61_000)).toBe("1m 1s");
});
test("zero and sub-second round down to 0s", () => {
  expect(formatDuration(0)).toBe("0s");
  expect(formatDuration(999)).toBe("0s");
});
test("negative or non-finite input throws RangeError", () => {
  expect(() => formatDuration(-1)).toThrow(RangeError);
  expect(() => formatDuration(Number.NaN)).toThrow(RangeError);
});
