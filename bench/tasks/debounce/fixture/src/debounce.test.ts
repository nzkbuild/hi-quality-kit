import { expect, test } from "bun:test";
import { debounce } from "./debounce";
test("uses the last call", async () => {
  const seen: number[] = [];
  const d = debounce((n: number) => seen.push(n), 20);
  d(1);
  d(2);
  d(3);
  await Bun.sleep(60);
  expect(seen).toEqual([3]);
});
