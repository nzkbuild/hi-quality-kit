import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  pushedShas,
  runOnPushedCommit,
  runOnPushedCommits,
} from "../templates/.omp/scripts/pre-push";

const committedLib = "module.exports = 'committed';\n";

const git = (root: string, ...args: string[]): void => {
  const result = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(result.exitCode).toBe(0);
};

const repo = (check: string): string => {
  const root = mkdtempSync(join(tmpdir(), "hqk-pre-push-"));
  git(root, "init", "-q", "-b", "main");
  writeFileSync(
    join(root, "package.json"),
    `${JSON.stringify({ name: "app", private: true, workspaces: ["packages/*"], dependencies: { lib: "workspace:*" }, scripts: { check, coverage: "true" } }, null, 2)}\n`,
  );
  mkdirSync(join(root, "packages", "lib"), { recursive: true });
  writeFileSync(
    join(root, "packages", "lib", "package.json"),
    `${JSON.stringify({ name: "lib", main: "index.js" })}\n`,
  );
  writeFileSync(join(root, "packages", "lib", "index.js"), committedLib);
  writeFileSync(join(root, ".gitignore"), "node_modules\n");
  expect(
    Bun.spawnSync(["bun", "install"], { cwd: root, stdout: "pipe", stderr: "pipe" }).exitCode,
  ).toBe(0);
  git(root, "add", ".");
  git(root, "commit", "-qm", "base");
  return root;
};

test("pre-push judges the commit: uncommitted files, even in a workspace package, stay out", async () => {
  const root = repo(
    `test ! -f only-uncommitted.txt && test "$(bun -e 'console.log(require("lib"))')" = committed`,
  );
  writeFileSync(join(root, "only-uncommitted.txt"), "x\n");
  writeFileSync(join(root, "packages", "lib", "index.js"), "module.exports = 'half-written';\n");
  expect(await runOnPushedCommit(root, "HEAD")).toBe(0);
  const worktrees = Bun.spawnSync(["git", "worktree", "list", "--porcelain"], {
    cwd: root,
    stdout: "pipe",
  }).stdout.toString();
  expect(worktrees.match(/^worktree /gmu)?.length).toBe(1);
});

test("pre-push judges the pushed branch, not the checked-out one", async () => {
  const root = repo("test ! -f broken.txt");
  git(root, "checkout", "-q", "-b", "other");
  writeFileSync(join(root, "broken.txt"), "x\n");
  git(root, "add", ".");
  git(root, "commit", "-qm", "break");
  git(root, "checkout", "-q", "main");
  const other = Bun.spawnSync(["git", "rev-parse", "other"], { cwd: root, stdout: "pipe" })
    .stdout.toString()
    .trim();
  expect(await runOnPushedCommit(root, "HEAD")).toBe(0);
  expect(await runOnPushedCommit(root, other)).not.toBe(0);
});

test("a check killed by a signal fails the push with a non-zero exit code", async () => {
  expect(await runOnPushedCommit(repo("kill -9 $$"), "HEAD")).toBeGreaterThan(0);
});

test("check and coverage run together, not one after the other", async () => {
  const root = repo("true");
  writeFileSync(
    join(root, "package.json"),
    `${JSON.stringify({ name: "app", private: true, workspaces: ["packages/*"], dependencies: { lib: "workspace:*" }, scripts: { check: "for i in $(seq 50); do test -f coverage-started && exit 0; sleep 0.1; done; exit 1", coverage: "touch coverage-started" } }, null, 2)}\n`,
  );
  git(root, "add", ".");
  git(root, "commit", "-qm", "concurrent");
  expect(await runOnPushedCommit(root, "HEAD")).toBe(0);
}, 30_000);

test("both failing steps return the first exit code", async () => {
  const root = repo("true");
  writeFileSync(
    join(root, "package.json"),
    `${JSON.stringify({ name: "app", private: true, workspaces: ["packages/*"], dependencies: { lib: "workspace:*" }, scripts: { check: "exit 3", coverage: "exit 1" } }, null, 2)}\n`,
  );
  git(root, "add", ".");
  git(root, "commit", "-qm", "both-fail");
  expect(await runOnPushedCommit(root, "HEAD")).toBe(3);
});

test("pre-push stops at the first failing pushed tip and never runs the rest", async () => {
  const marker = join(mkdtempSync(join(tmpdir(), "hqk-marker-")), "ran");
  const root = repo(`test ! -f broken.txt && touch ${marker}`);
  writeFileSync(join(root, "broken.txt"), "x\n");
  git(root, "add", ".");
  git(root, "commit", "-qm", "break");
  expect(await runOnPushedCommits(root, ["HEAD", "HEAD~1"])).toBeGreaterThan(0);
  expect(existsSync(marker)).toBe(false);
});

test("pre-push judges the tip of each pushed branch; a branch delete pushes none", () => {
  const zero = "0".repeat(40);
  const a = "a".repeat(40);
  const b = "b".repeat(40);
  expect(
    pushedShas(
      `refs/heads/main ${a} refs/heads/main ${b}\nrefs/heads/x ${b} refs/heads/x ${zero}\n(delete) ${zero} refs/heads/old ${b}\n`,
    ),
  ).toEqual([a, b]);
  expect(pushedShas("")).toEqual([]);
});

test("a failing run writes nothing back to the working tree", async () => {
  const root = repo("true");
  writeFileSync(
    join(root, "package.json"),
    `${JSON.stringify({ name: "app", private: true, workspaces: ["packages/*"], dependencies: { lib: "workspace:*" }, scripts: { check: "true", coverage: "mkdir -p .omp && echo raised > .omp/coverage.json && exit 1" } }, null, 2)}\n`,
  );
  git(root, "add", ".");
  git(root, "commit", "-qm", "floor");
  expect(await runOnPushedCommit(root, "HEAD")).toBeGreaterThan(0);
  expect(existsSync(join(root, ".omp", "coverage.json"))).toBe(false);
});
