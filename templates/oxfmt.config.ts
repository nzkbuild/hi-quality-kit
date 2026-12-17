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
    // gate reports copied from tools (Lighthouse JSON, axe output) as they were produced
    "evidence/",
    "bun.lock",
    "**/routeTree.gen.ts",
  ],
});
