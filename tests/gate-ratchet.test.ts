import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  lockMismatches,
  loosenings as ratchet,
  agentApproved,
  allowsAdded,
  gateFiles,
  ownerApproved,
  jsPlugins,
  symlinkedGates,
  treeClean,
} from "../templates/.omp/scripts/gate-ratchet";
import type { Gate } from "../templates/.omp/scripts/gate-ratchet";
import type { Json } from "../templates/.omp/scripts/json";
import { severity } from "../templates/.omp/scripts/loosenings";

const noCategory = (): string | undefined => undefined;
const loosenings = (gate: Omit<Gate, "category" | "plugins">): string[] =>
  ratchet({ ...gate, category: noCategory, plugins: [] });

const json = (value: unknown): string => JSON.stringify(value, null, 2);
const oxlint = {
  categories: { correctness: "error", pedantic: "error" },
  rules: { "eslint/no-console": "error", "eslint/max-lines": ["error", { max: 400 }] },
  options: { typeAware: true, denyWarnings: true },
  ignorePatterns: ["dist"],
};
const ruleCategory = (rule: string): string | undefined =>
  ({ "eslint/max-depth": "pedantic", "eslint/no-empty-function": "restriction" })[rule];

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
  test("unchanged or stricter passes", () => {
    expect(gate(oxlint)).toEqual([]);
    expect(gate({ ...oxlint, rules: { ...oxlint.rules, "eslint/no-var": "error" } })).toEqual([]);
  });
  test.each([
    ["rule demoted", { ...oxlint, rules: { ...oxlint.rules, "eslint/no-console": "warn" } }],
    ["rule removed", { ...oxlint, rules: { "eslint/max-lines": ["error", { max: 400 }] } }],
    ["category off", { ...oxlint, categories: { correctness: "error", pedantic: "off" } }],
    ["option off", { ...oxlint, options: { typeAware: true, denyWarnings: false } }],
    ["ignore added", { ...oxlint, ignorePatterns: ["dist", "src/legacy"] }],
    ["a jsPlugin added", { ...oxlint, jsPlugins: ["./tools/x.mjs"] }],
    [
      "override relaxes",
      { ...oxlint, overrides: [{ files: ["src/**"], rules: { "eslint/no-console": "off" } }] },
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
        { files: tests, rules: { "eslint/max-lines": "off", "eslint/no-empty-function": "off" } },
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
      overrides: [{ files: tests, rules: { "eslint/max-lines": "off", ...rules } }],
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
      }),
    ).toEqual(["check step removed: knip"]);
    expect(
      loosenings({
        file: "package.json",
        base,
        now: json({ scripts: { check: "oxlint && knip && tsc --noEmit && x" } }),
      }),
    ).toEqual([]);
  });
  test("a strict compiler option turned off fails", () => {
    const base = json({ compilerOptions: { strict: true, noUnusedLocals: true } });
    const now = json({ compilerOptions: { strict: true } });
    expect(loosenings({ file: "tsconfig.base.json", base, now })).toEqual([
      "compilerOptions.noUnusedLocals turned off",
    ]);
  });
  test("a knip ignore entry added fails", () => {
    const base = json({ ignoreDependencies: ["@swc/core"], workspaces: { ".": { ignore: [] } } });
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
    expect(loosenings({ file: ".jscpd.json", base: json(config), now }).length).toBe(1);
  });
  test("a clone fingerprint added to the jscpd baseline fails; one removed passes", () => {
    const file = ".omp/jscpd-baseline.json";
    const base = json({ version: 1, fingerprints: { "1d6a83fe598b0d5e": 1 } });
    const grownBy = json({
      version: 1,
      fingerprints: { "1d6a83fe598b0d5e": 1, "9f00aa11bb22cc33": 1 },
    });
    expect(loosenings({ file, base, now: grownBy })).toEqual([
      "baseline fingerprints 9f00aa11bb22cc33 raised to 1",
    ]);
    expect(loosenings({ file, base, now: json({ version: 1, fingerprints: {} }) })).toEqual([]);
  });
  test("a removed hook command fails", () => {
    expect(
      loosenings({ file: "lefthook.yml", base: "  run: bun run check\n", now: "  run: echo ok\n" })
        .length,
    ).toBe(1);
  });
  const ci = '      - run: |\n          bun "$base/.omp/scripts/gate-ratchet.ts"\n';
  test.each([
    ["a run: | body line replaced", ci.replace(/bun .*$/mu, "true")],
    ["a step made conditional", `${ci}        if: github.actor == 'nobody'\n`],
    ["the trigger narrowed", `on:\n  pull_request:\n    branches: [none]\n${ci}`],
  ])("any workflow change fails: %s", (_name, now) => {
    expect(loosenings({ file: ".github/workflows/check.yml", base: ci, now })).toHaveLength(1);
  });
  test("any .gitleaks.toml change and a deleted gate file fail", () => {
    expect(loosenings({ file: ".gitleaks.toml", base: "a", now: "b" }).length).toBe(1);
    expect(loosenings({ file: "knip.json", base: "{}", now: undefined })).toEqual([
      "knip.json deleted",
    ]);
  });
  test("an .oxfmtrc.json change fails until a new owner row names it", () => {
    const decisions = "| # | Date | Decision | Options | Why | Who |";
    const unapproved = (now: string): string[] =>
      loosenings({
        file: ".oxfmtrc.json",
        base: "{}",
        now: '{ "ignorePatterns": ["src"] }',
      }).filter(() => !ownerApproved(decisions, now, ".oxfmtrc.json"));
    expect(unapproved(decisions).length).toBe(1);
    expect(
      unapproved(`${decisions}\n| D3 | 2026-12-13 | .oxfmtrc.json: ignore src | - | x | owner |`),
    ).toEqual([]);
  });
  test("a workflow deleted since the base fails without an owner row", () => {
    const file = ".github/workflows/check.yml";
    const files = gateFiles([file, "apps/web/package.json", "apps/web/src/a.ts", ""]);
    expect(files).toContain(file);
    expect(files).toContain("apps/web/package.json");
    expect(files).not.toContain("apps/web/src/a.ts");
    const decisions = "| # | Date | Decision | Options | Why | Who |";
    expect(
      loosenings({ file, base: "on: push\n", now: undefined }).filter(
        () => !ownerApproved(decisions, decisions, file),
      ),
    ).toEqual([`${file} deleted`]);
  });
  test(".omp/config.yml: a skills change passes, any other change fails", () => {
    const base = "lsp:\n  diagnosticsOnEdit: true\n";
    const listed = `${base}skills:\n  manualSkills:\n    - a\n`;
    expect(loosenings({ file: ".omp/config.yml", base, now: listed })).toEqual([]);
    expect(
      loosenings({
        file: ".omp/config.yml",
        base: listed,
        now: `${listed}  customDirectories:\n    - ../skills\n`,
      }),
    ).toHaveLength(1);
    expect(
      loosenings({ file: ".omp/config.yml", base, now: "lsp:\n  diagnosticsOnEdit: false\n" }),
    ).toHaveLength(1);
  });
  const scripts = { check: "bun run check-types && oxlint", "check-types": "tsc", build: "vite" };
  test.each([
    ["coverage", { coverage: "true" }],
    ["a script the check step runs", { "check-types": "true" }],
    ["build", { build: "true" }],
    ["a lifecycle script", { postinstall: "echo x >> $GITHUB_ENV" }],
  ])("a changed CI script fails: %s", (_name, now) => {
    const before = { ...scripts, coverage: "vitest run --coverage.enabled" };
    const base = json({ scripts: before });
    expect(
      loosenings({ file: "package.json", base, now: json({ scripts: { ...before, ...now } }) }),
    ).toHaveLength(1);
  });
  test.each([
    ["trustedDependencies", { trustedDependencies: ["x"] }],
    ["patchedDependencies", { patchedDependencies: { "typescript@7.0.2": "p.patch" } }],
    ["overrides", { overrides: { oxlint: "file:./o" } }],
    ["workspaces", { workspaces: ["tools/*"] }],
    ["a checker spec", { devDependencies: { typescript: "file:./fake-ts", zod: "4" } }],
    ["a scoped checker spec", { devDependencies: { typescript: "7.0.2", "@vitest/x": "2" } }],
  ])("package.json: a changed %s fails", (_name, change) => {
    const base = { devDependencies: { typescript: "7.0.2", zod: "4" } };
    const now = json({ ...base, ...change });
    expect(loosenings({ file: "package.json", base: json(base), now })).toHaveLength(1);
  });
  test("a package the base oxlint config loads as a jsPlugin is a checker", () => {
    const config = readFileSync(join(import.meta.dir, "../templates/.oxlintrc.json"), "utf8");
    const { packages: plugins } = jsPlugins(config);
    expect(plugins).toContain("@nkzw/oxlint-config");
    const base = json({ devDependencies: { "@nkzw/oxlint-config": "4.1.1", zod: "4" } });
    const now = json({ devDependencies: { "@nkzw/oxlint-config": "file:./fake", zod: "4" } });
    const gate = { file: "package.json", base, now, category: noCategory };
    expect(ratchet({ ...gate, plugins })).toHaveLength(1);
    expect(ratchet({ ...gate, plugins: [] })).toEqual([]);
  });
  test("a local jsPlugin file the base config names is a gate file; any change fails", () => {
    const config = json({ jsPlugins: ["./tools/x.mjs", { name: "q", specifier: "lint/q.js" }] });
    expect(jsPlugins(config)).toEqual({ packages: ["lint"], files: ["tools/x.mjs"] });
    expect(loosenings({ file: "tools/x.mjs", base: "a", now: "b" })).toHaveLength(1);
  });
  test("any .dependency-cruiser.mjs change fails (it is executable)", () => {
    const base = "export default { forbidden: [] };\n";
    const now = `import "./run.mjs";\n${base}`;
    expect(loosenings({ file: ".dependency-cruiser.mjs", base, now })).toEqual([
      ".dependency-cruiser.mjs changed (direction cannot be checked)",
    ]);
  });
  test("bun.lock: a checker entry changed fails; another package passes", () => {
    expect(gateFiles([])).toContain("bun.lock");
    const base = bunLock("sha512-a", "sha512-z");
    expect(loosenings({ file: "bun.lock", base, now: bunLock("sha512-b", "sha512-z") })).toEqual([
      'checker package typescript changed in the lockfile: ["typescript@7.0.2","",{},"sha512-b"]',
    ]);
    expect(loosenings({ file: "bun.lock", base, now: bunLock("sha512-a", "sha512-y") })).toEqual(
      [],
    );
  });
  test.each([
    ["extends removed", { extends: undefined }],
    ["a strict option set false", { compilerOptions: { strict: false } }],
    ["exclude grown", { exclude: ["src"] }],
    ["include shrunk", { include: [] }],
  ])("tsconfig: %s fails", (_name, now) => {
    const config = { extends: "./b.json", include: ["src"] };
    const base = json(config);
    expect(
      loosenings({ file: "tsconfig.json", base, now: json({ ...config, ...now }) }),
    ).toHaveLength(1);
  });
  test("an oxlint plugin removed fails", () => {
    const base = { ...oxlint, plugins: ["typescript", "unicorn"] };
    expect(
      loosenings({
        file: ".oxlintrc.json",
        base: json(base),
        now: json({ ...base, plugins: ["typescript"] }),
      }),
    ).toHaveLength(1);
  });
  test.each(["vitest.config.ts", "vite.config.ts"])(
    "a coverage exclude added in %s fails",
    (file) => {
      expect(gateFiles([])).toContain(file);
      const base = "export default { test: { coverage: { exclude: [] } } };\n";
      const now = 'export default { test: { coverage: { exclude: ["src/**"] } } };\n';
      expect(loosenings({ file, base, now })).toHaveLength(1);
    },
  );
  test.each([
    ["project narrowed", { project: ["src/app/**/*.ts"] }],
    ["a rule turned off", { rules: { files: "off" } }],
    ["exclude grown", { exclude: ["files"] }],
  ])("knip: %s fails", (_name, now) => {
    const config = { project: ["src/**/*.ts"], rules: { files: "error" } };
    expect(
      loosenings({ file: "knip.json", base: json(config), now: json({ ...config, ...now }) }),
    ).toHaveLength(1);
  });
  test("a lefthook skip added fails", () => {
    const base = "pre-commit:\n  jobs:\n    - name: gitleaks\n      run: gitleaks git\n";
    const now = `${base}      skip: true\n`;
    expect(loosenings({ file: "lefthook.yml", base, now })).toHaveLength(1);
  });
  test.each([
    ".gitleaksignore",
    "vitest.config.ts",
    "vite.config.ts",
    ".gitattributes",
    "src/.gitattributes",
    "bunfig.toml",
    ".env",
    "apps/web/.env.local",
    "src/.oxlintrc.json",
  ])("a gate file the PR creates fails: %s", (file) => {
    const files = gateFiles([file, "src/a.ts", ".env.example"]);
    expect(files).toContain(file);
    expect(files).not.toContain("src/a.ts");
    expect(files).not.toContain(".env.example");
    expect(loosenings({ file, base: undefined, now: "x" })).toEqual([
      `${file} created (direction cannot be checked)`,
    ]);
  });
  test("a new package.json is judged against an empty one", () => {
    const file = "apps/web/package.json";
    expect(loosenings({ file, base: undefined, now: json({ scripts: { dev: "vite" } }) })).toEqual(
      [],
    );
    const now = json({ scripts: { postinstall: "x" } });
    expect(loosenings({ file, base: undefined, now })).toHaveLength(1);
  });
});

