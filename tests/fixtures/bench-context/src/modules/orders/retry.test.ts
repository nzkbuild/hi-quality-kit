import { expect, test } from "bun:test";
import { retryPayment } from "./retry";

test("retryPayment returns false for a missing order", async () => {
  expect(await retryPayment(-1)).toBe(false);
});
