import { defineConfig } from "oxfmt";
import ultracite from "ultracite/oxfmt";

export default defineConfig({
  ...ultracite,
  ignorePatterns: [
    ...ultracite.ignorePatterns,
    ".agents/",
    ".claude/",
    "docs/",
    "*.md",
    "bun.lock",
    "**/routeTree.gen.ts",
  ],
});
