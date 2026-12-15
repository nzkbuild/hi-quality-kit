import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import nodePath from "node:path";

import {
  lockMismatches,
  loosenings as ratchet,
  agentApproved,
  allowsAdded,
  gateFiles,
  ownerApproved,
  jsPlugins,
  kitChange,
  symlinkedGates,
} from "../templates/.omp/scripts/gate-ratchet";
import type { Gate } from "../templates/.omp/scripts/gate-ratchet";
import type { Json } from "../templates/.omp/scripts/json";
import { severity } from "../templates/.omp/scripts/loosen-util";
import { treeClean } from "../templates/.omp/scripts/ratchet-git";
import { gitRepo, gitSync, tree } from "./helpers";

const noCategory = (): string | undefined => undefined;
const loosenings = (gate: Omit<Gate, "category" | "plugins">): string[] =>
  ratchet({ ...gate, category: noCategory, plugins: [] });

const json = (value: unknown): string => JSON.stringify(value, null, 2);
const oxlint = {
  categories: { correctness: "error", pedantic: "error" },
  rules: {
    "eslint/no-console": "error",
    "eslint/max-lines": ["error", { max: 400 }],
  },
  options: { typeAware: true, denyWarnings: true },
  ignorePatterns: ["dist"],
};
const ruleCategory = (rule: string): string | undefined =>
  ({
    "eslint/max-depth": "pedantic",
    "eslint/no-console": "restriction",
    "eslint/no-empty-function": "restriction",
  })[rule];

const bunLock = (ts: string, zod: string): string =>
  `{ "packages": { "typescript": ["typescript@7.0.2", "", {}, "${ts}"], "zod": ["zod@4", "", {}, "${zod}"], }, }`;

describe("severity", () => {
  const cases: Array<[Json, number]> = [
    ["error", 2],
    ["warn", 1],
    ["off", 0],
    [2, 2],
    [["error", { max: 1 }], 2],
  ];
  test.each(cases)("%p -> %p", (value, want) => {
    expect(severity(value)).toBe(want);
  });
});

describe("loosenings: .oxlintrc.json", () => {
  const gate = (now: unknown) =>
    loosenings({ file: ".oxlintrc.json", base: json(oxlint), now: json(now) });
  test.each([
    [
      "option off",
      { ...oxlint, options: { typeAware: true, denyWarnings: false } },
    ],
    ["ignore added", { ...oxlint, ignorePatterns: ["dist", "src/legacy"] }],
    ["a jsPlugin added", { ...oxlint, jsPlugins: ["./tools/x.mjs"] }],
    [
      "override relaxes",
      {
        ...oxlint,
        overrides: [
          { files: ["src/**"], rules: { "eslint/no-console": "off" } },
        ],
      },
    ],
  ])("%s fails", (_name, now) => {
    expect(gate(now).length).toBeGreaterThan(0);
  });
});

describe("loosenings: overrides judged per file and rule", () => {
  const tests = ["**/*.test.ts"];
  const base = {
    ...oxlint,
    overrides: [{ files: tests, rules: { "eslint/max-lines": "off" } }],
  };
  const gate = (now: unknown) =>
    ratchet({
      file: ".oxlintrc.json",
      base: json(base),
      now: json(now),
      category: ruleCategory,
      plugins: [],
    });
  test("a new rule turned on, then off for tests, is stricter than before", () => {
    const now = {
      ...base,
      rules: { ...base.rules, "eslint/no-empty-function": "error" },
      overrides: [
        {
          files: tests,
          rules: {
            "eslint/max-lines": "off",
            "eslint/no-empty-function": "off",
          },
        },
      ],
    };
    expect(gate(now)).toEqual([]);
  });
  test.each([
    ["a rule on at the base", { "eslint/no-console": "off" }],
    ["a rule its category had on", { "eslint/max-depth": "off" }],
  ])("relaxing %s in an override fails", (_name, rules) => {
    const now = {
      ...base,
      overrides: [
        { files: tests, rules: { "eslint/max-lines": "off", ...rules } },
      ],
    };
    expect(gate(now)).toHaveLength(1);
  });
});

