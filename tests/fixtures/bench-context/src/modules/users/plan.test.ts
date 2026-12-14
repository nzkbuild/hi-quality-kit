import { expect, test } from "bun:test";
import { renewPlan } from "./plan";

test("renewPlan fails for an unknown user", async () => {
  const error = await renewPlan(-1).catch(String);
  expect(error).toContain("no user");
});