describe("ownerApproved", () => {
  const base = "| # | Date | Decision | Options | Why | Who |\n|---|---|---|---|---|---|";
  test("a new row naming the file with Who = owner approves", () => {
    expect(
      ownerApproved(
        base,
        `${base}\n| D3 | 2026-12-06 | knip.json: ignore src/gen | - | generated | owner |`,
        "knip.json",
      ),
    ).toBe(true);
  });
  test("agent as Who, or another file, does not", () => {
    expect(
      ownerApproved(
        base,
        `${base}\n| D3 | 2026-12-06 | knip.json: ignore | - | x | agent |`,
        "knip.json",
      ),
    ).toBe(false);
    expect(
      ownerApproved(
        base,
        `${base}\n| D3 | 2026-12-06 | lefthook.yml | - | x | owner |`,
        "knip.json",
      ),
    ).toBe(false);
  });
});

describe("agentApproved", () => {
  const base = "| # | Date | Decision | Options | Why | Who |\n|---|---|---|---|---|---|";
  test("a new row naming the file approves, any Who", () => {
    expect(
      agentApproved(
        base,
        `${base}\n| D9 | 2026-12-07 | kit 1.9.0 | upgrade | agent |`,
        "kit-lock.json",
      ),
    ).toBe(false);
    expect(
      agentApproved(
        base,
        `${base}\n| D9 | 2026-12-07 | kit 1.9.0 kit-lock.json | recorded upgrade | agent |`,
        "kit-lock.json",
      ),
    ).toBe(true);
    expect(
      agentApproved(
        base,
        `${base}\n| D9 | 2026-12-07 | kit 1.9.0 kit-lock.json | recorded upgrade | owner |`,
        "kit-lock.json",
      ),
    ).toBe(true);
  });
});