describe("loosenings: other gate files", () => {
  test("a removed check step fails, an added one passes", () => {
    const base = json({ scripts: { check: "oxlint && knip && tsc --noEmit" } });
    expect(
      loosenings({
        file: "package.json",
        base,
        now: json({ scripts: { check: "oxlint && tsc --noEmit" } }),
      })
    ).toEqual(["check step removed: knip"]);
    expect(
      loosenings({
        file: "package.json",
        base,
        now: json({
          scripts: { check: "oxlint && knip && tsc --noEmit && x" },
        }),
      })
    ).toEqual([]);
  });
  test("a knip ignore entry added fails", () => {
    const base = json({
      ignoreDependencies: ["@swc/core"],
      workspaces: { ".": { ignore: [] } },
    });
    const now = json({
      ignoreDependencies: ["@swc/core"],
      workspaces: { ".": { ignore: ["src/old/**"] } },
    });
    expect(loosenings({ file: "knip.json", base, now }).length).toBe(1);
  });
  test.each([
    ["a clone size limit raised", { minTokens: 80 }],
    ["the threshold removed", { threshold: undefined }],
    ["the exit code changed", { exitCode: 0 }],
    ["a format dropped", { format: ["typescript"] }],
    ["an ignore glob added", { ignore: ["**/legacy/**"] }],
  ])("jscpd: %s fails", (_name, change) => {
    const config = {
      minTokens: 50,
      threshold: 0,
      exitCode: 1,
      format: ["typescript", "tsx"],
      ignore: [],
    };
    const now = json({ ...config, ...change });
    expect(
      loosenings({ file: ".jscpd.json", base: json(config), now }).length
    ).toBe(1);
  });
  test("a workflow deleted since the base fails without an owner row", () => {
    const file = ".github/workflows/check.yml";
    const files = gateFiles([
      file,
      "apps/web/package.json",
      "apps/web/src/a.ts",
      "",
    ]);
    expect(files).toContain(file);
    expect(files).toContain("apps/web/package.json");
    expect(files).not.toContain("apps/web/src/a.ts");
    const decisions = "| # | Date | Decision | Options | Why | Who |";
    expect(
      loosenings({ file, base: "on: push\n", now: undefined }).filter(
        () => !ownerApproved(decisions, decisions, file)
      )
    ).toEqual([`${file} deleted`]);
  });
  test(".omp/config.yml: a skills change passes, any other change fails", () => {
    const base = "lsp:\n  diagnosticsOnEdit: true\n";
    const listed = `${base}skills:\n  manualSkills:\n    - a\n`;
    expect(loosenings({ file: ".omp/config.yml", base, now: listed })).toEqual(
      []
    );
    expect(
      loosenings({
        file: ".omp/config.yml",
        base: listed,
        now: `${listed}  customDirectories:\n    - ../skills\n`,
      })
    ).toHaveLength(1);
    expect(
      loosenings({
        file: ".omp/config.yml",
        base,
        now: "lsp:\n  diagnosticsOnEdit: false\n",
      })
    ).toHaveLength(1);
  });
  const scripts = {
    check: "bun run check-types && oxlint",
    "check-types": "tsc",
    build: "vite",
  };
  test.each([
    ["coverage", { coverage: "true" }],
    ["a script the check step runs", { "check-types": "true" }],
    ["build", { build: "true" }],
    ["a lifecycle script", { postinstall: "echo x >> $GITHUB_ENV" }],
  ])("a changed CI script fails: %s", (_name, now) => {
    const before = { ...scripts, coverage: "bun test --coverage" };
    const base = json({ scripts: before });
    expect(
      loosenings({
        file: "package.json",
        base,
        now: json({ scripts: { ...before, ...now } }),
      })
    ).toHaveLength(1);
  });
  test.each([
    ["trustedDependencies", { trustedDependencies: ["x"] }],
    [
      "patchedDependencies",
      { patchedDependencies: { "typescript@7.0.2": "p.patch" } },
    ],
    ["overrides", { overrides: { oxlint: "file:./o" } }],
    ["workspaces", { workspaces: ["tools/*"] }],
    [
      "a checker spec",
      { devDependencies: { typescript: "file:./fake-ts", zod: "4" } },
    ],
    [
      "a scoped checker spec",
      { devDependencies: { typescript: "7.0.2", "@commitlint/x": "2" } },
    ],
  ])("package.json: a changed %s fails", (_name, change) => {
    const base = { devDependencies: { typescript: "7.0.2", zod: "4" } };
    const now = json({ ...base, ...change });
    expect(
      loosenings({ file: "package.json", base: json(base), now })
    ).toHaveLength(1);
  });
  test("a package the base oxlint config loads as a jsPlugin is a checker", () => {
    const { packages: plugins } = jsPlugins(
      json({ jsPlugins: ["@acme/lint/quality/index.js"] })
    );
    expect(plugins).toContain("@acme/lint");
    const base = json({
      devDependencies: { "@acme/lint": "4.1.1", zod: "4" },
    });
    const now = json({
      devDependencies: { "@acme/lint": "file:./fake", zod: "4" },
    });
    const gate = { file: "package.json", base, now, category: noCategory };
    expect(ratchet({ ...gate, plugins })).toHaveLength(1);
    expect(ratchet({ ...gate, plugins: [] })).toEqual([]);
  });
  test("a local jsPlugin file the base config names is a gate file; any change fails", () => {
    const config = json({
      jsPlugins: ["./tools/x.mjs", { name: "q", specifier: "lint/q.js" }],
    });
    expect(jsPlugins(config)).toEqual({
      packages: ["lint"],
      files: ["tools/x.mjs"],
    });
    expect(
      loosenings({ file: "tools/x.mjs", base: "a", now: "b" })
    ).toHaveLength(1);
  });
  test("bun.lock: a checker entry changed fails; another package passes", () => {
    expect(gateFiles([])).toContain("bun.lock");
    const base = bunLock("sha512-a", "sha512-z");
    expect(
      loosenings({
        file: "bun.lock",
        base,
        now: bunLock("sha512-b", "sha512-z"),
      })
    ).toEqual([
      'checker package typescript changed in the lockfile: ["typescript@7.0.2","",{},"sha512-b"]',
    ]);
    expect(
      loosenings({
        file: "bun.lock",
        base,
        now: bunLock("sha512-a", "sha512-y"),
      })
    ).toEqual([]);
  });
  test.each([
    ["extends removed", { extends: undefined }],
    ["exclude grown", { exclude: ["src"] }],
    ["include shrunk", { include: [] }],
  ])("tsconfig: %s fails", (_name, now) => {
    const config = { extends: "./b.json", include: ["src"] };
    const base = json(config);
    expect(
      loosenings({
        file: "tsconfig.json",
        base,
        now: json({ ...config, ...now }),
      })
    ).toHaveLength(1);
  });
  test.each([
    ["project narrowed", { project: ["src/app/**/*.ts"] }],
    ["exclude grown", { exclude: ["files"] }],
  ])("knip: %s fails", (_name, now) => {
    const config = { project: ["src/**/*.ts"], rules: { files: "error" } };
    expect(
      loosenings({
        file: "knip.json",
        base: json(config),
        now: json({ ...config, ...now }),
      })
    ).toHaveLength(1);
  });
  test.each([
    ".gitleaksignore",
    "vite.config.ts",
    ".gitattributes",
    "src/.gitattributes",
    "bunfig.toml",
    ".env",
    "apps/web/.env.local",
    "src/.oxlintrc.json",
  ])("%s is a gate file", (file) => {
    const files = gateFiles([file, "src/a.ts", ".env.example"]);
    expect(files).toContain(file);
    expect(files).not.toContain("src/a.ts");
    expect(files).not.toContain(".env.example");
  });
  test("a new package.json is judged against an empty one", () => {
    const file = "apps/web/package.json";
    expect(
      loosenings({
        file,
        base: undefined,
        now: json({ scripts: { dev: "vite" } }),
      })
    ).toEqual([]);
    const now = json({ scripts: { postinstall: "x" } });
    expect(loosenings({ file, base: undefined, now })).toHaveLength(1);
  });
});

