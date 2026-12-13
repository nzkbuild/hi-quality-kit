import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type {
  BashToolResultEvent,
  ExtensionAPI,
  ToolResultEvent,
} from "@oh-my-pi/pi-coding-agent/extensibility/extensions";
import { OWNER_ROW } from "../../scripts/docs-check";
import { CODE_FILE } from "../../scripts/gates";
import {
  colonSections,
  EDIT_TOOLS,
  realPaths,
  replacements,
  repoPath,
  treeWrites,
  evalUnseenWrite,
  strings,
  toolInput,
  unseenWrite,
  withoutDataHeredocs,
  writtenBy,
} from "../../scripts/writes";
import type { ToolInput, UnseenWrite } from "../../scripts/writes";

// Any suppression marker; allowed ones are filtered out by ALLOWED_SUPPRESSION first.
const SUPPRESSION =
  /(oxlint-disable|eslint-disable|@ts-ignore|@ts-nocheck|@ts-expect-error|noqa|type:\s*ignore)/u;
// ~/hi-quality-kit/LINT.md §6: one line, one named rule, a reason. `@ts-expect-error` needs a description.
const ALLOWED_SUPPRESSION =
  /(oxlint-disable-next-line\s+[\w/@-]+(?:\s*,\s*[\w/@-]+)*\s+--\s+\S.*|@ts-expect-error\s+\S.*|noqa:\s*[A-Z]+\d+.*)$/u;
const KIT_MANAGED =
  /^\.omp(\/(hooks|scripts|evidence|agents)(\/|$)|\/kit-lock\.json$|$)|^\.agents\/rules\/[^/]+\.md$/u;
const LEFTHOOK_OFF = /\bLEFTHOOK\w*=/u;
// A word that runs git, also with a path, a `!` magic, or a Python string prefix glued on in an eval cell.
const GIT_WORD = /^(?:.*[/![]|[bfru]{1,2})?git$/iu;
// Git global options that take the next word as their value.
const GIT_VALUE_OPTION =
  /^(?:-[Cc]|--(?:git-dir|work-tree|namespace|exec-path|config-env|super-prefix|attr-source))$/u;
// Short flags whose value may follow in the same word (`-mwip`), per subcommand.
const SHORT_VALUE = new Map(Object.entries({ commit: "mFcCt", merge: "msXF", push: "o" }));
// A `-c` key that rewrites what a later git word does: an alias, a push refspec, a rebasing pull.
const REWRITING_CONFIG = /^(?:alias\.|remote\..*\.(?:push|mirror)$|(?:pull|branch\..*)\.rebase$)/u;
const PROTECTED = new Set(["main", "staging"]);
const SHELL_TEXT = /[\s;&|]/u;
// One shell token: a quoted or escaped piece of a word, an operator that ends a command, a word break, a bare piece.
const SHELL_TOKEN =
  /'([^']*)'?|"((?:[^"\\]|\\.)*)"?|\\(.?)|([;&|()`\n])|([\s<>])|([^\s'"\\;&|()`<>]+)/gsu;
const MAIN_MAY_WRITE = /\.mdx?$|^evidence\//u;
const OWN_CHECK = /^\s*bun run check\s*(?:&&|$)/u;

type Block = { block: true; reason: string };

const block = (reason: string): Block => ({
  block: true,
  reason: `hi-quality-kit: ${reason}`,
});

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

/**
 * The simple commands of shell text as unquoted argv lists. Operators, parentheses, backticks and newlines end a
 * command; `<` and `>` end a word. A word that still holds shell text (`sh -c '…'`, `eval "…"`, `sh("…")` in an
 * eval cell) is split again.
 */
const commands = (text: string): string[][] => {
  const out: string[][] = [[]];
  let word: string | undefined;
  for (const [, single, double, escaped, operator, space, bare] of text.matchAll(SHELL_TOKEN)) {
    if (escaped === "\n") {
      continue;
    }
    if (operator === undefined && space === undefined) {
      word = (word ?? "") + (single ?? double?.replaceAll(/\\(.)/gsu, "$1") ?? escaped ?? bare);
      continue;
    }
    if (word !== undefined) {
      out.at(-1)?.push(word);
    }
    word = undefined;
    if (operator !== undefined) {
      out.push([]);
    }
  }
  // An unclosed quote reads to the end; that word is split again below like any shell text.
  if (word !== undefined) {
    out.at(-1)?.push(word);
  }
  const argvs = out.filter((argv) => argv.length > 0);
  const nested = argvs.flat().filter((part) => SHELL_TEXT.test(part));
  return [...argvs, ...nested.flatMap((part) => commands(part))];
};

type GitCall = { sub: string; args: string[]; config: string[] };

