import { expect, test } from "bun:test";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import nodePath from "node:path";

import { KIT_ROOT } from "../scripts/lib";
import { gitSync, tree } from "./helpers";

const exitOf = (
  cmd: string[],
  cwd: string,
  env: Record<string, string | undefined> = Bun.env
): number =>
  Bun.spawnSync(cmd, { cwd, env, stdout: "ignore", stderr: "ignore" }).exitCode;

const BIN = nodePath.join(KIT_ROOT, "node_modules", ".bin");

/** A staged docs-only commit in a temp repo with the hook installed; `path` is the hook's PATH. */
const hookRun = (withGitleaks: boolean) => {
  const root = tree({
    ".oxfmtrc.json": readFileSync(
      nodePath.join(KIT_ROOT, "templates", ".oxfmtrc.json"),
      "utf-8"
    ),
    "docs/PRD.md": "# PRD\n",
  });
  const hooks = nodePath.join(root, ".githooks");
  mkdirSync(hooks);
  copyFileSync(
    nodePath.join(KIT_ROOT, "templates", ".githooks", "pre-commit"),
    nodePath.join(hooks, "pre-commit")
  );
  const git = gitSync(root);
  git(["init", "-q"]);
  git(["add", "docs/PRD.md"]);
  const stubs = nodePath.join(root, "stubs");
  mkdirSync(stubs);
  if (withGitleaks) {
    writeFileSync(nodePath.join(stubs, "gitleaks"), "#!/bin/sh\nexit 0\n");
    chmodSync(nodePath.join(stubs, "gitleaks"), 0o755);
  }
  // git, bun and sh come from the dirs that hold them; gitleaks only from the stub dir (never the machine's).
  const system = [
    ...new Set(
      ["git", "bun", "node", "sh"].map((name) =>
        nodePath.dirname(Bun.which(name) ?? "")
      )
    ),
  ];
  const env = { ...Bun.env, PATH: [stubs, BIN, ...system].join(":") };
  return Bun.spawnSync(["bun", ".githooks/pre-commit"], {
    cwd: root,
    env,
    stdout: "ignore",
    stderr: "pipe",
  });
};

test("the pre-commit hook passes a docs-only commit that oxfmt ignores", () => {
  expect(hookRun(true).exitCode).toBe(0);
});

test("the pre-commit hook fails a commit when gitleaks is missing", () => {
  const result = hookRun(false);
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr.toString()).toContain(
    "gitleaks not found: run bun scripts/install.ts"
  );
});

test("bun test with --pass-with-no-tests and coverage exits 0 in a project without tests", () => {
  const root = tree({ "package.json": "{}" });
  expect(
    exitOf(["bun", "test", "--pass-with-no-tests", "--coverage"], root)
  ).toBe(0);
});
