import { expect, test } from "bun:test";
import { refundOrder } from "./refund";

test("refundOrder fails for a missing order", async () => {
  const error = await refundOrder(-1, {}).catch(String);
  expect(error).toContain("cannot be refunded");
});
