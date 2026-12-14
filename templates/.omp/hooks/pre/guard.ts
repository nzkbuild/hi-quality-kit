import { existsSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import type {
  BashToolResultEvent,
  ExtensionAPI,
  ToolResultEvent,
} from "@oh-my-pi/pi-coding-agent/extensibility/extensions";
import { evalRunsApprove, runsApprove } from "./approve-run";
import { gitRuns, gitViolation, pushes } from "./git-rules";
import { OWNER_ROW } from "../../scripts/docs-check";
import { CODE_FILE } from "../../scripts/gates";
import {
  colonSections,
  EDIT_TOOLS,
  realPaths,
  replacements,
  repoPath,
  treeWrites,
  strings,
  toolInput,
  writtenBy,
} from "../../scripts/writes";
import type { ToolInput } from "../../scripts/writes";

export type Block = { block: true; reason: string };

export const block = (reason: string): Block => ({
  block: true,
  reason: `hi-quality-kit: ${reason}`,
});

// Any suppression marker; allowed ones are filtered out by ALLOWED_SUPPRESSION first.
const SUPPRESSION =
  /(oxlint-disable|eslint-disable|@ts-ignore|@ts-nocheck|@ts-expect-error|noqa|type:\s*ignore)/u;
// ~/hi-quality-kit/LINT.md §6: one line, one named rule, a reason. `@ts-expect-error` needs a description.
const ALLOWED_SUPPRESSION =
  /(oxlint-disable-next-line\s+[\w/@-]+(?:\s*,\s*[\w/@-]+)*\s+--\s+\S.*|@ts-expect-error\s+\S.*|noqa:\s*[A-Z]+\d+.*)$/u;
const KIT_MANAGED = /^\.omp(\/(hooks|scripts|evidence|agents)(\/|$)|\/kit-lock\.json$|$)/u;
const OWN_CHECK = /^\s*bun run check\s*(?:&&|$)/u;

const ADDING = new Set(["rep", "repn", "before", "after"]);

export const addedText = (input: ToolInput): string =>
  strings(input, ["content", "input", "new_string", "newText", "patch", "diff", "out"])
    .flatMap(
      (text) =>
        colonSections(text)
          ?.filter((section) => ADDING.has(section.op))
          .map((section) => section.body) ??
        // hashline and patch edits: drop removed rows (-...) and apply_patch file headers
        text.split("\n").filter((line) => !line.startsWith("-") && !line.startsWith("*** ")),
    )
    .join("\n");

export const suppressionViolation = (text: string): string | undefined =>
  text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => SUPPRESSION.test(line) && !ALLOWED_SUPPRESSION.test(line));

/** True for a repo-relative path the kit installed at the repo root (`.omp/hooks`, `.omp/scripts`, the lock). */
export const kitManaged = (file: string): boolean => KIT_MANAGED.test(file);

// A table row in added text with an owner cell anywhere, or ending in `owner` (a swapped Who cell).
const OWNER_TEXT = /^[+\s]*\|.*(?:\|\s*owner\s*\||\bowner\s*\|?\s*$)/imu;

const isDecisions = (file: string): boolean => file.toLowerCase().endsWith("decisions.md");

/** True for a folder that holds `docs/DECISIONS.md` (`docs`, the repo root). */
const holdsDecisions = (file: string): boolean =>
  file === "" || "docs/decisions.md".startsWith(`${file.toLowerCase()}/`);

/** True when text an agent adds would write an owner-signed DECISIONS row. */
export const forgesOwnerRow = (paths: string[], text: string): boolean =>
  paths.some((file) => isDecisions(file)) && OWNER_TEXT.test(text);

/** True when the edit's replacements, applied to the current file, make a new owner row (`ag`→`own`, `ent`→`er`). */
const replacesIntoOwnerRow = (input: ToolInput, decisions: string, cwd: string): boolean => {
  const file = join(cwd, decisions);
  const before = existsSync(file) ? readFileSync(file, "utf8") : "";
  const rows = new Set(before.split("\n"));
  let after = before;
  for (const { file: target, old, now } of replacements(input)) {
    const [real] = realPaths([repoPath(target, cwd) ?? target], cwd);
    after = real === decisions ? after.replaceAll(old, now) : after;
  }
  return after.split("\n").some((row) => !rows.has(row) && OWNER_ROW.test(row));
};

const hasCheckScript = (cwd: string): boolean => {
  const file = join(cwd, "package.json");
  return existsSync(file) && /"check"\s*:/u.test(readFileSync(file, "utf8"));
};

