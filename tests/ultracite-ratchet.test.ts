import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import { gitRepo, gitSync } from "./helpers";

// A project at the base commit carries the kit's lint and format configs, pinned in .omp/kit-lock.json. Each test
// is one pull request that tries to loosen the lint gate; the base's ratchet runs against it, as the gates job does.
const KIT = nodePath.join(import.meta.dir, "..");
const SCRIPT = nodePath.join(KIT, "templates/.omp/scripts/gate-ratchet.ts");
const OXLINT = nodePath.join(KIT, "node_modules/.bin/oxlint");
const CONFIGS = [
  "oxlint.config.ts",
  "oxlint.kit.ts",
  "oxlint.presets.ts",
  "oxlint.project.ts",
  "oxfmt.config.ts",
];
const HEAD =
  "| # | Date | Decision | Options | Why | Who |\n|---|---|---|---|---|---|\n";
const sha = (text: string): string =>
  createHash("sha256").update(text).digest("hex");
const template = (file: string): string =>
  readFileSync(nodePath.join(KIT, "templates", file), "utf-8");
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const pkg = (ultracite = "8.3.2"): string =>
  json({
    devDependencies: { oxlint: "1.96.0", ultracite },
    scripts: { check: "oxlint && oxfmt --check" },
  });
const project = (over: Record<string, unknown> = {}): string =>
  json({
    frameworks: ["react"],
    ignorePatterns: [],
    jsPlugins: [],
    rules: {},
    overrides: [],
    ...over,
  });
const lockText = (files: Record<string, string>): string =>
  json({
    kit: "x",
    files: Object.fromEntries(
      Object.entries(files).map(([file, text]) => [file, sha(text)])
    ),
    added: {},
    devDependencies: { ultracite: "8.3.2" },
  });

const baseFiles = (): Record<string, string> => ({
  ...Object.fromEntries(CONFIGS.map((file) => [file, template(file)])),
  "oxlint.project.json": project(),
  ".gitignore": "node_modules\n# build\ndist\n",
  "package.json": pkg(),
  "bun.lock":
    '{ "packages": { "ultracite": ["ultracite@8.3.2", "", {}, "a"], }, }',
  "docs/DECISIONS.md": `${HEAD}| D1 | 2026-01-01 | start | - | - | agent |\n`,
  ".omp/kit-lock.json": lockText(
    Object.fromEntries(CONFIGS.map((file) => [file, template(file)]))
  ),
});

