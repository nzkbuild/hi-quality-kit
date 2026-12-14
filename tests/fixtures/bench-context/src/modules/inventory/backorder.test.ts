import { expect, test } from "bun:test";
import { fulfilBackorders, queueBackorder } from "./backorder";

test("fulfilBackorders fills nothing when no stock arrived", async () => {
  await queueBackorder("nope", 1);
  expect(await fulfilBackorders("nope")).toBe(0);
});
