import { afterAll, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import {
  COVERAGE_SCRIPT,
  ignoreNextOutput,
  repeatsLint,
  sourceRoots,
} from "../scripts/init-config";
import { WRITTEN } from "../scripts/project-setup";
import { tree } from "./helpers";

const root = nodePath.join(import.meta.dir, "..");
const templates = nodePath.join(root, "templates");
const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a Next.js app/ or pages/ layout counts as a source root", () => {
  expect(sourceRoots(tree({ "app/page.tsx": "x" }))).toEqual(["app"]);
  expect(sourceRoots(tree({ "pages/index.tsx": "x" }))).toEqual(["pages"]);
  expect(sourceRoots(tree({ "src/a.ts": "x", "docs/a.md": "x" }))).toEqual([
    "src",
  ]);
});

test.each([
  [
    ["turbo run check-types", "tsc --noEmit", "vite build && tsc --noEmit"],
    true,
  ],
  [["tsc"], true],
  [["turbo run check-types", "tsc --noEmit", "vue-tsc --noEmit"], false],
  [["vite build && svelte-check"], false],
  [["tsc -p tsconfig.strict.json"], false],
])("check-types %j only repeats the lint type check: %p", (scripts, plain) => {
  expect(repeatsLint(scripts)).toBe(plain);
});

test("bun test skips Playwright specs under e2e/ with the template bunfig and the coverage script", () => {
  const dir = mkdtempSync(nodePath.join(tmpdir(), "hqk-bunfig-"));
  dirs.push(dir);
  mkdirSync(nodePath.join(dir, "e2e"));
  writeFileSync(
    nodePath.join(dir, "a.test.ts"),
    'import { test } from "bun:test";\ntest("a", () => undefined);\n'
  );
  writeFileSync(
    nodePath.join(dir, "e2e", "x.spec.ts"),
    'import { test } from "@playwright/test";\ntest("x", () => undefined);\n'
  );
  const bun = (args: string[]) =>
    Bun.spawnSync(["bun", "test", ...args], { cwd: dir, stderr: "pipe" });
  expect(bun([]).exitCode).not.toBe(0);
  cpSync(
    nodePath.join(templates, "bunfig.toml"),
    nodePath.join(dir, "bunfig.toml")
  );
  expect(bun([]).exitCode).toBe(0);
  rmSync(nodePath.join(dir, "bunfig.toml"));
  const flags =
    COVERAGE_SCRIPT.split(" && ")[0]?.replace("bun test ", "") ?? "";
  expect(
    Bun.spawnSync(["sh", "-c", `bun test ${flags}`], {
      cwd: dir,
      stderr: "pipe",
    }).exitCode
  ).toBe(0);
});

test("a Next.js project gets .next/ and out/ in its .gitignore, once", () => {
  const dir = tree({
    "next.config.ts": "x",
    ".gitignore": "node_modules/\n.next\n",
  });
  expect(ignoreNextOutput(dir)).toEqual([
    "ignore /out/ (Next.js build output) in .gitignore",
  ]);
  expect(ignoreNextOutput(dir)).toEqual([]);
  expect(ignoreNextOutput(tree({ "src/a.ts": "x" }))).toEqual([]);
});

const initOutput = (dir: string): { code: number; out: string } => {
  const proc = Bun.spawnSync(
    ["bun", nodePath.join(root, "scripts", "init-project.ts"), dir],
    { stdout: "pipe", stderr: "pipe" }
  );
  return {
    code: proc.exitCode,
    out: `${proc.stdout.toString()}${proc.stderr.toString()}`,
  };
};

test("init with a failing fresh-clone build warns, finishes every step and the Next hint, and exits 1", () => {
  const dir = tree({
    "package.json": '{"name":"x","scripts":{"build":"exit 1"}}',
    "app/page.tsx": "export {};\n",
  });
  Bun.spawnSync(["git", "init", "-q"], { cwd: dir });
  const first = initOutput(dir);
  expect(first.out).toContain("WARN clone:");
  expect(first.out).toContain("Next: an existing tsconfig.json");
  expect(first.code).toBe(1);
}, 180_000);

test("init formats knip.json (it is written, so a re-run keeps oxfmt --check green)", () => {
  expect(WRITTEN).toContain("knip.json");
});