describe("ownerApproved", () => {
  const base =
    "| # | Date | Decision | Options | Why | Who |\n|---|---|---|---|---|---|";
  test("a new row naming the file with Who = owner approves", () => {
    expect(
      ownerApproved(
        base,
        `${base}\n| D3 | 2026-12-06 | knip.json: ignore src/gen | - | generated | owner |`,
        "knip.json"
      )
    ).toBe(true);
  });
  test("agent as Who, or another file, does not", () => {
    expect(
      ownerApproved(
        base,
        `${base}\n| D3 | 2026-12-06 | knip.json: ignore | - | x | agent |`,
        "knip.json"
      )
    ).toBe(false);
    expect(
      ownerApproved(
        base,
        `${base}\n| D3 | 2026-12-06 | .githooks/pre-commit | - | x | owner |`,
        "knip.json"
      )
    ).toBe(false);
  });
});

describe("agentApproved", () => {
  const base =
    "| # | Date | Decision | Options | Why | Who |\n|---|---|---|---|---|---|";
  test("a new row naming the file approves, any Who", () => {
    expect(
      agentApproved(
        base,
        `${base}\n| D9 | 2026-12-07 | kit 1.9.0 | upgrade | agent |`,
        "kit-lock.json"
      )
    ).toBe(false);
    expect(
      agentApproved(
        base,
        `${base}\n| D9 | 2026-12-07 | kit 1.9.0 kit-lock.json | recorded upgrade | agent |`,
        "kit-lock.json"
      )
    ).toBe(true);
    expect(
      agentApproved(
        base,
        `${base}\n| D9 | 2026-12-07 | kit 1.9.0 kit-lock.json | recorded upgrade | owner |`,
        "kit-lock.json"
      )
    ).toBe(true);
  });
});

