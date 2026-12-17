import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, symlinkSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import nodePath from "node:path";

import { leadingFolder } from "../templates/.omp/scripts/git-cwd";
import { gitViolation } from "../templates/.omp/scripts/git-rules";
import { gitSync } from "./helpers";

// An independent oracle for the checked-out branch, so the test does not trust the code under test.
const oracle = (opts: string[]): string | undefined => {
  const proc = Bun.spawnSync(
    ["git", ...opts, "rev-parse", "--abbrev-ref", "HEAD"],
    {
      stdout: "pipe",
      stderr: "ignore",
    }
  );
  return proc.exitCode === 0 ? proc.stdout.toString().trim() : undefined;
};

/** A root with `main` on main and a linked worktree `wt` on feat/x; `root` is not a repo. */
const repos = (): { root: string; main: string; wt: string } => {
  const root = mkdtempSync(nodePath.join(tmpdir(), "hqk-push-"));
  const main = nodePath.join(root, "main");
  const wt = nodePath.join(root, "wt");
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
  test("a cd into the feature worktree from main is blocked", () => {
    const { main, wt } = repos();
    expect(
      verdict(`cd ${wt} && git push -u origin feat/x`, main)
    ).toBeDefined();
  });

  test("git -C a feature worktree from main is blocked", () => {
    const { main, wt } = repos();
    expect(verdict(`git -C ${wt} push -u origin feat/x`, main)).toBeDefined();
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
    expect(
      verdict(`git -C ${main} -C ../wt push -u origin feat/x`, root)
    ).toBeUndefined();
  });
});

describe("a session on main blocks every push, wherever it runs", () => {
  test.each([
    ["a plain push", (_main: string, _wt: string) => "git push origin feat/x"],
    [
      "a cd into the worktree",
      (_main: string, wt: string) => `cd ${wt} && git push origin feat/x`,
    ],
    [
      "git -C the worktree",
      (_main: string, wt: string) => `git -C ${wt} push origin feat/x`,
    ],
    [
      "a symlinked -C to main's git dir (B1)",
      (_main: string, wt: string) => `git -C ${wt}/l/.. push origin HEAD`,
    ],
    [
      "an exported GIT_DIR (B2)",
      (main: string, wt: string) =>
        `read GIT_DIR <<< ${main}/.git; export GIT_DIR; cd ${wt} && git push origin HEAD`,
    ],
  ])("%s is blocked", (_name, build) => {
    const { main, wt } = repos();
    symlinkSync(nodePath.join(main, ".git"), nodePath.join(wt, "l"));
    expect(verdict(build(main, wt), main)).toBeDefined();
  });
});

