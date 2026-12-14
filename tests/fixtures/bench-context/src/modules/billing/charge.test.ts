import { expect, test } from "bun:test";
import { chargeCustomer } from "./charge";
import { getBalance, recordEntry } from "./ledger";

test("chargeCustomer rejects a zero amount", async () => {
  const error = await chargeCustomer(1, 0).catch(String);
  expect(error).toContain("positive");
});

test("ledger accepts a refund entry", async () => {
  await recordEntry(7, 100, "refund");
  expect(await getBalance(7)).toBe(-100);
});