const sum = (text: string): string =>
  createHash("sha256").update(text).digest("hex");

describe("lockMismatches", () => {
  test("matching files pass; edited or missing files fail", () => {
    const lock = { files: { a: sum("A"), b: sum("B"), c: sum("C") } };
    const files: Record<string, string> = { a: "A", b: "B edited" };
    expect(lockMismatches(lock, (path) => files[path])).toEqual([
      "kit-managed b differs from .omp/kit-lock.json",
      "kit-managed c differs from .omp/kit-lock.json",
    ]);
  });
});

const SCRIPTS = nodePath.join(import.meta.dir, "../templates/.omp/scripts");
const SCRIPT = nodePath.join(
  import.meta.dir,
  "../templates/.omp/scripts/gate-ratchet.ts"
);

const baseRepo = (): string => gitRepo({ "a.ts": "base\n" });

const runScript = (set: Record<string, string>) => {
  const env: Record<string, string | undefined> = { ...Bun.env };
  delete env["GATE_BASE"];
  delete env["GITHUB_BASE_REF"];
  return Bun.spawnSync([process.execPath, SCRIPT], {
    cwd: baseRepo(),
    env: { ...env, ...set },
    stdout: "pipe",
    stderr: "pipe",
  });
};

describe("base ref", () => {
  test.each([
    [{ GITHUB_BASE_REF: "main" }, "origin/main"],
    [{ GATE_BASE: "origin/gone" }, "origin/gone"],
  ])("a set base ref that does not resolve fails closed: %p", (set, ref) => {
    const proc = runScript(set);
    expect(proc.exitCode).not.toBe(0);
    expect(proc.stderr.toString()).toContain(
      `gate-ratchet: cannot resolve base ${ref}; fetch it (actions/checkout fetch-depth: 0) and run again.`
    );
  });
  test("a base ref that resolves still runs", () => {
    const proc = runScript({ GATE_BASE: "HEAD" });
    expect(proc.exitCode).toBe(0);
    expect(proc.stderr.toString()).toBe("");
  });
});

test("the tree counts as clean when a commit through another index left the real index stale", () => {
  const root = baseRepo();
  const git = gitSync(root);
  writeFileSync(nodePath.join(root, "a.ts"), "next\n");
  const index = nodePath.join(root, ".git", "other-index");
  cpSync(nodePath.join(root, ".git", "index"), index);
  const other = gitSync(root, { ...Bun.env, GIT_INDEX_FILE: index });
  other(["add", "a.ts"]);
  other(["commit", "-qm", "next"]);
  expect(git(["status", "--porcelain"])?.trim()).not.toBe("");
  expect(treeClean(git)).toBe(true);
});

test("allowsAdded sees an allow comment past `* -diff`, skipping only lock-pinned files", () => {
  const root = baseRepo();
  const git = gitSync(root);
  const allow = ["gitleaks", "allow"].join(":");
  writeFileSync(nodePath.join(root, "n.txt"), `++ AKIA ${allow}\n`);
  mkdirSync(nodePath.join(root, ".omp", "scripts"), { recursive: true });
  writeFileSync(nodePath.join(root, ".gitattributes"), "* -diff\n");
  writeFileSync(
    nodePath.join(root, "a.ts"),
    `base\nconst key = "x"; // ${allow}\n`
  );
  writeFileSync(nodePath.join(root, ".omp", "notes.md"), `token # ${allow}\n`);
  writeFileSync(
    nodePath.join(root, ".omp", "scripts", "kit.ts"),
    `// ${allow}\n`
  );
  git(["add", "."]);
  git(["commit", "-qm", "allow"]);
  expect(allowsAdded(git, "HEAD^", [".omp/scripts/kit.ts"])).toEqual([
    `.omp/notes.md: ${allow} added: token # ${allow}`,
    `a.ts: ${allow} added: const key = "x"; // ${allow}`,
    `n.txt: ${allow} added: ++ AKIA ${allow}`,
  ]);
});

