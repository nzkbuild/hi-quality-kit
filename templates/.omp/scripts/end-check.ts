// The end-of-run `bun run check`: after a stop with unchecked writes, run the check and send one fix turn on failure.
import { existsSync, readFileSync } from "node:fs";
import nodePath from "node:path";

import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent/extensibility/extensions";

export type GitOut = (cwd: string, args: string[]) => Promise<string>;

type Notify = (message: string, type: "warning") => void;

export type EndCheck = {
  /** A tool call wrote files. */
  wrote: () => void;
  /** The agent's own `bun run check` came back green. */
  green: () => void;
  /** The main agent stopped; starts the check, if one is due, without waiting for it. */
  stop: (cwd: string, notify: Notify) => void;
};

type Stop = { cwd: string; notify: Notify };

const hasCheckScript = (cwd: string): boolean => {
  const file = nodePath.join(cwd, "package.json");
  return existsSync(file) && /"check"\s*:/u.test(readFileSync(file, "utf-8"));
};

// Timings differ between runs of the same failure: `time: 51.760ms`, `Finished in 24ms`, `Done in 8.14s`, `[took 1.2s]`, gitleaks `2:04PM INF` and `in 469ms`.
const TIMING =
  /\b(?:time:|Finished in|Done in|took|in)\s*(?:\d+(?:\.\d+)?(?:ms|s|m|h)\s*)+/giu;

const CLOCK = /\b\d{1,2}:\d{2}(?:AM|PM)\b/gu;

const TAIL = 6000;

// Strip first, then cut: stripping after the cut would let the window start shift with the timing's length.
const failureKey = (output: string): string =>
  output.replaceAll(TIMING, "").replaceAll(CLOCK, "").slice(-TAIL);

// The tracked diff plus the untracked files' names and hashes: it changes whenever the working tree does.
const tree = async (git: GitOut, cwd: string): Promise<string> => {
  const listed = await git(cwd, ["ls-files", "--others", "--exclude-standard"]);
  const untracked = listed.split("\n").filter((file) => file !== "");
  const contents =
    untracked.length === 0 ? "" : await git(cwd, ["hash-object", ...untracked]);
  return (await git(cwd, ["diff", "HEAD"])) + untracked.join("\n") + contents;
};

export const endOfRunCheck = (
  pi: Pick<ExtensionAPI, "exec" | "sendMessage">,
  git: GitOut
): EndCheck => {
  let fixTurnSent = false;
  let changed = false;
  let lastFailed = false;
  let failedTree = "";
  // The last failure the agent was told about; the same one again needs the owner, not another fix turn.
  let reminded = "";
  let ownerNoted = false;
  // The running check; a stop while it runs is queued and replayed when it ends.
  let checking: Promise<void> | undefined;
  let queued: Stop | undefined;
  // Bumped by the agent's own green check: a result from before it is stale.
  let generation = 0;

  const run = async (cwd: string, notify: Notify): Promise<void> => {
    const started = generation;
    const result = await pi.exec("bun", ["run", "check"], {
      cwd,
      timeout: 600_000,
    });
    if (started !== generation) {
      return;
    }
    if (result.code === 0) {
      lastFailed = false;
      reminded = "";
      ownerNoted = false;
      return;
    }
    const failed = await tree(git, cwd);
    if (started !== generation) {
      return;
    }
    lastFailed = true;
    failedTree = failed;
    const raw = `${result.stdout}\n${result.stderr}`.trim();
    const key = failureKey(raw);
    if (key === reminded) {
      if (!ownerNoted) {
        ownerNoted = true;
        notify(
          "hi-quality-kit: `bun run check` fails with the same output after another change. A fix the agent cannot make (an owner row, a setting only the owner holds) needs the owner; no further reminder follows.",
          "warning"
        );
      }
      return;
    }
    reminded = key;
    fixTurnSent = true;
    pi.sendMessage(
      {
        customType: "hi-quality-kit-check",
        content: `\`bun run check\` failed. You get this one fix turn; no re-check follows. Fix the root cause; never suppress. The work is done only when \`bun run check\` exits 0; report its result, not partial checks.\n\n\`\`\`\n${raw.slice(-TAIL)}\n\`\`\``,
        display: true,
      },
      { triggerTurn: true, deliverAs: "followUp" }
    );
  };

  const due = async ({ cwd, notify }: Stop): Promise<boolean> => {
    // The stop after the one fix turn is not re-checked.
    if (fixTurnSent) {
      fixTurnSent = false;
      return false;
    }
    if (!changed && (!lastFailed || (await tree(git, cwd)) === failedTree)) {
      return false;
    }
    changed = false;
    if (!hasCheckScript(cwd)) {
      notify(
        "hi-quality-kit: no `check` script in package.json, so `bun run check` did not run. A branch cut from `staging` before the kit commit merged lacks it: merge the kit PR into `staging` and branch again (METHOD §6). A project the kit never set up: run init-project.ts.",
        "warning"
      );
      return false;
    }
    return true;
  };

  // Runs the stop, then every stop that came in meanwhile, one check at a time.
  const drain = async (current: Stop): Promise<void> => {
    try {
      if (await due(current)) {
        await run(current.cwd, current.notify);
      }
    } catch (error) {
      current.notify(
        `hi-quality-kit: the end-of-run \`bun run check\` could not run: ${String(error)}`,
        "warning"
      );
    }
    // A sent fix turn owns the next stop; writes made meanwhile stay marked for the stop after it.
    const next = fixTurnSent ? undefined : queued;
    queued = undefined;
    if (next === undefined) {
      checking = undefined;
      return;
    }
    await drain(next);
  };

  const stop = (cwd: string, notify: Notify): void => {
    if (checking !== undefined) {
      queued = { cwd, notify };
      return;
    }
    // omp stops waiting on an extension handler after 30 s and reports it timed out; a project's check takes longer.
    checking = drain({ cwd, notify });
  };

  return {
    wrote: () => {
      changed = true;
    },
    green: () => {
      generation += 1;
      changed = false;
      lastFailed = false;
      fixTurnSent = false;
    },
    stop,
  };
};