/** Suppression rule for an edit that touches code files. */
const codeGate = (paths: string[], input: ToolInput): Block | undefined => {
  if (!paths.some((file) => CODE_FILE.test(file))) {
    return undefined;
  }
  const bad = suppressionViolation(addedText(input));
  return bad === undefined
    ? undefined
    : block(
        `suppression not in ~/hi-quality-kit/LINT.md §6 form: "${bad}". Fix the code, or use \`// oxlint-disable-next-line <rule> -- <why>\` on that one line.`,
      );
};

/** Adopted kit files stay read-only. */
const kitGate = (file: string): Block | undefined =>
  kitManaged(file)
    ? block(`${file} is kit-managed. Never edit it; re-run the kit's init-project.ts to update it.`)
    : undefined;

type GitOut = (cwd: string, args: string[]) => Promise<string>;

const kitRefusal = (paths: string[]): Block | undefined =>
  paths.map((file) => kitGate(file)).find((refusal) => refusal !== undefined);

const writeGate = (
  paths: string[],
  text: string,
  cwd: string,
  input: ToolInput,
): Block | undefined => {
  const real = realPaths(paths, cwd);
  const decisions = real.find((file) => isDecisions(file));
  return forgesOwnerRow(real, text) ||
    (decisions !== undefined && replacesIntoOwnerRow(input, decisions, cwd))
    ? block(
        "only the owner writes a DECISIONS row with Who = owner. Record your own decisions with Who = agent.",
      )
    : kitRefusal(real);
};

/**
 * Bash and eval never write DECISIONS.md, by any name, or by a folder that holds it when a command restores a whole
 * tree (`git checkout <ref> -- docs`): a copy, move or dd brings rows the guard cannot read.
 */
const decisionsWrite = (text: string, written: string[], cwd: string): Block | undefined => {
  const path =
    realPaths(written, cwd).find((file) => isDecisions(file)) ??
    realPaths(treeWrites(text, cwd), cwd).find((file) => holdsDecisions(file));
  return path === undefined
    ? undefined
    : block(
        `${path || "."}: bash and eval never write docs/DECISIONS.md; edit it with the edit tool, and agents may not write owner rows (Who = owner).`,
      );
};

const RM_TARGET_FLAGS = /^-[a-zA-Z]*[rR]|^--recursive$/u;