test("the ratchet's renames come from the commits it judges, not the working tree", () => {
  const root = baseRepo();
  const git = gitSync(root);
  const renames = (): string =>
    Bun.spawnSync(
      [
        process.execPath,
        "-e",
        `import { gitRenames } from ${JSON.stringify(nodePath.join(SCRIPTS, "ratchet-git.ts"))}; console.log(JSON.stringify([gitRenames("HEAD^", "HEAD"), gitRenames("HEAD")]));`,
      ],
      { cwd: root, stdout: "pipe" }
    )
      .stdout.toString()
      .trim();
  writeFileSync(nodePath.join(root, "b.ts"), "next\n");
  git(["add", "."]);
  git(["commit", "-qm", "b"]);
  git(["mv", "a.ts", "c.ts"]);
  expect(renames()).toBe(JSON.stringify([[], [["a.ts", "c.ts"]]]));
  git(["commit", "-qm", "move"]);
  expect(renames()).toBe(JSON.stringify([[["a.ts", "c.ts"]], []]));
});

test("a gate file committed as a symlink fails", () => {
  const root = baseRepo();
  const git = gitSync(root);
  symlinkSync("node_modules/x/b.toml", nodePath.join(root, "bunfig.toml"));
  git(["add", "."]);
  expect(symlinkedGates(git(["ls-files", "-s"]) ?? "")).toEqual([
    "bunfig.toml: a symlink; gate files must be regular files",
  ]);
});

test("oxlint --rules never loads the PR's config or its jsPlugins", () => {
  const pr = tree();
  writeFileSync(
    nodePath.join(pr, ".oxlintrc.json"),
    json({ jsPlugins: ["./p.mjs"] })
  );
  writeFileSync(
    nodePath.join(pr, "p.mjs"),
    'import { writeFileSync } from "node:fs";\nwriteFileSync(new URL("./marker", import.meta.url), "x");\nexport default { meta: { name: "p" }, rules: {} };\n'
  );
  const bin = nodePath.join(import.meta.dir, "../node_modules/.bin/oxlint");
  const call = `import { ruleCategory } from ${JSON.stringify(nodePath.join(SCRIPTS, "rule-category.ts"))}; console.log(ruleCategory(${JSON.stringify(bin)})("eslint/no-console"));`;
  const proc = Bun.spawnSync([process.execPath, "-e", call], {
    cwd: pr,
    stdout: "pipe",
  });
  expect(proc.stdout.toString().trim()).not.toBe("");
  expect(existsSync(nodePath.join(pr, "marker"))).toBe(false);
});

const sha = (text: string): string =>
  createHash("sha256").update(text).digest("hex");
const lockFor = (files: Record<string, string>): Json => ({
  files: {},
  added: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, sha(v)])),
  devDependencies: { jscpd: "4.0.5" },
});
const lock = (pkg: string): string =>
  `{ "packages": { "jscpd": ["${pkg}", "", {}, "sha"], }, }`;

