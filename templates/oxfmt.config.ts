import { defineConfig } from "oxfmt";
import ultracite from "ultracite/oxfmt";

export default defineConfig({
  ...ultracite,
  // Not the preset's ignore list: it skips generated and build folders the old template checked.
  ignorePatterns: [
    ".agents/",
    ".claude/",
    ".next/",
    "dist/",
    "out/",
    "build/",
    "coverage/",
    "design/",
    "docs/",
    "*.md",
    "bun.lock",
    "**/routeTree.gen.ts",
  ],
});
