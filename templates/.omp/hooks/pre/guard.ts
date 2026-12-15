import { existsSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import type {
  BashToolResultEvent,
  ExtensionAPI,
  ToolResultEvent,
} from "@oh-my-pi/pi-coding-agent/extensibility/extensions";
import { commandIndex, evalRunsApprove, runsApprove, SPAWNS } from "../../scripts/approve-run";
import { gitRuns, gitViolation, headBranch } from "../../scripts/git-rules";
import type { GitRuns } from "../../scripts/git-rules";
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

/** Files only the owner or the kit's hook writes: DECISIONS.md and the recorded verdicts. */
const PROTECTED = ["docs/decisions.md", ".omp/evidence/"];

/** True for a folder that holds a protected file (`docs`, `.omp`, the repo root). */
const holdsProtected = (file: string): boolean =>
  file === "" || PROTECTED.some((path) => path.startsWith(`${file.toLowerCase()}/`));

const isProtected = (file: string): boolean =>
  isDecisions(file) || file.startsWith(".omp/evidence/");

/** Base names of kit verdicts and owner files, in any folder: `review-<sha>`, `security-<sha>`, `ui-<sha>`, `verify-<sha>`, `decisions.md`. */
const EVIDENCE_NAME = /^(?:(?:review|security|ui|verify)-[0-9a-f]{7,40}|decisions\.md)$/iu;
/** The same names, or the evidence folder, as they appear in command text. */
const VERDICT_TEXT =
  /(?<![\w-])(?:review|security|ui|verify)-[0-9a-f]{7,40}(?![\w.])|\.omp\/evidence/iu;
const EVIDENCE_TEXT = new RegExp(`${VERDICT_TEXT.source}|decisions\\.md`, "iu");
/** A write target name that starts with a verdict prefix and is unresolved (`review-$(git rev-parse HEAD)`). */
const NAME_START = /^(?:review|security|ui|verify)-[0-9a-f]*[$`*?[][^.]*$/iu;
/** A write target that cannot be resolved to one literal path: a variable, command substitution or glob. */
const UNRESOLVED = /[$`*?[]/u;
/** Heredoc bodies are data: keep the line that opens them (`cat <<EOT | tee f`), drop the lines up to the tag. */
const stripHeredocs = (text: string): string =>
  text.replaceAll(/(<<-?\s*["']?(\w+)["']?[^\n]*)\n[\s\S]*?\n\2(?=\n|$)/gu, "$1");
/** A target that names the kit's folder or a verdict, as a path or a name. */
const TARGET_NAMES =
  /\.omp\/(?:evidence|[^/\s]*[*?[])|(?:^|\/)(?:review|security|ui|verify)-[0-9a-f]{7,40}(?![\w.])|decisions\.md/iu;
/** Command substitutions and `name=value` words, whose text can hold a target a variable points at. */
const SUBST_OR_ASSIGN = /\$\([^)]*\)|`[^`]*`|\b\w+=[^\s;&|]*/gu;
const SHELL_NAMES =
  /\.omp\/evidence|(?:^|[\s/=])(?:review|security|ui|verify)-[0-9a-f]{7,40}(?![\w.])|decisions\.md/iu;
/**
 * Write targets read from the command text, before any path is resolved: redirect targets, the destination of
 * cp/mv/install/ln/rsync (last word), and every word of touch/tee/truncate/dd/sponge or an in-place sed/perl.
 * A `cd` into a sibling worktree drops its targets from `written`; this list keeps them.
 */
const writeTargets = (text: string): string[] => {
  const data = stripHeredocs(text);
  // `$(date +%s)` would split on its space; `$X` keeps the word whole and still unresolved.
  const flat = data.replaceAll(/\$\([^)]*\)/gu, "$X");
  // Bash never redirects inside quotes, so quoted prose (`-m 'a <sha> b'`) is not a target; a quote after `>` is one.
  const bare = flat.replaceAll(/(?<!>\s*)"[^"\n]*"|(?<!>\s*)'[^'\n]*'/gu, " ");
  const redirects = [...bare.matchAll(/(?<!&)>{1,2}\s*([^\s;&|)]+)/gu)].map((m) => m[1] ?? "");
  const words = flat.split(/&&|\|\||[;&|\n]/u).flatMap((segment) => {
    const list = segment
      .trim()
      .split(/\s+/u)
      .map((word) => word.replaceAll(/["']/gu, ""))
      .filter(Boolean);
    const [head = ""] = list;
    if (["cp", "mv", "install", "ln", "rsync"].includes(head)) {
      return list.slice(-1);
    }
    if (["touch", "tee", "truncate", "dd", "sponge"].includes(head)) {
      return list.slice(1);
    }
    if ((head === "sed" || head === "perl") && list.some((word) => /^-\S*i/u.test(word))) {
      // The first operand is the script, not a file.
      return list
        .slice(1)
        .filter((word) => !word.startsWith("-"))
        .slice(1);
    }
    return [];
  });
  return [...redirects.map((target) => target.replaceAll(/["']/gu, "")), ...words];
};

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
 * Bash and eval never write a verdict or DECISIONS file, by base name in any folder (a `cd` into a sibling worktree
 * does not help), nor anything in .omp/evidence/. Targets are read from the command text, so a target outside the repo
 * counts too. A write target that cannot be resolved (a variable, substitution or glob) is blocked only when the same
 * command names a verdict, DECISIONS or .omp/evidence. A folder that holds them is blocked when a command restores a
 * whole tree (`git checkout <ref> -- docs`, `cp -r`).
 */
const protectedWrite = (text: string, written: string[], cwd: string): Block | undefined => {
  const code = stripHeredocs(text);
  const targets = writeTargets(text);
  const unresolved = targets.find((target) => UNRESOLVED.test(target));
  const evidenceText = /evidence/iu.test(code);
  const named = targets.some(
    (target) =>
      EVIDENCE_NAME.test(basename(target)) || (evidenceText && NAME_START.test(basename(target))),
  );
  const unresolvedNamed =
    unresolved !== undefined &&
    (TARGET_NAMES.test(unresolved) ||
      [...code.matchAll(SUBST_OR_ASSIGN)].some((m) => SHELL_NAMES.test(m[0])));
  const path =
    realPaths(written, cwd).find(
      (file) => EVIDENCE_NAME.test(basename(file)) || isProtected(file),
    ) ??
    (named || unresolvedNamed ? (unresolved ?? "") : undefined) ??
    realPaths(treeWrites(text, cwd), cwd).find((file) => holdsProtected(file));
  return path === undefined
    ? undefined
    : block(
        `${path || "."}: bash and eval never write a verdict file (review-, security-, ui-, verify-), DECISIONS.md or anything in .omp/evidence/. Name write targets literally. The kit's hook records verdicts after a task-spawned reviewer; edit DECISIONS with the edit tool.`,
      );
};

// A patch applier writes the files its patch names, which the guard cannot read from the command.
const PATCH_DENIED = "apply patches with the edit tool so the guard sees the change";
const READ_ONLY_PATCH = /^--(?:check|stat|numstat|summary|dry-run|abort|continue|skip|quit)$/u;

const patchRefusal = (run: GitRuns): Block | undefined => {
  const patches = run.argvs.some((argv) => {
    const at = commandIndex(argv);
    const first = argv[at] ?? "";
    return (
      (first === "patch" || first.endsWith("/patch")) &&
      !argv.some((word) => READ_ONLY_PATCH.test(word))
    );
  });
  const applies = run.calls.some(
    (call) =>
      ["apply", "am"].includes(call.sub) && !call.args.some((arg) => READ_ONLY_PATCH.test(arg)),
  );
  return patches || applies ? block(PATCH_DENIED) : undefined;
};

const RM_TARGET_FLAGS = /^-[a-zA-Z]*[rR]|^--recursive$/u;
const FIND_TEST = /^(?:-|\(|!)/u;

/** True for a path the delete rules fence off: outside the repo, the home folder, or one a variable may name. */
const unsafeTarget = (word: string, root: string): boolean => {
  const home = homedir();
  const swapped = word.replace(/^~(?=\/|$)/u, home).replace(/^\$HOME\b/u, home);
  const target = resolve(root, swapped);
  const inside = relative(root, target);
  const outside =
    (inside.startsWith("..") || isAbsolute(inside)) && !target.startsWith(`${tmpdir()}/`);
  return /[$`]/u.test(swapped) || outside || target === home;
};

/** The paths a `find` starts from (the words before its first test); none means the current folder. */
const findStarts = (argv: string[]): string[] | undefined => {
  const at = argv.findIndex((word) => word === "find" || word.endsWith("/find"));
  let rest = argv.slice(at + 1);
  // Leading options: -H -L -P -O<n> -D <debugopts>.
  while (/^-(?:[HLP]|O\d?)$/u.test(rest[0] ?? "") || rest[0] === "-D") {
    rest = rest.slice(rest[0] === "-D" ? 2 : 1);
  }
  const end = rest.findIndex((word) => FIND_TEST.test(word));
  return at === -1 ? undefined : rest.slice(0, end === -1 ? rest.length : end);
};

/** The repo root, `.git`, a bare glob, or any path `unsafeTarget` fences off. */
const badOperand = (word: string, root: string): boolean => {
  const home = homedir();
  const inside = relative(
    root,
    resolve(root, word.replace(/^~(?=\/|$)/u, home).replace(/^\$HOME\b/u, home)),
  );
  return (
    unsafeTarget(word, root) ||
    ["", ".git", "*", ".*"].includes(inside) ||
    inside.startsWith(".git/")
  );
};

/** The word that makes one command a destructive delete, if any. */
const doomedWord = (argv: string[], root: string): string | undefined => {
  const starts = findStarts(argv);
  const badStart = starts?.find((word) => unsafeTarget(word, root));
  if (badStart !== undefined && argv.includes("-delete")) {
    return badStart;
  }
  const at = argv.findIndex((word) => word === "rm" || word.endsWith("/rm"));
  const args = at === -1 ? [] : argv.slice(at + 1);
  if (!args.some((word) => RM_TARGET_FLAGS.test(word))) {
    return undefined;
  }
  const operands = args.filter((arg) => !arg.startsWith("-"));
  // `{}` or no operand at all (xargs-fed) is unresolved. Covered: a `find` whose start is outside the repo. Not covered: a start of `.git` or the repo root itself.
  if (
    (operands.length === 0 || operands.includes("{}")) &&
    (starts === undefined || badStart !== undefined)
  ) {
    return badStart ?? "{}";
  }
  return operands.find((word) => word !== "{}" && badOperand(word, root));
};

/** A recursive `rm` aimed at the repo root, the home folder, `.git`, anything outside the repo, or a variable it cannot resolve. */
const destructiveDelete = (argvs: string[][], cwd: string): string | undefined => {
  const root = resolve(cwd);
  return argvs.map((argv) => doomedWord(argv, root)).find((word) => word !== undefined);
};

const APPROVE_DENIED =
  "approve.ts signs an owner DECISIONS row; only the owner runs it, in their own terminal. Agents never run it.";

const bashGate = (command: string, written: string[], cwd: string): Block | undefined => {
  const rule = gitViolation(command, cwd, headBranch);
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
  return (
    patchRefusal(gitRuns(command)) ??
    protectedWrite(command, written, cwd) ??
    kitRefusal(realPaths(written, cwd))
  );
};

const evalGate = (code: string, written: string[], cwd: string): Block | undefined => {
  const rule = gitViolation(code, cwd, headBranch);
  if (rule !== undefined) {
    return block(`blocked git command in an eval cell (${rule}). Run git through bash.`);
  }
  if (evalRunsApprove(code)) {
    return block(APPROVE_DENIED);
  }
  // Eval never needs a verdict name, DECISIONS or the evidence folder: fail closed on any mention, read or write.
  if (EVIDENCE_TEXT.test(code)) {
    return block(
      "eval never names a verdict file, DECISIONS.md or .omp/evidence/. Read them with bash.",
    );
  }
  return (
    patchRefusal(SPAWNS.test(code) ? gitRuns(code) : { ...gitRuns(code), argvs: [] }) ??
    protectedWrite(code, written, cwd) ??
    kitRefusal(realPaths(written, cwd))
  );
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

  pi.on("tool_call", (event, ctx): Block | undefined => {
    const input = toolInput(event.input);
    const { text, written } = writtenBy(event.toolName, input, ctx.cwd);
    changed ||= written.length > 0;
    if (event.toolName === "bash") {
      return bashGate(text, written, ctx.cwd);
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
        "hi-quality-kit: no `check` script in package.json, so `bun run check` did not run. A branch cut from `staging` before the kit commit merged lacks it: merge the kit PR into `staging` and branch again (METHOD §6). A project the kit never set up: run init-project.ts.",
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
