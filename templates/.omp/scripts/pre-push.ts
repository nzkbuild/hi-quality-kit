import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const NO_COMMIT = /^0+$/u;

/** The local commits a push sends, from git's pre-push stdin (`<ref> <sha> <remote ref> <remote sha>`); deletes send none. */
export const pushedShas = (stdin: string): string[] => [
  ...new Set(
    stdin
      .split("\n")
      .map((line) => line.trim().split(/\s+/u)[1] ?? "")
      .filter((sha) => sha !== "" && !NO_COMMIT.test(sha)),
  ),
];

/**
 * Runs check and coverage on one commit in a throwaway worktree with its own install, and returns the first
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
    if (added.exitCode !== 0) {
      return added.exitCode;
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
      if (ran.exitCode !== 0) {
        return ran.exitCode;
      }
    }
    return 0;
  } finally {
    Bun.spawnSync(["git", "worktree", "remove", "--force", tree], {
      cwd: root,
      stdout: "ignore",
      stderr: "ignore",
    });
    rmSync(temp, { recursive: true, force: true });
  }
};

if (import.meta.main) {
  const top = Bun.spawnSync(["git", "rev-parse", "--show-toplevel"], { stdout: "pipe" });
  const root = top.stdout.toString().trim();
  process.exitCode =
    top.exitCode === 0
      ? (pushedShas(await Bun.stdin.text())
          .map((sha) => runOnPushedCommit(root, sha))
          .find((code) => code !== 0) ?? 0)
      : top.exitCode;
}
