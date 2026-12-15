import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";

import { kitRules } from "./oxlint.kit.ts";

export default defineConfig({
  env: core.env,
  extends: [core],
  ignorePatterns: core.ignorePatterns,
  plugins: [
    "eslint",
    "typescript",
    "unicorn",
    "oxc",
    "import",
    "react",
    "jsx-a11y",
    "promise",
    "vitest",
    "node",
  ],
  options: {
    typeAware: true,
    denyWarnings: true,
    reportUnusedDisableDirectives: "error",
  },
  categories: {
    correctness: "error",
    suspicious: "error",
    pedantic: "error",
    perf: "error",
  },
  overrides: [
    {
      files: ["**/*.test.ts", "**/*.test.tsx", "**/e2e/**"],
      rules: {
        "eslint/max-lines-per-function": "off",
        "eslint/max-lines": "off",
        "eslint/max-nested-callbacks": "off",
        "eslint/no-await-in-loop": "off",
        "typescript/no-non-null-assertion": "off",
        "typescript/no-unsafe-member-access": "off",
        "typescript/no-unsafe-assignment": "off",
        "eslint/no-empty-function": "off",
        "typescript/promise-function-async": "off",
      },
    },
    {
      files: [
        "*.config.{ts,mts,cts,js,mjs,cjs}",
        "**/*.config.{ts,mts,cts,js,mjs,cjs}",
        "**/routes/**",
      ],
      rules: { "import/no-default-export": "off" },
    },
    {
      files: [
        "**/env.ts",
        "**/env.*.ts",
        "*.config.{ts,mts,cts,js,mjs,cjs}",
        "**/*.config.{ts,mts,cts,js,mjs,cjs}",
        "**/scripts/**",
      ],
      rules: {
        "node/no-process-env": "off",
        "eslint/no-console": "off",
        "unicorn/no-process-exit": "off",
      },
    },
    {
      files: ["**/.omp/hooks/**", "extensions/**"],
      rules: { "import/no-default-export": "off" },
    },
    {
      files: [".dependency-cruiser.mjs"],
      rules: { "import/no-default-export": "off" },
    },
    {
      files: ["**/routes/**"],
      rules: { "react/only-export-components": "off" },
    },
  ],
  rules: kitRules,
});