/** Every git run in the argv (any word named git starts one, past wrappers), its `-c` keys and its flags one per word. */
const gitCalls = (argv: string[]): GitCall[] =>
  argv.flatMap((word, start) => {
    if (!GIT_WORD.test(word)) {
      return [];
    }
    const config: string[] = [];
    let at = start + 1;
    for (; argv[at]?.startsWith("-") === true; at++) {
      const option = argv[at] ?? "";
      const attached = /^(?:-c|--config-env=)(.+)$/u.exec(option)?.[1];
      const value = attached ?? (GIT_VALUE_OPTION.test(option) ? (argv[++at] ?? "") : "");
      if (attached !== undefined || option === "-c" || option === "--config-env") {
        config.push((value.split("=")[0] ?? "").toLowerCase());
      }
    }
    const sub = argv[at];
    const args = argv.slice(at + 1).flatMap((arg) => {
      if (!/^-[^-]/u.test(arg)) {
        return [arg];
      }
      const flags: string[] = [];
      for (const flag of arg.slice(1)) {
        flags.push(`-${flag}`);
        if (SHORT_VALUE.get(sub ?? "")?.includes(flag) === true) {
          break;
        }
      }
      return flags;
    });
    return sub === undefined ? [] : [{ sub, args, config }];
  });

// A long option matches any prefix of at least one letter, as git accepts unambiguous abbreviations.
const hasFlag = (args: string[], name: string): boolean =>
  args.some((arg) => {
    const given = arg.split("=")[0] ?? "";
    return name.startsWith("--") ? given.length > 2 && name.startsWith(given) : arg === name;
  });

const pushRule = (args: string[]): string | undefined => {
  const refs = args.filter((arg) => !arg.startsWith("-"));
  if (
    ["-f", "--force", "--force-with-lease", "--force-if-includes"].some((flag) =>
      hasFlag(args, flag),
    ) ||
    refs.some((ref) => ref.startsWith("+"))
  ) {
    return "force push";
  }
  // `--all` and `--mirror` push every branch, main and staging too.
  return hasFlag(args, "--all") ||
    hasFlag(args, "--mirror") ||
    refs.some((ref) => PROTECTED.has((ref.split(":").at(-1) ?? "").replace(/^refs\/heads\//u, "")))
    ? "push to main or staging"
    : undefined;
};

const gitRule = ({ sub, args, config }: GitCall): string | undefined => {
  if (config.some((key) => REWRITING_CONFIG.test(key))) {
    return "a -c key that rewrites a git command";
  }
  if (
    ["rebase", "filter-branch", "filter-repo"].includes(sub) ||
    (sub === "pull" && (hasFlag(args, "-r") || hasFlag(args, "--rebase")))
  ) {
    return "history rewrite";
  }
  if (sub === "reset" && hasFlag(args, "--hard")) {
    return "reset --hard";
  }
  if (hasFlag(args, "--no-verify") || (sub === "commit" && hasFlag(args, "-n"))) {
    return "hook bypass";
  }
  return sub === "push" ? pushRule(args) : undefined;
};

const switchesToProtected = ({ sub, args }: GitCall): boolean => {
  const target = args.find((arg) => arg === "-" || !arg.startsWith("-")) ?? "";
  return (
    (sub === "checkout" || sub === "switch") &&
    !args.includes("--") &&
    (target === "-" || target.startsWith("@{-") || PROTECTED.has(target))
  );
};

const gitRuns = (command: string) => {
  const argvs = commands(withoutDataHeredocs(command));
  return { argvs, calls: argvs.flatMap((argv) => gitCalls(argv)) };
};

/** True when the command runs `git push` in any spelling the guard reads. */
export const pushes = (command: string): boolean =>
  gitRuns(command).calls.some((call) => call.sub === "push");

/** A blocked git command's rule; `branch` is the checked-out branch (a push from `main` or `staging` too). */
export const gitViolation = (command: string, branch = ""): string | undefined => {
  const { argvs, calls } = gitRuns(command);
  if (
    argvs.some((argv) => {
      const line = argv.join(" ");
      return line.toLowerCase().includes("core.hookspath") || LEFTHOOK_OFF.test(line);
    })
  ) {
    return "hook bypass (core.hooksPath or LEFTHOOK)";
  }
  const rule = calls.map((call) => gitRule(call)).find((found) => found !== undefined);
  if (rule !== undefined || !calls.some((call) => call.sub === "push")) {
    return rule;
  }
  if (calls.some((call) => switchesToProtected(call))) {
    return "switch to main|staging and push in one command";
  }
  return PROTECTED.has(branch) ? `push while on ${branch}` : undefined;
};

export const suppressionViolation = (text: string): string | undefined =>
  text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => SUPPRESSION.test(line) && !ALLOWED_SUPPRESSION.test(line));

/** True for a repo-relative path the kit installed at the repo root (`.omp/hooks`, `.omp/scripts`, the lock, `.agents/rules`). */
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

const TEXT_VIA_TOOL =
  "write code with the edit or write tool so the suppression rule sees the text; bash and eval may not write code.";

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

/** Adopted kit files stay read-only; a new project rule file is the project's own. */
const kitGate = (file: string, cwd: string): Block | undefined => {
  if (!kitManaged(file)) {
    return undefined;
  }
  if (file.startsWith(".agents/rules/") && !existsSync(join(cwd, file))) {
    return undefined;
  }
  return block(
    `${file} is kit-managed. Never edit it; re-run the kit's init-project.ts to update it.`,
  );
};

/** The main session writes only Markdown and `evidence/` (and /tmp outside the repo); everything else is a subagent's job. */
export const mainWriteBlock = (paths: string[], input: ToolInput, cwd: string) => {
  const outside = strings(input, ["path", "file_path", "paths"]).filter(
    (file) => file.startsWith("/") && repoPath(file, cwd) === undefined,
  );
  return [...realPaths(paths, cwd), ...outside].some((file) =>
    /^\.{0,2}\//u.test(file)
      ? !/\.mdx?$/u.test(file) && !resolve(cwd, file).startsWith("/tmp/")
      : !MAIN_MAY_WRITE.test(file),
  )
    ? block("main session plans and delegates; spawn a task agent to edit.")
    : undefined;
};

type GitOut = (cwd: string, args: string[]) => Promise<string>;

const kitRefusal = (paths: string[], cwd: string): Block | undefined =>
  paths.map((file) => kitGate(file, cwd)).find((refusal) => refusal !== undefined);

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
    : kitRefusal(real, cwd);
};

const unseenBlock = (unseen: UnseenWrite): Block =>
  "path" in unseen && (isDecisions(unseen.path) || holdsDecisions(unseen.path))
    ? block(
        `${unseen.path || "."}: bash and eval never write docs/DECISIONS.md; edit it with the edit tool, and agents may not write owner rows (Who = owner).`,
      )
    : block(`${"path" in unseen ? unseen.path : unseen.reason}: ${TEXT_VIA_TOOL}`);

/**
 * Bash and eval never write DECISIONS.md, by any name, or by a folder that holds it when a command restores a whole
 * tree (`git checkout <ref> -- docs`): a copy, move or dd brings rows the guard cannot read.
 */
const decisionsWrite = (text: string, written: string[], cwd: string): UnseenWrite | undefined => {
  const path =
    realPaths(written, cwd).find((file) => isDecisions(file)) ??
    realPaths(treeWrites(text, cwd), cwd).find((file) => holdsDecisions(file));
  return path === undefined ? undefined : { path };
};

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
  const real = realPaths(written, cwd);
  const unseen = decisionsWrite(command, written, cwd) ?? unseenWrite(command, cwd);
  return unseen === undefined ? kitRefusal(real, cwd) : unseenBlock(unseen);
};

