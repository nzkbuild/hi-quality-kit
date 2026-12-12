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

const run = async (tree: string, step: string[]): Promise<number> => {
  const ran = Bun.spawn(["bun", ...step], {
    cwd: tree,
    stdin: "ignore",
    stdout: "inherit",
    stderr: "inherit",
  });
  await ran.exited;
  return ran.exitCode ?? 1;
};

const report = (sha: string, step: string[]): void =>
  console.error(
    `pre-push: \`bun ${step.join(" ")}\` failed on ${sha.slice(0, 7)}. Run it in your working tree, fix or commit what it reports, then push again.`,
  );

/**
 * Runs install, then check and coverage together in a throwaway worktree with its own install, and returns the
 * first failing exit code. Linking the live node_modules would resolve workspace packages back to the live,
 * unfinished files.
 */
export const runOnPushedCommit = async (root: string, sha: string): Promise<number> => {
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
    const install = ["install", "--frozen-lockfile"];
    const installed = await run(tree, install);
    if (installed !== 0) {
      report(sha, install);
      return installed;
    }
    const steps = [
      ["run", "check"],
      ["run", "coverage"],
    ];
    const results = await Promise.all(
      steps.map(async (step) => [step, await run(tree, step)] as const),
    );
    let failed = 0;
    for (const [step, code] of results) {
      if (code === 0) {
        continue;
      }
      failed ||= code;
      report(sha, step);
    }
    return failed;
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

export const runOnPushedCommits = async (root: string, shas: string[]): Promise<number> => {
  for (const sha of shas) {
    // oxlint-disable-next-line no-await-in-loop -- each tip must pass before the next runs
    const code = await runOnPushedCommit(root, sha);
    if (code !== 0) {
      return code;
    }
  }
  return 0;
};

if (import.meta.main) {
  const top = Bun.spawnSync(["git", "rev-parse", "--show-toplevel"], { stdout: "pipe" });
  process.exitCode = top.success
    ? await runOnPushedCommits(top.stdout.toString().trim(), pushedShas(await Bun.stdin.text()))
    : top.exitCode || 1;
}