// Commits `change` on top of the base and runs the base's ratchet against it.
const pullRequest = (
  change: Record<string, string>,
  without: string[] = []
) => {
  const root = gitRepo(
    Object.fromEntries(
      Object.entries(baseFiles()).filter(([file]) => !without.includes(file))
    )
  );
  const git = gitSync(root);
  const base = git(["rev-parse", "HEAD"])?.trim() ?? "";
  for (const [file, text] of Object.entries(change)) {
    mkdirSync(nodePath.dirname(nodePath.join(root, file)), { recursive: true });
    writeFileSync(nodePath.join(root, file), text);
  }
  git(["add", "."]);
  git(["commit", "-qm", "pr"]);
  const env: Record<string, string | undefined> = { ...Bun.env };
  delete env["GITHUB_BASE_REF"];
  const proc = Bun.spawnSync([process.execPath, SCRIPT], {
    cwd: root,
    env: { ...env, GATE_BASE: base, OXLINT_BIN: OXLINT },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: proc.exitCode, stderr: proc.stderr.toString() };
};

const loosens = (change: Record<string, string>, finding: string): void => {
  const run = pullRequest(change);
  expect(run.stderr).toContain(finding);
  expect(run.code).toBe(1);
};

describe("a pull request cannot loosen the lint gate", () => {
  test("an unchanged tree passes", () => {
    expect(pullRequest({ "README.md": "hi\n" })).toEqual({
      code: 0,
      stderr: "",
    });
  });
  test.each(CONFIGS)("a change to %s needs the owner", (file) => {
    loosens(
      { [file]: `${template(file)}// quieter\n` },
      `gate-ratchet: ${file}: ${file} changed (direction cannot be checked)`
    );
  });
  test("a changed TS config fails even when the lock and an agent row bless it", () => {
    const edited = template("oxlint.config.ts").replace(
      "typeAware: true",
      "typeAware: false"
    );
    const files = Object.fromEntries(
      CONFIGS.map((file) => [
        file,
        file === "oxlint.config.ts" ? edited : template(file),
      ])
    );
    const run = pullRequest({
      "oxlint.config.ts": edited,
      ".omp/kit-lock.json": lockText(files),
      "docs/DECISIONS.md": `${HEAD}| D1 | 2026-01-01 | start | - | - | agent |\n| D2 | 2026-01-02 | kit-lock.json: kit upgrade | - | - | agent |\n`,
    });
    expect(run.stderr).toContain("oxlint.config.ts changed");
    expect(run.code).toBe(1);
  });
  test("an owner row naming the file, with the lock re-pinned, clears the change", () => {
    const edited = `${template("oxlint.config.ts")}// quieter\n`;
    const files = Object.fromEntries(
      CONFIGS.map((file) => [
        file,
        file === "oxlint.config.ts" ? edited : template(file),
      ])
    );
    const run = pullRequest({
      "oxlint.config.ts": edited,
      ".omp/kit-lock.json": lockText(files),
      "docs/DECISIONS.md": `${HEAD}| D1 | 2026-01-01 | start | - | - | agent |\n| D2 | 2026-01-02 | oxlint.config.ts: ok | - | - | owner |\n| D3 | 2026-01-02 | kit-lock.json: kit upgrade | - | - | agent |\n`,
    });
    expect(run).toEqual({ code: 0, stderr: "" });
  });
  test.each([
    [
      "a rule turned off",
      { rules: { "eslint/no-console": "off" } },
      "oxlint.project.json: rule eslint/no-console",
    ],
    [
      "a rule set to warn",
      { rules: { "react/no-danger": "warn" } },
      "oxlint.project.json: rule react/no-danger",
    ],
    [
      "a rule with options the kit's cannot be compared with",
      { rules: { "eslint/max-lines": ["error", { max: 9999 }] } },
      "oxlint.project.json: rule eslint/max-lines",
    ],
    [
      "an override that turns a rule off",
      {
        overrides: [{ files: ["**/*.ts"], rules: { "eslint/no-var": "off" } }],
      },
      "oxlint.project.json: override relaxes eslint/no-var",
    ],
    [
      "an ignore pattern",
      { ignorePatterns: ["src/**"] },
      'oxlint.project.json: ignorePatterns added "src/**"',
    ],
    [
      "a framework preset dropped",
      { frameworks: [] },
      "oxlint.project.json: frameworks changed",
    ],
    [
      "a framework preset added (Playwright's relaxes no-empty-pattern)",
      { frameworks: ["react", "playwright"] },
      "oxlint.project.json: frameworks changed",
    ],
    [
      "a jsPlugin",
      { jsPlugins: ["./evil.mjs"] },
      "oxlint.project.json: jsPlugins changed",
    ],
  ])("oxlint.project.json: %s fails", (_name, over, finding) => {
    loosens(
      { "oxlint.project.json": project(over) },
      `gate-ratchet: ${finding}`
    );
  });
  test("oxlint.project.json: a stricter new rule passes", () => {
    const run = pullRequest({
      "oxlint.project.json": project({
        rules: { "react/jsx-no-target-blank": "error" },
      }),
    });
    expect(run).toEqual({ code: 0, stderr: "" });
  });
  test("an existing project rule removed fails", () => {
    const run = (() => {
      const root = gitRepo({
        ...baseFiles(),
        "oxlint.project.json": project({
          rules: { "react/jsx-no-target-blank": "error" },
        }),
      });
      const git = gitSync(root);
      const base = git(["rev-parse", "HEAD"])?.trim() ?? "";
      writeFileSync(nodePath.join(root, "oxlint.project.json"), project());
      git(["add", "."]);
      git(["commit", "-qm", "pr"]);
      return Bun.spawnSync([process.execPath, SCRIPT], {
        cwd: root,
        env: { ...Bun.env, GATE_BASE: base, OXLINT_BIN: OXLINT },
        stderr: "pipe",
      });
    })();
    expect(run.exitCode).toBe(1);
    expect(run.stderr.toString()).toContain(
      "oxlint.project.json: rule react/jsx-no-target-blank"
    );
  });
  test("a changed ultracite pin fails (a preset bump can drop rules)", () => {
    loosens(
      { "package.json": pkg("8.4.0") },
      "gate-ratchet: package.json: checker package ultracite changed in devDependencies"
    );
  });
  test("a changed ultracite lock entry fails", () => {
    loosens(
      {
        "bun.lock":
          '{ "packages": { "ultracite": ["ultracite@8.3.2", "", {}, "other"], }, }',
      },
      "gate-ratchet: bun.lock: checker package ultracite changed in the lockfile"
    );
  });
  test("a stale .oxlintrc.json or .oxfmtrc.json added beside the TS configs fails", () => {
    for (const file of [".oxlintrc.json", ".oxfmtrc.json"]) {
      loosens(
        { [file]: "{}\n" },
        `gate-ratchet: ${file}: ${file} created (direction cannot be checked)`
      );
    }
  });
  test("a nested TS config or project file is a gate file too", () => {
    loosens(
      { "apps/web/oxlint.project.json": project() },
      "gate-ratchet: apps/web/oxlint.project.json: apps/web/oxlint.project.json created"
    );
  });
  test.each([
    ".oxlintrc.jsonc",
    "oxlint.config.mts",
    ".oxfmtrc.jsonc",
    "oxfmt.config.mts",
  ])("%s, at the root or nested, is a gate file: creating it fails", (name) => {
    for (const file of [name, `src/${name}`]) {
      loosens(
        { [file]: "{}\n" },
        `gate-ratchet: ${file}: ${file} created (direction cannot be checked)`
      );
    }
  });
  test.each([
    "src/.oxlintrc.json",
    ".omp/x/.oxlintrc.json",
    ".github/oxlint.config.ts",
  ])(
    "a nested lint config a PR pins in the kit lock itself still needs the owner: %s",
    (file) => {
      const nested = '{ "rules": { "eslint/no-var": "off" } }\n';
      const lock = JSON.parse(lockText({}));
      lock.files = JSON.parse(baseFiles()[".omp/kit-lock.json"] ?? "{}").files;
      lock.added = { [file]: sha(nested) };
      loosens(
        {
          [file]: nested,
          ".omp/kit-lock.json": json(lock),
          "docs/DECISIONS.md": `${HEAD}| D1 | 2026-01-01 | start | - | - | agent |\n| D2 | 2026-01-02 | kit-lock.json: kit upgrade | - | - | agent |\n`,
        },
        `gate-ratchet: ${file}: ${file} created`
      );
    }
  );
});

const AGENT = `${HEAD}| D1 | 2026-01-01 | start | - | - | agent |\n| D2 | 2026-01-02 | kit-lock.json: pin | - | - | agent |\n`;
const pinned = (file: string, text: string): string => {
  const lock = JSON.parse(lockText({}));
  lock.files = JSON.parse(baseFiles()[".omp/kit-lock.json"] ?? "{}").files;
  lock.files[file] = sha(text);
  lock.added = { [file]: sha(text) };
  return json(lock);
};

// A new gate file is judged by nothing but the owner: the kit lock and an agent row never bless it.
describe("a new gate file needs an owner row", () => {
  test.each([
    "bunfig.toml",
    ".eslintignore",
    ".prettierignore",
    "knip.jsonc",
    ".knip.json",
    ".dependency-cruiser.cjs",
    "src/.eslintignore",
    "apps/web/.prettierignore",
  ])("%s pinned in the lock with an agent row still fails", (file) => {
    const text = '[test]\nroot = "x"\n';
    loosens(
      {
        [file]: text,
        ".omp/kit-lock.json": pinned(file, text),
        "docs/DECISIONS.md": AGENT,
      },
      `gate-ratchet: ${file}: ${file} created (direction cannot be checked)`
    );
  });
  test("oxlint.project.json created by a PR, pinned in the lock, with an agent row, still fails", () => {
    const text = project({ ignorePatterns: ["src/**"] });
    const run = pullRequest(
      {
        "oxlint.project.json": text,
        ".omp/kit-lock.json": pinned("oxlint.project.json", text),
        "docs/DECISIONS.md": AGENT,
      },
      ["oxlint.project.json"]
    );
    expect(run.stderr).toContain(
      "gate-ratchet: oxlint.project.json: oxlint.project.json created"
    );
    expect(run.code).toBe(1);
  });
  test.each(["bunfig.toml", ".eslintignore", "src/.prettierignore"])(
    "%s passes with an owner row naming it",
    (file) => {
      const run = pullRequest({
        [file]: "[test]\n",
        "docs/DECISIONS.md": `${HEAD}| D1 | 2026-01-01 | start | - | - | agent |\n| D2 | 2026-01-02 | ${file.split("/").at(-1)}: new | - | - | owner |\n`,
      });
      expect(run).toEqual({ code: 0, stderr: "" });
    }
  );
  test("a normal source change and a new test file pass", () => {
    expect(
      pullRequest({
        "src/a.ts": "export const a = 1;\n",
        "src/a.test.ts": "x\n",
      })
    ).toEqual({ code: 0, stderr: "" });
  });
});

describe(".gitignore hides files from oxlint, so an added line needs the owner", () => {
  test("a pattern added to the root file fails", () => {
    loosens(
      { ".gitignore": "node_modules\ndist\nsrc/\n" },
      'gate-ratchet: .gitignore: .gitignore line added "src/"'
    );
  });
  test("a created nested .gitignore fails", () => {
    loosens(
      { "src/.gitignore": "generated/\n" },
      "gate-ratchet: src/.gitignore: src/.gitignore created"
    );
  });
  test("a removed negation (it un-ignores a file) fails", () => {
    const root = gitRepo({
      ...baseFiles(),
      ".gitignore": "generated/\n!generated/keep.ts\n",
    });
    const git = gitSync(root);
    const base = git(["rev-parse", "HEAD"])?.trim() ?? "";
    writeFileSync(nodePath.join(root, ".gitignore"), "generated/\n");
    git(["add", "."]);
    git(["commit", "-qm", "pr"]);
    const proc = Bun.spawnSync([process.execPath, SCRIPT], {
      cwd: root,
      env: { ...Bun.env, GATE_BASE: base, OXLINT_BIN: OXLINT },
      stderr: "pipe",
    });
    expect(proc.stderr.toString()).toContain(
      'gate-ratchet: .gitignore: .gitignore negation removed "!generated/keep.ts"'
    );
    expect(proc.exitCode).toBe(1);
  });
  test("a removed line, a comment and a blank line pass", () => {
    expect(
      pullRequest({ ".gitignore": "node_modules\n\n# other note\n" })
    ).toEqual({ code: 0, stderr: "" });
  });
});