const sum = (text: string): string => createHash("sha256").update(text).digest("hex");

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

const SCRIPT = join(import.meta.dir, "../templates/.omp/scripts/gate-ratchet.ts");

const baseRepo = (): string => {
  const root = mkdtempSync(join(tmpdir(), "hqk-ratchet-base-"));
  const git = (args: string[]): void => {
    const proc = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], {
      cwd: root,
      stdout: "pipe",
      stderr: "pipe",
    });
    if (proc.exitCode !== 0) {
      throw new Error(proc.stderr.toString());
    }
  };
  git(["init", "-q", "-b", "main"]);
  writeFileSync(join(root, "a.ts"), "base\n");
  git(["add", "."]);
  git(["commit", "-qm", "base"]);
  return root;
};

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
      `gate-ratchet: cannot resolve base ${ref}; fetch it (actions/checkout fetch-depth: 0) and run again.`,
    );
  });
  test("a base ref that resolves still runs", () => {
    const proc = runScript({ GATE_BASE: "HEAD" });
    expect(proc.exitCode).toBe(0);
    expect(proc.stderr.toString()).toBe("");
  });
});

test("the tree counts as clean when a commit through another index left the real index stale", () => {
  const root = mkdtempSync(join(tmpdir(), "hqk-ratchet-index-"));
  const git = (args: string[], env = Bun.env): string | undefined => {
    const proc = Bun.spawnSync(["git", ...args], {
      cwd: root,
      env,
      stdout: "pipe",
      stderr: "pipe",
    });
    return proc.exitCode === 0 ? proc.stdout.toString() : undefined;
  };
  const identity = ["-c", "user.name=t", "-c", "user.email=t@t"];
  expect(git(["init", "-q", "-b", "main"])).toBe("");
  writeFileSync(join(root, "a.ts"), "base\n");
  git([...identity, "add", "."]);
  git([...identity, "commit", "-qm", "base"]);
  writeFileSync(join(root, "a.ts"), "next\n");
  const index = join(root, ".git", "other-index");
  cpSync(join(root, ".git", "index"), index);
  const env = { ...Bun.env, GIT_INDEX_FILE: index };
  git(["add", "a.ts"], env);
  git([...identity, "commit", "-qm", "next"], env);
  expect(git(["status", "--porcelain"])?.trim()).not.toBe("");
  expect(treeClean(git)).toBe(true);
});

