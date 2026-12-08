import { expect, test } from "bun:test";
import { LruTtl } from "./src/lru";
test("evicts least recently used", () => {
  const c = new LruTtl<string, number>({ max: 2, ttlMs: 1000 });
  c.set("a", 1);
  c.set("b", 2);
  c.get("a");
  c.set("c", 3);
  expect(c.has("b")).toBe(false);
  expect(c.get("a")).toBe(1);
  expect(c.size).toBe(2);
});
test("ttl counts from last set, not from get", () => {
  let t = 0;
  const c = new LruTtl<string, number>({ max: 3, ttlMs: 100, now: () => t });
  c.set("a", 1);
  t = 90;
  expect(c.get("a")).toBe(1);
  t = 101;
  expect(c.get("a")).toBeUndefined();
  expect(c.has("a")).toBe(false);
  expect(c.size).toBe(0);
});
test("set resets ttl and overwrite keeps size", () => {
  let t = 0;
  const c = new LruTtl<string, number>({ max: 2, ttlMs: 100, now: () => t });
  c.set("a", 1);
  t = 90;
  c.set("a", 2);
  t = 150;
  expect(c.get("a")).toBe(2);
  expect(c.size).toBe(1);
});
test("expired entries do not count toward max", () => {
  let t = 0;
  const c = new LruTtl<string, number>({ max: 2, ttlMs: 100, now: () => t });
  c.set("a", 1);
  c.set("b", 2);
  t = 101;
  c.set("c", 3);
  c.set("d", 4);
  expect(c.get("c")).toBe(3);
  expect(c.get("d")).toBe(4);
});
test("rejects bad max", () => {
  expect(() => new LruTtl({ max: 0, ttlMs: 1 })).toThrow(RangeError);
  expect(() => new LruTtl({ max: 1.5, ttlMs: 1 })).toThrow(RangeError);
});