describe("unresolvable push directories fail closed", () => {
  test.each([
    [
      "a variable -C",
      (_m: string) => `git -C "$REPO" push origin feat/x`,
      "wt",
    ],
    [
      "a variable cd",
      (_m: string) => `cd $REPO && git push origin feat/x`,
      "wt",
    ],
    ["a cd to home", (_m: string) => `cd && git push origin feat/x`, "wt"],
    [
      "a subshell cd",
      (m: string) => `(cd ${m}) && git push origin feat/x`,
      "wt",
    ],
    ["a backtick", (m: string) => `cd ${m} \`true\` && git push`, "wt"],
    ["a cd inside sh -c", (m: string) => `sh -c 'cd ${m} && git push'`, "wt"],
    ["GIT_DIR prefix", (m: string) => `GIT_DIR=${m}/.git git push`, "wt"],
    ["pushd", (m: string) => `pushd ${m} && git push`, "wt"],
    ["env -C", (m: string) => `env -C ${m} git push`, "wt"],
    [
      "an if-then cd",
      (m: string) => `if true; then cd ${m}; fi; git push origin feat/x`,
      "wt",
    ],
    [
      "a brace group cd",
      (m: string) => `{ cd ${m}; }; git push origin feat/x`,
      "wt",
    ],
    [
      "a for-loop cd",
      (m: string) => `for d in ${m}; do cd $d; done; git push origin feat/x`,
      "wt",
    ],
    [
      "a builtin cd",
      (m: string) => `builtin cd ${m} && git push origin feat/x`,
      "wt",
    ],
    [
      "a command cd",
      (m: string) => `command cd ${m} && git push origin feat/x`,
      "wt",
    ],
    [
      "an assignment before cd",
      (m: string) => `X=1 cd ${m} && git push origin feat/x`,
      "wt",
    ],
    [
      "an eval of cd",
      (m: string) => `eval "cd ${m}"; git push origin feat/x`,
      "wt",
    ],
    [
      "an exported GIT_DIR",
      (m: string) => `export GIT_DIR=${m}/.git && git push origin feat/x`,
      "wt",
    ],
    [
      "a subshell cd then push",
      (_m: string, w: string) => `(cd ${w}) && git push`,
      "main",
    ],
    [
      "a subshell cd with status",
      (_m: string, w: string) => `(cd ${w} && git status) && git push`,
      "main",
    ],
    ["a pipe cd", (_m: string, w: string) => `cd ${w} | cat; git push`, "main"],
    [
      "a command substitution cd",
      (_m: string, w: string) => `x=$(cd ${w}); git push`,
      "main",
    ],
    [
      "a skipped && cd",
      (_m: string, w: string) => `false && cd ${w}; git push`,
      "main",
    ],
    [
      "a background cd",
      (_m: string, w: string) => `cd ${w} & git push`,
      "main",
    ],
    [
      "an if-false cd",
      (_m: string, w: string) => `if false; then cd ${w}; fi; git push`,
      "main",
    ],
    [
      "a cd after ||",
      (_m: string, w: string) => `false || cd ${w}; git push`,
      "main",
    ],
    [
      "a CDPATH-style cd",
      (_m: string, w: string) => `CDPATH=${w} cd x; git push`,
      "main",
    ],
    [
      "a push inside sh -c",
      (_m: string, _w: string) => `sh -c 'git push origin feat/x'`,
      "wt",
    ],
    [
      "a submodule foreach push",
      (_m: string, _w: string) =>
        `git submodule foreach git push origin feat/x`,
      "main",
    ],
    [
      "a find -execdir push",
      (_m: string, _w: string) =>
        `find .. -name x -execdir git push origin feat/x \\;`,
      "main",
    ],
    [
      "an xargs push",
      (_m: string, _w: string) => `echo feat/x | xargs git push origin`,
      "main",
    ],
  ])("%s is blocked", (_name, build, which) => {
    const { main, wt } = repos();
    const session = which === "wt" ? wt : main;
    expect(verdict(build(main, wt), session)).toBeDefined();
  });
});

describe("a literal cd chain judges the push at its folder", () => {
  test("cd literal && git push from a main session is blocked", () => {
    const { main, wt } = repos();
    expect(verdict(`cd ${wt} && git push origin feat/x`, main)).toBeDefined();
  });

  test("a cd chain then a push to a protected branch is still blocked", () => {
    const { main, wt } = repos();
    expect(verdict(`cd ${wt} && git push origin main`, main)).toBeDefined();
  });
});

describe("leadingFolder (where a `cd <dir> && gh …` command runs, for the PR gates)", () => {
  test("a literal cd chain moves the folder, with ~ expanded the way the shell does", () => {
    expect(
      leadingFolder("cd /repo/kit && gh pr create --base main", "/work")
    ).toBe("/repo/kit");
    expect(leadingFolder("cd ~/kit && gh pr create", "/work")).toBe(
      nodePath.join(homedir(), "kit")
    );
    expect(leadingFolder("cd kit && cd sub && gh pr view 3", "/work")).toBe(
      "/work/kit/sub"
    );
  });

  test("anything the shell could take elsewhere keeps the session folder", () => {
    expect(leadingFolder("gh pr create --base main", "/work")).toBe("/work");
    expect(leadingFolder("cd $HOME/kit && gh pr create", "/work")).toBe(
      "/work"
    );
    expect(leadingFolder("cd /repo || gh pr create", "/work")).toBe("/work");
    expect(leadingFolder("cd /repo | gh pr create", "/work")).toBe("/work");
    // a failed cd before `;` lets gh run here; `cd -` and `cd "$X"` after a readable cd go elsewhere
    expect(leadingFolder("cd /repo; gh pr create", "/work")).toBe("/work");
    expect(leadingFolder("cd /clean && cd - && gh pr create", "/work")).toBe(
      "/work"
    );
    expect(leadingFolder('cd /clean && cd "$R" && gh pr create', "/work")).toBe(
      "/work"
    );
  });
});
