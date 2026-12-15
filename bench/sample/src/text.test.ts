import { expect, test } from "bun:test";

import { slugify } from "./text";

test("slugify lowercases and dashes a simple title", () => {
  expect(slugify("Hello World")).toBe("hello-world");
});
