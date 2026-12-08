import { expect, test } from "bun:test";
import { debounce } from "./src/debounce";
test("last args, once, trailing", async () => {
  const seen: number[] = [];
  const d = debounce((n: number) => seen.push(n), 30);
  d(1);
  await Bun.sleep(10);
  d(2);
  await Bun.sleep(10);
  d(3);
  await Bun.sleep(15);
  expect(seen).toEqual([]);
  await Bun.sleep(40);
  expect(seen).toEqual([3]);
});
test("cancel", async () => {
  let n = 0;
  const d = debounce(() => n++, 20);
  d();
  (d as any).cancel();
  await Bun.sleep(50);
  expect(n).toBe(0);
});
test("flush runs now and returns result; none pending gives undefined", async () => {
  const d = debounce((x: number) => x * 2, 1000) as any;
  expect(d.flush()).toBeUndefined();
  d(21);
  expect(d.flush()).toBe(42);
  const hits: number[] = [];
  const e = debounce((x: number) => hits.push(x), 20) as any;
  e(1);
  e.flush();
  await Bun.sleep(50);
  expect(hits).toEqual([1]);
});
test("latest this", async () => {
  const seen: unknown[] = [];
  const d = debounce(function (this: unknown) {
    seen.push(this);
  }, 20) as any;
  const a = { n: 1 },
    b = { n: 2 };
  d.call(a);
  d.call(b);
  await Bun.sleep(50);
  expect(seen).toEqual([b]);
});
test("a throwing fn does not stick the debouncer", () => {
  let calls = 0;
  const d = debounce(() => {
    calls++;
    if (calls === 1) throw new Error("x");
    return calls;
  }, 1000) as any;
  d();
  expect(() => d.flush()).toThrow("x");
  d();
  expect(d.flush()).toBe(2);
});
