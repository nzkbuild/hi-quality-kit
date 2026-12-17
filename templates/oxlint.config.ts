// Kit-managed: oxlint.config.ts, oxlint.kit.ts, oxlint.presets.ts, oxlint.project.ts and oxfmt.config.ts are pinned in
// .omp/kit-lock.json. The guard refuses edits and the gate ratchet needs an owner row for any change; init-project.ts
// replaces them. The gates job never runs this file. Project tuning lives in oxlint.project.json, which the ratchet compares as data.
import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";

import { kitOverrides, kitRules } from "./oxlint.kit.ts";
import { presetFor } from "./oxlint.presets.ts";
import projectJson from "./oxlint.project.json" with { type: "json" };
import { checkedProject, refuseClashes } from "./oxlint.project.ts";

/** Folders that hold build output or reference material, never the project's own code. */
export const BUILD_OUTPUT = [
  "**/.next/**",
  "**/dist/**",
  "**/out/**",
  "**/build/**",
  "**/coverage/**",
  "design/**",
];

const project = checkedProject(projectJson);
const frameworks = project.frameworks.map((name) => {
  const preset = presetFor(name);
  if (preset === undefined) {
    throw new Error(`oxlint.project.json: unknown framework "${name}"`);
  }
  return preset;
});
const extended = [core, ...frameworks];
// A project rule may only add a rule the presets and the kit do not set: it can never replace their options or level.
refuseClashes(project, [
  ...extended,
  { rules: kitRules, overrides: kitOverrides },
]);

export default defineConfig({
  env: core.env,
  extends: extended,
  // Not core's ignore list: it skips build/, generated/, *.gen.* and more, which the old template linted.
  // Build output and design/ (reference mockups) are never the project's own code.
  ignorePatterns: [
    "**/routeTree.gen.ts",
    ...BUILD_OUTPUT,
    ...project.ignorePatterns,
  ],
  plugins: [
    "eslint",
    "typescript",
    "unicorn",
    "oxc",
    "import",
    "react",
    "jsx-a11y",
    "promise",
    "jest",
    "node",
  ],
  jsPlugins: [
    "@nkzw/eslint-plugin",
    { name: "quality", specifier: "@nkzw/oxlint-config/quality/index.js" },
    "eslint-plugin-no-only-tests",
    ...project.jsPlugins,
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
  overrides: [...kitOverrides, ...project.overrides],
  rules: { ...kitRules, ...project.rules },
});
