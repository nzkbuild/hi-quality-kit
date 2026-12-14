import { expect, test } from "bun:test";
import { registerUser } from "./service";

test("registerUser rejects a malformed email", async () => {
  const error = await registerUser("nobody").catch(String);
  expect(error).toContain("invalid email");
});
