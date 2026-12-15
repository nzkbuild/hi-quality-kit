import { expect, test } from "bun:test";

import { dedupe } from "./src/index";

const THRESHOLD_MS = 200;

test("dedupe stays correct", () => {
  expect(dedupe([5, 5, 1, 5, 2, 1])).toEqual([5, 1, 2]);
});
test(`dedupe of 100k items takes under ${THRESHOLD_MS} ms`, () => {
  const items = Array.from({ length: 100_000 }, (_, i) => (i * 7919) % 50_000);
  const start = performance.now();
  const out = dedupe(items);
  const ms = performance.now() - start;
  console.log(`dedupe_ms=${ms.toFixed(1)}`);
  expect(out.length).toBe(50_000);
  expect(ms).toBeLessThan(THRESHOLD_MS);
});
