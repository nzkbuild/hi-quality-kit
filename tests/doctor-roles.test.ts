import { expect, test } from "bun:test";

import { kitRoleModels, parseModelCatalog } from "../scripts/lib";

const catalog = new Set([
  "anthropic/claude-sonnet-5-5",
  "anthropic/claude-haiku-5-5",
]);

test("parseModelCatalog throws on malformed JSON", () => {
  expect(() => parseModelCatalog("not json")).toThrow();
});

test("parseModelCatalog throws when models is missing", () => {
  expect(() => parseModelCatalog("{}")).toThrow();
});

test("parseModelCatalog returns the selector set", () => {
  expect(
    parseModelCatalog(
      '{"models":[{"selector":"a/b","x":1},{"selector":"c/d"}]}'
    )
  ).toEqual(new Set(["a/b", "c/d"]));
});

test("kitRoleModels marks typos unknown, strips :level, skips unset and non-kit roles", () => {
  expect(
    kitRoleModels(catalog, {
      task: "anthropic/claude-sonnet-5-5:low",
      smol: "anthropic/claude-haiku-5-55:low",
      judge: "nope/missing",
    })
  ).toEqual([
    ["task", "anthropic/claude-sonnet-5-5:low", true],
    ["smol", "anthropic/claude-haiku-5-55:low", false],
  ]);
});