/** A recursive `rm` aimed at the repo root, the home folder, `.git`, anything outside the repo, or a variable it cannot resolve. */
const destructiveDelete = (argvs: string[][], cwd: string): string | undefined => {
  const home = homedir();
  const root = resolve(cwd);
  for (const argv of argvs) {
    const at = argv.findIndex((word) => word === "rm" || word.endsWith("/rm"));
    const args = at === -1 ? [] : argv.slice(at + 1);
    if (!args.some((word) => RM_TARGET_FLAGS.test(word))) {
      continue;
    }
    for (const word of args.filter((arg) => !arg.startsWith("-"))) {
      const swapped = word.replace(/^~(?=\/|$)/u, home).replace(/^\$HOME\b/u, home);
      const target = resolve(root, swapped);
      const inside = relative(root, target);
      const outside =
        (inside.startsWith("..") || isAbsolute(inside)) && !target.startsWith(`${tmpdir()}/`);
      // An unexpanded variable or substitution may name anything; a bare `*` or `.*` deletes the folder's contents.
      if (
        /[$`]/u.test(swapped) ||
        outside ||
        target === home ||
        inside === "" ||
        inside === ".git" ||
        inside.startsWith(".git/") ||
        inside === "*" ||
        inside === ".*"
      ) {
        return word;
      }
    }
  }
  return undefined;
};

const APPROVE_DENIED =
  "approve.ts signs an owner DECISIONS row; only the owner runs it, in their own terminal. Agents never run it.";

const bashGate = async (
  command: string,
  written: string[],
  cwd: string,
  git: GitOut,
): Promise<Block | undefined> => {
  const head = pushes(command) ? await git(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]) : "";
  const rule = gitViolation(command, head.trim());
  if (rule !== undefined) {
    return block(
      `blocked git command (${rule}). Work on a branch from staging; main takes release PRs only; no force push, no history rewrite, no hook bypass.`,
    );
  }
  if (runsApprove(gitRuns(command).argvs)) {
    return block(APPROVE_DENIED);
  }
  const doomed = destructiveDelete(gitRuns(command).argvs, cwd);
  if (doomed !== undefined) {
    return block(
      `\`rm -r ${doomed}\` would delete the repo root, .git, your home folder or files outside the repo. Name the files inside the repo to remove.`,
    );
  }
  return decisionsWrite(command, written, cwd) ?? kitRefusal(realPaths(written, cwd));
};

const evalGate = (code: string, written: string[], cwd: string): Block | undefined => {
  const rule = gitViolation(code);
  if (rule !== undefined) {
    return block(`blocked git command in an eval cell (${rule}). Run git through bash.`);
  }
  if (evalRunsApprove(code)) {
    return block(APPROVE_DENIED);
  }
  return decisionsWrite(code, written, cwd) ?? kitRefusal(realPaths(written, cwd));
};

// Timings differ between runs of the same failure: `time: 51.760ms`, `Finished in 24ms`, `Done in 8.14s`, `[took 1.2s]`, gitleaks `2:04PM INF` and `in 469ms`.
const TIMING = /\b(?:time:|Finished in|Done in|took|in)\s*(?:\d+(?:\.\d+)?(?:ms|s|m|h)\s*)+/giu;
const CLOCK = /\b\d{1,2}:\d{2}(?:AM|PM)\b/gu;
const TAIL = 6000;
// Strip first, then cut: stripping after the cut would let the window start shift with the timing's length.
const failureKey = (output: string): string =>
  output.replaceAll(TIMING, "").replaceAll(CLOCK, "").slice(-TAIL);

const isBashResult = (event: ToolResultEvent): event is BashToolResultEvent =>
  event.toolName === "bash";

export default function guard(pi: Pick<ExtensionAPI, "on" | "exec" | "sendMessage">): void {
  let fixTurnSent = false;
  let changed = false;
  let lastFailed = false;
  let failedTree = "";
  // The last failure the agent was told about; the same one again needs the owner, not another fix turn.
  let reminded = "";
  let ownerNoted = false;

  const git: GitOut = async (cwd, args) => {
    const result = await pi.exec("git", args, { cwd, timeout: 10_000 });
    return result.code === 0 ? result.stdout : "";
  };
  const tree = async (cwd: string): Promise<string> => {
    const listed = await git(cwd, ["ls-files", "--others", "--exclude-standard"]);
    const untracked = listed.split("\n").filter((file) => file !== "");
    const contents = untracked.length === 0 ? "" : await git(cwd, ["hash-object", ...untracked]);
    return (await git(cwd, ["diff", "HEAD"])) + untracked.join("\n") + contents;
  };

  pi.on("tool_call", async (event, ctx): Promise<Block | undefined> => {
    const input = toolInput(event.input);
    const { text, written } = writtenBy(event.toolName, input, ctx.cwd);
    changed ||= written.length > 0;
    if (event.toolName === "bash") {
      return bashGate(text, written, ctx.cwd, git);
    }
    if (event.toolName === "eval") {
      return evalGate(text, written, ctx.cwd);
    }
    return EDIT_TOOLS.has(event.toolName)
      ? (writeGate(written, addedText(input), ctx.cwd, input) ?? codeGate(written, input))
      : undefined;
  });

  const clearAfterOwnGreenCheck = (event: ToolResultEvent): void => {
    if (!isBashResult(event) || event.isError) {
      return;
    }
    const { details } = event;
    if (
      details !== undefined &&
      details.exitCode === undefined &&
      details.timedOut !== true &&
      details.async === undefined &&
      OWN_CHECK.test(strings(toolInput(event.input), ["command"])[0] ?? "")
    ) {
      changed = false;
      lastFailed = false;
      fixTurnSent = false;
    }
  };

  pi.on("tool_result", clearAfterOwnGreenCheck);

  pi.on("agent_end", async (_event, ctx) => {
    if (ctx.agent.kind === "sub") {
      return;
    }
    // The stop after the one fix turn is not re-checked.
    if (fixTurnSent) {
      fixTurnSent = false;
      return;
    }
    if (!changed && (!lastFailed || (await tree(ctx.cwd)) === failedTree)) {
      return;
    }
    changed = false;
    if (!hasCheckScript(ctx.cwd)) {
      ctx.ui.notify(
        "hi-quality-kit: no `check` script in package.json, so `bun run check` did not run. A branch cut from `staging` before the kit commit merged lacks it: merge the kit PR into `staging` and branch again (METHOD §8.2). A project the kit never set up: run init-project.ts.",
        "warning",
      );
      return;
    }
    const result = await pi.exec("bun", ["run", "check"], { cwd: ctx.cwd, timeout: 600_000 });
    if (result.code === 0) {
      lastFailed = false;
      reminded = "";
      ownerNoted = false;
      return;
    }
    lastFailed = true;
    failedTree = await tree(ctx.cwd);
    const raw = `${result.stdout}\n${result.stderr}`.trim();
    const key = failureKey(raw);
    if (key === reminded) {
      if (!ownerNoted) {
        ownerNoted = true;
        ctx.ui.notify(
          "hi-quality-kit: `bun run check` fails with the same output after another change. A fix the agent cannot make (an owner row, a setting only the owner holds) needs the owner; no further reminder follows.",
          "warning",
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
      { triggerTurn: true, deliverAs: "followUp" },
    );
  });
}