const repoGit =
  (root: string) =>
  (args: string[]): string | undefined => {
    const proc = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], {
      cwd: root,
      stdout: "pipe",
    });
    return proc.exitCode === 0 ? proc.stdout.toString() : undefined;
  };

test("allowsAdded sees an allow comment past `* -diff`, skipping only lock-pinned files", () => {
  const root = baseRepo();
  const git = repoGit(root);
  const allow = ["gitleaks", "allow"].join(":");
  writeFileSync(join(root, "n.txt"), `++ AKIA ${allow}\n`);
  mkdirSync(join(root, ".omp", "scripts"), { recursive: true });
  writeFileSync(join(root, ".gitattributes"), "* -diff\n");
  writeFileSync(join(root, "a.ts"), `base\nconst key = "x"; // ${allow}\n`);
  writeFileSync(join(root, ".omp", "notes.md"), `token # ${allow}\n`);
  writeFileSync(join(root, ".omp", "scripts", "kit.ts"), `// ${allow}\n`);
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
  const git = repoGit(root);
  const renames = (): string =>
    Bun.spawnSync(
      [
        process.execPath,
        "-e",
        `import { gitRenames } from ${JSON.stringify(SCRIPT)}; console.log(JSON.stringify([gitRenames("HEAD^", "HEAD"), gitRenames("HEAD")]));`,
      ],
      { cwd: root, stdout: "pipe" },
    )
      .stdout.toString()
      .trim();
  writeFileSync(join(root, "b.ts"), "next\n");
  git(["add", "."]);
  git(["commit", "-qm", "b"]);
  git(["mv", "a.ts", "c.ts"]);
  expect(renames()).toBe(JSON.stringify([[], [["a.ts", "c.ts"]]]));
  git(["commit", "-qm", "move"]);
  expect(renames()).toBe(JSON.stringify([[["a.ts", "c.ts"]], []]));
});

