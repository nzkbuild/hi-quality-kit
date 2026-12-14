import { expect, test } from "bun:test";
import { getBalance, recordEntry } from "./ledger";

test("balance of a customer with no entries is zero", async () => {
  expect(await getBalance(999)).toBe(0);
});

test("recordEntry resolves", async () => {
  await recordEntry(8, 500, "charge");
  expect(await getBalance(8)).toBe(500);
});
