import { expect, test } from "bun:test";

import { dedupe } from "./list";

test("dedupe keeps first occurrences in order", () => {
  expect(dedupe([3, 1, 3, 2, 1])).toEqual([3, 1, 2]);
});
