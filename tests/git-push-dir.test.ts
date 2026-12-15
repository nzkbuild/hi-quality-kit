import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitViolation } from "../templates/.omp/scripts/git-rules";
import { gitSync } from "./helpers";

// An independent oracle for the checked-out branch, so the test does not trust the code under test.
const oracle = (opts: string[]): string | undefined => {
  const proc = Bun.spawnSync(["git", ...opts, "rev-parse", "--abbrev-ref", "HEAD"], {
    stdout: "pipe",
    stderr: "ignore",
  });
  return proc.exitCode === 0 ? proc.stdout.toString().trim() : undefined;
};

/** A root with `main` on main and a linked worktree `wt` on feat/x; `root` is not a repo. */
const repos = (): { root: string; main: string; wt: string } => {
  const root = mkdtempSync(join(tmpdir(), "hqk-push-"));
  const main = join(root, "main");
  const wt = join(root, "wt");
  mkdirSync(main);
  const git = gitSync(main);
  git(["init", "-q", "-b", "main"]);
  git(["commit", "-q", "--allow-empty", "-m", "init"]);
  git(["worktree", "add", "-q", "-b", "feat/x", wt]);
  return { root, main, wt };
};

/** The guard's verdict for `command` run from the session folder `session`. */
const verdict = (command: string, session: string): string | undefined =>
  gitViolation(command, session, oracle);

describe("push rule reads the checkout the push runs in", () => {
  test("a cd into the feature worktree from main is allowed", () => {
    const { main, wt } = repos();
    expect(verdict(`cd ${wt} && git push -u origin feat/x`, main)).toBeUndefined();
  });

  test("git -C a feature worktree from main is allowed", () => {
    const { main, wt } = repos();
    expect(verdict(`git -C ${wt} push -u origin feat/x`, main)).toBeUndefined();
  });

  test("git -C the main checkout from a feature worktree is blocked", () => {
    const { main, wt } = repos();
    expect(verdict(`git -C ${main} push`, wt)).toBeDefined();
  });

  test("cd into the main checkout from a feature worktree is blocked", () => {
    const { main, wt } = repos();
    expect(verdict(`cd ${main} && git push`, wt)).toBeDefined();
  });

  test("--git-dir of the main checkout from a feature worktree is blocked", () => {
    const { main, wt } = repos();
    expect(verdict(`git --git-dir=${main}/.git push`, wt)).toBeDefined();
  });

  test("multiple -C compose: the last one decides", () => {
    const { root, main, wt } = repos();
    expect(verdict(`git -C ${root} -C main push`, wt)).toBeDefined();
    expect(verdict(`git -C ${main} -C ../wt push -u origin feat/x`, root)).toBeUndefined();
  });
});

describe("unresolvable push directories fail closed", () => {
  test.each([
    ["a variable -C", (_m: string) => `git -C "$REPO" push origin feat/x`, "wt"],
    ["a variable cd", (_m: string) => `cd $REPO && git push origin feat/x`, "wt"],
    ["a cd to home", (_m: string) => `cd && git push origin feat/x`, "wt"],
    ["a subshell cd", (m: string) => `(cd ${m}) && git push origin feat/x`, "wt"],
    ["a backtick", (m: string) => `cd ${m} \`true\` && git push`, "wt"],
    ["a cd inside sh -c", (m: string) => `sh -c 'cd ${m} && git push'`, "wt"],
    ["GIT_DIR prefix", (m: string) => `GIT_DIR=${m}/.git git push`, "wt"],
    ["pushd", (m: string) => `pushd ${m} && git push`, "wt"],
    ["env -C", (m: string) => `env -C ${m} git push`, "wt"],
    ["an if-then cd", (m: string) => `if true; then cd ${m}; fi; git push origin feat/x`, "wt"],
    ["a brace group cd", (m: string) => `{ cd ${m}; }; git push origin feat/x`, "wt"],
    ["a for-loop cd", (m: string) => `for d in ${m}; do cd $d; done; git push origin feat/x`, "wt"],
    ["a builtin cd", (m: string) => `builtin cd ${m} && git push origin feat/x`, "wt"],
    ["a command cd", (m: string) => `command cd ${m} && git push origin feat/x`, "wt"],
    ["an assignment before cd", (m: string) => `X=1 cd ${m} && git push origin feat/x`, "wt"],
    ["an eval of cd", (m: string) => `eval "cd ${m}"; git push origin feat/x`, "wt"],
    [
      "an exported GIT_DIR",
      (m: string) => `export GIT_DIR=${m}/.git && git push origin feat/x`,
      "wt",
    ],
  ])("%s is blocked", (_name, build, which) => {
    const { main, wt } = repos();
    const session = which === "wt" ? wt : main;
    expect(verdict(build(main), session)).toBeDefined();
  });
});
