import { defineConfig } from "oxfmt";
import ultracite from "ultracite/oxfmt";

export default defineConfig({
  ...ultracite,
  // Not the preset's ignore list: it skips generated and build folders the old template checked.
  ignorePatterns: [
    ".agents/",
    ".claude/",
    "docs/",
    "*.md",
    "bun.lock",
    "**/routeTree.gen.ts",
  ],
});
