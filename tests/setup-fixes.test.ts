import { afterAll, expect, test } from "bun:test";
import {
  cpSync,
  mkdirSync,
  symlinkSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { z } from "zod";

import {
  COVERAGE_SCRIPT,
  GATE_FILES,
  ignoreNextOutput,
  sourceRoots,
} from "../scripts/init-config";
import { adoptProjectKnip, mergeKnip } from "../scripts/knip-merge";
import { versions } from "../scripts/lib";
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

test("knip merge keeps the project's entry/project/workspaces and leaves loosening keys behind", () => {
  const kit = {
    workspaces: { ".": { entry: ["a"], project: ["p"] } },
    ignoreBinaries: ["gitleaks"],
  };
  const project = {
    entry: ["top.ts"],
    workspaces: {
      ".": { entry: ["a", "e2e/*.ts"], ignore: ["x"] },
      "apps/*": { entry: ["x"] },
    },
    ignoreDependencies: ["foo"],
    exclude: ["exports"],
    rules: { files: "off" },
  };
  expect(mergeKnip(kit, project)).toEqual({
    merged: {
      workspaces: {
        ".": { entry: ["a", "top.ts", "e2e/*.ts"], project: ["p"] },
        "apps/*": { entry: ["x"] },
      },
      ignoreBinaries: ["gitleaks"],
    },
    left: ["ignoreDependencies", "exclude", "rules", `workspaces["."].ignore`],
  });
});

test("adoptProjectKnip writes the merged file, warns per key left, is idempotent, reports unreadable input", () => {
  const dir = tree({});
  const dest = nodePath.join(dir, "knip.json");
  const kitFile = nodePath.join(templates, "knip.json");
  const mine = JSON.stringify({
    workspaces: { ".": { entry: ["e2e/*.ts"] } },
    exclude: ["exports"],
    rules: { files: "off" },
  });
  cpSync(kitFile, dest);
  const out = adoptProjectKnip(mine, kitFile, dest);
  expect(out.filter((line) => line.startsWith("WARN")).length).toBe(2);
  expect(out.join("\n")).toContain('"exclude" left in knip.json.bak');
  const first = readFileSync(dest, "utf-8");
  expect(first).toContain("e2e/*.ts");
  expect(first).toContain(".omp/scripts/*.ts");
  expect(first).not.toContain("exclude");
  expect(first).not.toContain("rules");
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

test("init with a failing fresh-clone build warns, finishes every step, exits 1; a re-run keeps knip.json.bak and the project's entry", () => {
  const dir = tree({
    "package.json": '{"name":"x","scripts":{"build":"exit 1"}}',
    "app/page.tsx": "export {};\n",
    "knip.json": JSON.stringify({
      workspaces: { ".": { entry: ["e2e/*.ts"] } },
    }),
  });
  Bun.spawnSync(["git", "init", "-q"], { cwd: dir });
  const first = initOutput(dir);
  expect(first.out).toContain("WARN clone:");
  expect(first.out).toContain("Next: an existing tsconfig.json");
  expect(first.code).toBe(1);
  const original = JSON.stringify({
    workspaces: { ".": { entry: ["e2e/*.ts"] } },
  });
  expect(readFileSync(nodePath.join(dir, "knip.json.bak"), "utf-8")).toBe(
    original
  );
  expect(readFileSync(nodePath.join(dir, "knip.json"), "utf-8")).toContain(
    "e2e/*.ts"
  );
  initOutput(dir);
  expect(readFileSync(nodePath.join(dir, "knip.json.bak"), "utf-8")).toBe(
    original
  );
  expect(readFileSync(nodePath.join(dir, "knip.json"), "utf-8")).toContain(
    "e2e/*.ts"
  );
}, 180_000);

test("init formats knip.json (it is written, so a re-run keeps oxfmt --check green)", () => {
  expect(WRITTEN).toContain("knip.json");
});

test("a re-run keeps the committed non-scope keys, warns about nothing, and drops $schema noise", () => {
  const dir = tree({});
  const dest = nodePath.join(dir, "knip.json");
  const kitFile = nodePath.join(templates, "knip.json");
  const kit = z
    .looseObject({ ignoreDependencies: z.array(z.string()) })
    .parse(JSON.parse(readFileSync(kitFile, "utf-8")));
  const approved = {
    ...kit,
    ignoreDependencies: [...kit.ignoreDependencies, "approved-dep"],
  };
  cpSync(kitFile, dest);
  const out = adoptProjectKnip(JSON.stringify(approved), kitFile, dest, true);
  expect(out.filter((line) => line.startsWith("WARN"))).toEqual([]);
  expect(readFileSync(dest, "utf-8")).toContain("approved-dep");
  // First run: a value equal to the kit's and $schema are not left behind; a real extra is.
  cpSync(kitFile, dest);
  const first = adoptProjectKnip(JSON.stringify(approved), kitFile, dest);
  expect(first.filter((line) => line.startsWith("WARN"))).toHaveLength(1);
  expect(first.join("\n")).toContain('"ignoreDependencies"');
  expect(first.join("\n")).not.toContain("$schema");
});

test("knip, run for real after the merge, counts the project's top-level entry and reports the orphan", () => {
  const dir = tree({
    "package.json": '{"name":"p","private":true,"type":"module"}',
    "src/main.ts": 'import { a } from "./a";\nexport const m = a;\n',
    "src/a.ts": "export const a = 1;\n",
    "src/orphan.ts": "export const o = 1;\n",
  });
  symlinkSync(
    nodePath.join(root, "node_modules"),
    nodePath.join(dir, "node_modules")
  );
  const dest = nodePath.join(dir, "knip.json");
  const kitFile = nodePath.join(templates, "knip.json");
  cpSync(kitFile, dest);
  adoptProjectKnip(
    JSON.stringify({ entry: ["src/main.ts"], project: ["src/**/*.ts"] }),
    kitFile,
    dest
  );
  const run = Bun.spawnSync(
    ["bun", "x", `knip@${versions.devDependencies["knip"]}`],
    {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
    }
  );
  const text = `${run.stdout.toString()}${run.stderr.toString()}`;
  expect(text).toContain("src/orphan.ts");
  expect(text).not.toContain("src/a.ts");
  expect(text).not.toContain("src/main.ts");
});
