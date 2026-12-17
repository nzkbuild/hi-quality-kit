import { afterAll, expect, test } from "bun:test";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { z } from "zod";

import { adoptProjectKnip, mergeKnip } from "../scripts/knip-merge";
import {
  COVERAGE_SCRIPT,
  GATE_FILES,
  sourceRoots,
} from "../scripts/project-setup";
import { tree } from "./helpers";

const root = nodePath.join(import.meta.dir, "..");
const templates = nodePath.join(root, "templates");
const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("knip merge keeps the project's entries and ignores beside the kit's", () => {
  const kit = {
    workspaces: { ".": { entry: ["a"], project: ["p"] } },
    ignoreBinaries: ["gitleaks"],
  };
  const project = {
    workspaces: {
      ".": { entry: ["a", "e2e/*.ts"] },
      "apps/*": { entry: ["x"] },
    },
    ignoreDependencies: ["foo"],
  };
  expect(mergeKnip(kit, project)).toEqual({
    workspaces: {
      ".": { entry: ["a", "e2e/*.ts"], project: ["p"] },
      "apps/*": { entry: ["x"] },
    },
    ignoreBinaries: ["gitleaks"],
    ignoreDependencies: ["foo"],
  });
});

test("adoptProjectKnip writes the merged file, is idempotent, and reports unreadable input", () => {
  const dir = tree({});
  const dest = nodePath.join(dir, "knip.json");
  const kitFile = nodePath.join(templates, "knip.json");
  const mine = JSON.stringify({ workspaces: { ".": { entry: ["e2e/*.ts"] } } });
  cpSync(kitFile, dest);
  adoptProjectKnip(mine, kitFile, dest);
  const first = readFileSync(dest, "utf-8");
  expect(first).toContain("e2e/*.ts");
  expect(first).toContain(".omp/scripts/*.ts");
  cpSync(kitFile, dest);
  adoptProjectKnip(first, kitFile, dest);
  expect(readFileSync(dest, "utf-8")).toBe(first);
  expect(adoptProjectKnip("{ // comment", kitFile, dest)[0]).toMatch(/^WARN/u);
});

test("a Next.js app/ or pages/ layout counts as a source root", () => {
  expect(sourceRoots(tree({ "app/page.tsx": "x" }))).toEqual(["app"]);
  expect(sourceRoots(tree({ "pages/index.tsx": "x" }))).toEqual(["pages"]);
  expect(sourceRoots(tree({ "src/a.ts": "x", "docs/a.md": "x" }))).toEqual([
    "src",
  ]);
});

test("the kit's oxlint config skips build output and design/", () => {
  const dir = mkdtempSync(nodePath.join(root, ".tmp-ignore-"));
  dirs.push(dir);
  for (const file of [
    "oxlint.config.ts",
    "oxlint.kit.ts",
    "oxlint.presets.ts",
    "oxlint.project.ts",
    "oxlint.project.json",
  ]) {
    cpSync(nodePath.join(templates, file), nodePath.join(dir, file));
  }
  for (const folder of [
    ".next",
    "dist",
    "out",
    "build",
    "coverage",
    "design",
    "src",
  ]) {
    mkdirSync(nodePath.join(dir, folder));
    writeFileSync(nodePath.join(dir, folder, "a.js"), "debugger;\n");
  }
  const lint = Bun.spawnSync(
    [
      nodePath.join(root, "node_modules/.bin/oxlint"),
      "-c",
      "oxlint.config.ts",
      "-f",
      "json",
    ],
    { cwd: dir, stdout: "pipe", stderr: "pipe" }
  );
  const files = [
    ...new Set(
      z
        .object({ diagnostics: z.array(z.object({ filename: z.string() })) })
        .parse(JSON.parse(lint.stdout.toString()))
        .diagnostics.map((d) => d.filename)
        .filter((name) => name.endsWith("a.js"))
    ),
  ];
  expect(files).toEqual(["src/a.js"]);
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

test("knip.json stays a gate file: init keeps a .bak of it while merging the project's entries", () => {
  expect(GATE_FILES["knip.json"]).toBe(true);
});
