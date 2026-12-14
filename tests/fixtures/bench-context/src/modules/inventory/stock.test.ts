import { expect, test } from "bun:test";
import { availableUnits, releaseStock, reserveStock } from "./stock";

test("reserveStock fails for an unknown sku", async () => {
  expect(await reserveStock("nope", 1)).toBe(false);
});

test("releaseStock and availableUnits resolve", async () => {
  await releaseStock("nope", 0);
  expect(await availableUnits("nope")).toBe(0);
});
