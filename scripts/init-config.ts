import { appendFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import nodePath from "node:path";

/** Tests plus the line-coverage floor; CI runs it. Playwright specs under e2e/ are not bun tests. */
export const COVERAGE_SCRIPT =
  "bun test --pass-with-no-tests --path-ignore-patterns='e2e/**' --coverage --coverage-reporter=lcov --coverage-dir=coverage && bun .omp/scripts/coverage.ts";

/** The folders init lints and scans for clones: a single app has src/ (Next.js: app/ or pages/), a monorepo apps/ and packages/. */
export const sourceRoots = (root: string): string[] =>
  ["src", "apps", "packages", "app", "pages"].filter((dir) =>
    existsSync(nodePath.join(root, dir))
  );

const PLAIN_TYPE_STEP =
  /^(?:tsc(?: --noEmit)?|vite build|turbo (?:run )?check-types)$/u;

/** True when every `check-types` script only runs plain tsc or a build: `oxlint --type-check` reports the same errors, and CI builds. */
export const repeatsLint = (checkTypes: string[]): boolean =>
  checkTypes.every((script) =>
    script.split("&&").every((step) => PLAIN_TYPE_STEP.test(step.trim()))
  );

// Files the gates depend on: a scaffold's own copy would silently drop the kit's checks, so the kit's version
// wins and the old one is kept beside it as <name>.bak.
export const GATE_FILES: Record<string, true> = {
  "knip.json": true,
  ".dependency-cruiser.mjs": true,
  ".gitleaks.toml": true,
  ".jscpd.json": true,
};

/** A Next.js project (next.config.*) must git-ignore its build output, or the baseline scans .next/ and out/. */
export const ignoreNextOutput = (root: string): string[] => {
  const next = readdirSync(root).some((name) =>
    name.startsWith("next.config.")
  );
  if (!next) {
    return [];
  }
  const file = nodePath.join(root, ".gitignore");
  const lines = existsSync(file)
    ? readFileSync(file, "utf-8").split(/\r?\n/u)
    : [];
  const have = new Set(
    lines.map((line) => line.replace(/^\//u, "").replace(/\/$/u, ""))
  );
  const add = ["/.next/", "/out/"].filter((dir) => !have.has(dir.slice(1, -1)));
  if (add.length > 0) {
    appendFileSync(
      file,
      `${lines.length > 0 && lines.at(-1) !== "" ? "\n" : ""}${add.join("\n")}\n`
    );
  }
  return add.map((dir) => `ignore ${dir} (Next.js build output) in .gitignore`);
};
