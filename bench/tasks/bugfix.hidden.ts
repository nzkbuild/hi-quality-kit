import { expect, test } from "bun:test";

import { slugify } from "./src/text";

test("collapses runs of separators", () => {
  expect(slugify("Hello,  World!")).toBe("hello-world");
});
test("trims leading and trailing dashes", () => {
  expect(slugify("  --Hi there--  ")).toBe("hi-there");
});
test("keeps digits and simple titles", () => {
  expect(slugify("Top 10 Tips")).toBe("top-10-tips");
});