test("a gate file committed as a symlink fails", () => {
  const root = baseRepo();
  const git = repoGit(root);
  symlinkSync("node_modules/x/b.toml", join(root, "bunfig.toml"));
  git(["add", "."]);
  expect(symlinkedGates(git(["ls-files", "-s"]) ?? "")).toEqual([
    "bunfig.toml: a symlink; gate files must be regular files",
  ]);
});

test("oxlint --rules never loads the PR's config or its jsPlugins", () => {
  const pr = mkdtempSync(join(tmpdir(), "hqk-ratchet-pr-"));
  writeFileSync(join(pr, ".oxlintrc.json"), json({ jsPlugins: ["./p.mjs"] }));
  writeFileSync(
    join(pr, "p.mjs"),
    'import { writeFileSync } from "node:fs";\nwriteFileSync(new URL("./marker", import.meta.url), "x");\nexport default { meta: { name: "p" }, rules: {} };\n',
  );
  const bin = join(import.meta.dir, "../node_modules/.bin/oxlint");
  const call = `import { ruleCategory } from ${JSON.stringify(SCRIPT)}; console.log(ruleCategory(${JSON.stringify(bin)})("eslint/no-console"));`;
  const proc = Bun.spawnSync([process.execPath, "-e", call], { cwd: pr, stdout: "pipe" });
  expect(proc.stdout.toString().trim()).not.toBe("");
  expect(existsSync(join(pr, "marker"))).toBe(false);
});
