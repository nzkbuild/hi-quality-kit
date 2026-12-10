import { mkdtempSync, rmSync } from "node:fs";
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
 * Runs check and coverage on one pushed tip in a throwaway worktree with its own install, and returns the first
 * failing exit code. Linking the live node_modules would resolve workspace packages back to the live, unfinished
 * files. Nothing is written back: a file a failing step rewrites (a raised coverage floor) is rewritten again when
 * the printed command runs in the working tree.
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
        console.error(
          `pre-push: \`bun ${step.join(" ")}\` failed on ${sha.slice(0, 7)}. Run it in your working tree, fix or commit what it reports, then push again.`,
        );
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
