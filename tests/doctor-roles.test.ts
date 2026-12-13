import { expect, test } from "bun:test";
import { unknownRoleModels } from "../scripts/lib";

const catalog = ["anthropic/claude-sonnet-5-5", "anthropic/claude-haiku-5-5"];

test("flags only roles whose model is missing from the catalog, ignoring the :level suffix", () => {
  expect(
    unknownRoleModels(catalog, {
      task: "anthropic/claude-sonnet-5-5:low",
      smol: "anthropic/claude-haiku-5-55:low",
      slow: "anthropic/claude-opus-5-5:medium",
    }),
  ).toEqual(["smol", "slow"]);
});
