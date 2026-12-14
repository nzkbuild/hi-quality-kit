import { expect, test } from "bun:test";
import { outbox, sendReceipt, sendWelcome } from "./mailer";

test("mails resolve", async () => {
  await sendWelcome("a@b.test");
  await sendReceipt("a@b.test", 1, 250);
  expect(outbox.map((m) => m.subject)).toEqual(["Welcome to Shopfront", "Receipt for order 1"]);
});