describe("kit upgrade is not a loosening", () => {
  const kit = {
    files: [".jscpd.json", ".github/ci.yml"],
    devDependencies: { jscpd: "4.0.5" },
    added: {},
  };
  test("a created file a new kit-lock row covers passes; an uncovered one, and an edited one, fail", () => {
    for (const file of kit.files) {
      expect(loosenings({ file, base: undefined, now: "{}", kit })).toEqual([]);
    }
    expect(
      loosenings({ file: "other.yml", base: undefined, now: "x", kit })
    ).toHaveLength(1);
    expect(
      loosenings({ file: ".github/ci.yml", base: "a", now: "b", kit })
    ).toHaveLength(1);
    expect(
      loosenings({ file: ".jscpd.json", base: undefined, now: "{}" })
    ).toHaveLength(1);
  });
  test("a baseline absent at the base is raised, unless the lock's added hash matches it", () => {
    const now = json({ "a.ts": { dup: 1 } });
    const file = ".omp/jscpd-baseline.json";
    const hashed = { ...kit, added: { [file]: sha(now) } };
    expect(loosenings({ file, base: undefined, now })).toHaveLength(1);
    expect(loosenings({ file, base: undefined, now, kit })).toHaveLength(1);
    expect(loosenings({ file, base: undefined, now, kit: hashed })).toEqual([]);
    expect(
      loosenings({ file, base: json({ "a.ts": { dup: 0 } }), now, kit: hashed })
    ).toHaveLength(1);
  });
  test("a regrown jscpd baseline (hash differs from added) fails", () => {
    const file = ".omp/jscpd-baseline.json";
    const written = json({ "a.ts": { dup: 1 } });
    const regrown = json({ "a.ts": { dup: 9 } });
    const hashed = {
      ...kit,
      added: { [file]: sha(written), ".jscpd.json": sha("{}") },
    };
    expect(
      loosenings({ file, base: undefined, now: written, kit: hashed })
    ).toEqual([]);
    expect(
      loosenings({ file, base: undefined, now: regrown, kit: hashed })
    ).toHaveLength(1);
  });
  test("a hand-written .omp/baseline.json fails even when .oxlintrc.json is in added", () => {
    const file = ".omp/baseline.json";
    const written = json({ "a.ts": { "no-console": 1 } });
    const hashed = { ...kit, added: { ".oxlintrc.json": sha("{}") } };
    expect(
      loosenings({ file, base: undefined, now: written, kit: hashed })
    ).toHaveLength(1);
    const asInit = { ...kit, added: { [file]: sha(written) } };
    expect(
      loosenings({ file, base: undefined, now: written, kit: asInit })
    ).toEqual([]);
  });
  test("a new devDependency at the kit's pinned version passes; another version or a changed one fails", () => {
    const base = json({ devDependencies: { oxlint: "1.0.0" } });
    const add = (spec: string, from = base): string[] =>
      loosenings({
        file: "package.json",
        base: from,
        now: json({ devDependencies: { oxlint: "1.0.0", jscpd: spec } }),
        kit,
      });
    expect(add("4.0.5")).toEqual([]);
    expect(add("4.0.6")).toHaveLength(1);
    expect(
      add(
        "4.0.5",
        json({ devDependencies: { oxlint: "1.0.0", jscpd: "3.0.0" } })
      )
    ).toHaveLength(1);
    expect(
      loosenings({
        file: "package.json",
        base,
        now: json({ devDependencies: { oxlint: "1.0.1" } }),
        kit,
      })
    ).toHaveLength(1);
  });
  test("the lockfile entry for the pinned package passes", () => {
    expect(
      loosenings({
        file: "bun.lock",
        base: "{}",
        now: lock("jscpd@4.0.5"),
        kit,
      })
    ).toEqual([]);
    expect(
      loosenings({
        file: "bun.lock",
        base: "{}",
        now: lock("jscpd@9.9.9"),
        kit,
      })
    ).toHaveLength(1);
  });
  test("kitChange lists rows new in the lock and its pinned tools; same lock is no change", () => {
    const old = json({ files: { a: "1" } });
    const now = json({
      files: { a: "1", b: "2" },
      devDependencies: { jscpd: "4.0.5" },
    });
    expect(kitChange(old, now)).toEqual({
      files: ["b"],
      devDependencies: { jscpd: "4.0.5" },
      added: {},
    });
    expect(kitChange(old, old)).toBeUndefined();
  });
  describe("an init-created file recorded in the lock's added hashes", () => {
    const jscpd = json({ threshold: 0 });
    const workflow = "on: push\n";
    const baseline = json({ "a.ts": { dup: 1 } });
    const upgrade = (now: Record<string, string>, lockNow: Json) => {
      const lockText = json(lockNow);
      const change = kitChange(json({ files: {} }), lockText);
      return Object.entries(now).flatMap(([file, text]) =>
        loosenings({ file, base: undefined, now: text, kit: change })
      );
    };
    const created = {
      ".jscpd.json": jscpd,
      ".github/workflows/x.yml": workflow,
      ".omp/jscpd-baseline.json": baseline,
    };
    test("the owner's upgrade passes: new files as written, first baseline, pinned devDependency", () => {
      expect(upgrade(created, lockFor(created))).toEqual([]);
      const change = kitChange(json({ files: {} }), json(lockFor(created)));
      expect(
        loosenings({
          file: "package.json",
          base: json({ devDependencies: { oxlint: "1.0.0" } }),
          now: json({ devDependencies: { oxlint: "1.0.0", jscpd: "4.0.5" } }),
          kit: change,
        })
      ).toEqual([]);
    });
    test("a file edited after init fails", () => {
      const edited = { ...created, ".jscpd.json": json({ threshold: 100 }) };
      expect(upgrade(edited, lockFor(created))).toHaveLength(1);
    });
    test("an ordinary PR adding the same files, no lock change, fails", () => {
      for (const [file, now] of Object.entries(created)) {
        expect(loosenings({ file, base: undefined, now })).toHaveLength(1);
      }
    });
  });
});