const evalGate = (code: string, written: string[], cwd: string): Block | undefined => {
  const rule = gitViolation(code);
  if (rule !== undefined) {
    return block(`blocked git command in an eval cell (${rule}). Run git through bash.`);
  }
  const unseen = decisionsWrite(code, written, cwd) ?? evalUnseenWrite(code, written, cwd);
  return unseen === undefined ? kitRefusal(realPaths(written, cwd), cwd) : unseenBlock(unseen);
};

const isBashResult = (event: ToolResultEvent): event is BashToolResultEvent =>
  event.toolName === "bash";

export default function guard(pi: Pick<ExtensionAPI, "on" | "exec" | "sendMessage">): void {
  let fixTurnSent = false;
  let changed = false;
  let lastFailed = false;
  let failedTree = "";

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
    const refusal = ctx.agent.kind === "main" ? mainWriteBlock(written, input, ctx.cwd) : undefined;
    if (refusal !== undefined) {
      return refusal;
    }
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
      return;
    }
    fixTurnSent = true;
    lastFailed = true;
    failedTree = await tree(ctx.cwd);
    const output = `${result.stdout}\n${result.stderr}`.trim().slice(-6000);
    pi.sendMessage(
      {
        customType: "hi-quality-kit-check",
        content: `\`bun run check\` failed. You get this one fix turn; no re-check follows. Fix the root cause; never suppress. The work is done only when \`bun run check\` exits 0; report its result, not partial checks.\n\n\`\`\`\n${output}\n\`\`\``,
        display: true,
      },
      { triggerTurn: true, deliverAs: "followUp" },
    );
  });
}
