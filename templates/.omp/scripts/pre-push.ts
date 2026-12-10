import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const NO_COMMIT = /^0+$/u;

/** The tip of each ref a push sends, from git's pre-push stdin (`<ref> <sha> <remote ref> <remote sha>`); deletes send none. */
export const pushedShas = (stdin: string): string[] => [
  ...new Set(
    stdin
      .split("\n")
      .map((line) => line.trim().split(/\s+/u)[1] ?? "")
      .filter((sha) => sha !== "" && !NO_COMMIT.test(sha)),
  ),
];

/**
 * Copies each tracked `.omp/` file a failed run rewrote (a raised coverage floor, a shrunk baseline) to the live
 * tree, where the step's message tells the agent to commit it; a live copy with uncommitted edits is kept.
 */
const keepRewrittenGateFiles = (root: string, tree: string, sha: string): void => {
  const rewritten = Bun.spawnSync(["git", "diff", "--name-only", "--", ".omp"], {
    cwd: tree,
    stdout: "pipe",
  });
  for (const file of rewritten.stdout.toString().split("\n").filter(Boolean)) {
    if (Bun.spawnSync(["git", "diff", "--quiet", sha, "--", file], { cwd: root }).success) {
      cpSync(join(tree, file), join(root, file));
    } else {
      console.error(`pre-push: ${file} has uncommitted edits here; kept them, not the run's copy`);
    }
  }
};

/**
 * Runs check and coverage on one pushed tip in a throwaway worktree with its own install, and returns the first
 * failing exit code. Linking the live node_modules would resolve workspace packages back to the live, unfinished
 * files.
 */
export const runOnPushedCommit = (root: string, sha: string): number => {
  const temp = mkdtempSync(join(tmpdir(), "hqk-pre-push-"));
  const tree = join(temp, "worktree");
  try {
    const added = Bun.spawnSync(["git", "worktree", "add", "--detach", tree, sha], {
      cwd: root,
      stdout: "ignore",
      stderr: "inherit",
    });
    if (!added.success) {
      return added.exitCode || 1;
    }
    for (const step of [
      ["install", "--frozen-lockfile"],
      ["run", "check"],
      ["run", "coverage"],
    ]) {
      const ran = Bun.spawnSync(["bun", ...step], {
        cwd: tree,
        stdin: "ignore",
        stdout: "inherit",
        stderr: "inherit",
      });
      if (!ran.success) {
        keepRewrittenGateFiles(root, tree, sha);
        return ran.exitCode || 1;
      }
    }
    return 0;
  } finally {
    Bun.spawnSync(["git", "worktree", "remove", "--force", tree], {
      cwd: root,
      stdout: "ignore",
      stderr: "ignore",
    });
    Bun.spawnSync(["git", "worktree", "prune"], { cwd: root, stdout: "ignore", stderr: "ignore" });
    rmSync(temp, { recursive: true, force: true });
  }
};

/** The first non-zero exit code across the pushed tips; later tips are not run once one fails. */
export const runOnPushedCommits = (root: string, shas: string[]): number => {
  for (const sha of shas) {
    const code = runOnPushedCommit(root, sha);
    if (code !== 0) {
      return code;
    }
  }
  return 0;
};

if (import.meta.main) {
  const top = Bun.spawnSync(["git", "rev-parse", "--show-toplevel"], { stdout: "pipe" });
  process.exitCode = top.success
    ? runOnPushedCommits(top.stdout.toString().trim(), pushedShas(await Bun.stdin.text()))
    : top.exitCode || 1;
}
