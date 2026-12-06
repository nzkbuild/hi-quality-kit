import { expect, test } from "bun:test";
import { gap } from "../scripts/freshness";

test.each([
  ["1.2.3", "1.2.3", "none"],
  ["1.2.3", "1.2.4", "patch"],
  ["1.2.3", "1.3.0", "minor"],
  ["1.2.3", "2.0.0", "major"],
  ["v5.3.3", "5.3.3", "none"],
  ["2.0.0", "1.9.9", "ahead"],
  ["main.c1c8a8c", "main.c1c8a8c", "none"],
  ["4.13.2", "engine-v0.1.38", "unknown"],
])("%s vs %s -> %s", (pinned, latest, want) => {
  expect(gap(pinned, latest)).toBe(want);
});
