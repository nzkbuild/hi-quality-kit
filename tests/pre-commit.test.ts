import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { KIT_ROOT } from "../scripts/lib";
import { gitSync, tree } from "./helpers";

const exitOf = (
  cmd: string[],
  cwd: string,
  env: Record<string, string | undefined> = Bun.env,
): number => Bun.spawnSync(cmd, { cwd, env, stdout: "ignore", stderr: "ignore" }).exitCode;

test("the pre-commit hook passes a docs-only commit that oxfmt ignores", () => {
  const root = tree({
    ".oxfmtrc.json": readFileSync(join(KIT_ROOT, "templates", ".oxfmtrc.json"), "utf8"),
    "docs/PRD.md": "# PRD\n",
  });
  const hooks = join(root, ".githooks");
  mkdirSync(hooks);
  copyFileSync(join(KIT_ROOT, "templates", ".githooks", "pre-commit"), join(hooks, "pre-commit"));
  const git = gitSync(root);
  git(["init", "-q"]);
  git(["add", "docs/PRD.md"]);
  const env = {
    ...Bun.env,
    PATH: `${join(KIT_ROOT, "node_modules", ".bin")}:${Bun.env["PATH"] ?? ""}`,
  };
  expect(exitOf(["bun", ".githooks/pre-commit"], root, env)).toBe(0);
});

test("bun test with --pass-with-no-tests and coverage exits 0 in a project without tests", () => {
  const root = tree({ "package.json": "{}" });
  expect(exitOf(["bun", "test", "--pass-with-no-tests", "--coverage"], root)).toBe(0);
});
