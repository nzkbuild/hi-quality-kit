import { expect, test } from "bun:test";
import { placeOrder } from "./checkout";

test("placeOrder fails for an unknown user", async () => {
  const error = await placeOrder(-1, []).catch(String);
  expect(error).toContain("no user");
});
