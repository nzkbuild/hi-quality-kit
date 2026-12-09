// Project guard for the hi-quality-kit method. Loaded by OMP from <project>/.omp/hooks/pre/.
// 1. Gate config (lint, format, types, package.json, CI, ...) may change only when docs/DECISIONS.md has a
//    new row naming the file; kit-managed files (.omp/hooks, .omp/scripts, .omp/kit-lock.json) never.
//    Applies to edit tools and to bash commands that write. Loosening is caught later by gate-ratchet.
// 2. Suppressions only in the LINT.md §6 form: `oxlint-disable-next-line <rule> -- <why>`.
// 3. New comments in code only on the no-comments keep list (skill://no-comments).
// 4. Blocks pushes to main or from main, force pushes, history rewrites and hook bypasses.
// 5. After a run that changed files, or while the last check failed, runs `bun run check` and hands any
//    failure back (max 3 rounds).
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { HookAPI } from "@oh-my-pi/pi-coding-agent/extensibility/hooks";
import { CODE_FILE, lineComment } from "../../scripts/gates";
import {
  bashWrites,
  evalPaths,
  evalUnseenWrite,
  repoPath,
  unseenWrite,
  writtenPaths,
} from "../../scripts/shell";

// Any suppression marker; allowed ones are filtered out by ALLOWED_SUPPRESSION first.
const SUPPRESSION =
  /(oxlint-disable|eslint-disable|@ts-ignore|@ts-nocheck|@ts-expect-error|noqa|type:\s*ignore)/u;
// LINT.md §6: one line, one named rule, a reason. `@ts-expect-error` needs a description.
const ALLOWED_SUPPRESSION =
  /(oxlint-disable-next-line\s+[\w/@-]+(?:\s*,\s*[\w/@-]+)*\s+--\s+\S.*|@ts-expect-error\s+\S.*|noqa:\s*[A-Z]+\d+.*)$/u;
// Gate config: lint, format, types, boundaries, dead code, hooks, commits, secrets, the `check` script
// (package.json), the guard itself (.omp/, except the project's own skills in .omp/skills/), the project's
// judged rules (.agents/rules/) and CI (.github/).
const GUARDED_CONFIG =
  /(^|[\\/])(\.oxlintrc\.json|\.oxfmtrc\.json|\.jscpd\.json|tsconfig[^\\/]*\.json|\.dependency-cruiser\.c?js|knip\.jsonc?|lefthook\.yml|commitlint\.config\.[cm]?[jt]s|ruff\.toml|\.gitleaks\.toml|package\.json)$|(^|[\\/])\.omp(?![\\/]skills[\\/])([\\/]|$)|(^|[\\/])\.agents[\\/]rules([\\/]|$)|(^|[\\/])\.github([\\/]|$)/u;
const KIT_MANAGED =
  /^\.omp(\/(hooks|scripts|evidence|agents)(\/|$)|\/kit-lock\.json$|$)|^\.agents\/rules\/[^/]+\.md$/u;
// `git` plus any global options (`-C dir`, `-c key=value`, `--git-dir=...`) before the subcommand.
const GIT = String.raw`\bgit(?:\s+(?:-[Cc]\s+\S+|--?[\w-]+(?:=\S+)?))*\s+`;
const BLOCKED_GIT = [
  new RegExp(
    String.raw`${GIT}push\b[^\n]*\s(-f|--force|--force-with-lease|--force-if-includes)\b`,
    "u",
  ),
  new RegExp(String.raw`${GIT}push\b[^\n]*\s\+\S`, "u"),
  new RegExp(
    String.raw`${GIT}push\b[^\n]*([\s:](main|staging)(\s|$)|refs/heads/(main|staging)\b)`,
    "u",
  ),
  new RegExp(String.raw`${GIT}(reset\s+--hard|rebase|filter-branch|filter-repo)\b`, "u"),
  new RegExp(String.raw`${GIT}(commit|push|merge)\b[^\n]*(--no-verify\b|\s-n(\s|$))`, "u"),
  /\bcore\.hooksPath\b|\bLEFTHOOK(_\w+)?=/u,
];
const PUSH = new RegExp(String.raw`${GIT}push\b`, "u");
const MAX_ROUNDS = 3;

type Block = { block: true; reason: string };

const block = (reason: string): Block => ({
  block: true,
  reason: `hi-quality-kit: ${reason}`,
});

/**
 * The string fields of a tool call. Fields nested in arrays of objects (`edits[].diff`, `edits[].new_string`,
 * `ops[].out`) are lifted to string lists under their own name, so patch-mode and ast_edit bodies are seen.
 */
export type ToolInput = Record<string, string | string[]>;

export const toolInput = (raw: unknown): ToolInput => {
  const out = new Map<string, string | string[]>();
  const push = (key: string, value: string): void => {
    out.set(key, [...[out.get(key) ?? []].flat(), value]);
  };
  for (const [key, value] of Object.entries(typeof raw === "object" && raw !== null ? raw : {})) {
    if (typeof value === "string") {
      out.set(key, value);
    }
    for (const item of Array.isArray(value) ? (value as unknown[]) : []) {
      if (typeof item === "string") {
        push(key, item);
      }
      for (const [field, text] of Object.entries(
        typeof item === "object" && item !== null ? item : {},
      )) {
        if (typeof text === "string") {
          push(field, text);
        }
      }
    }
  }
  return Object.fromEntries(out);
};

/** Tools that write files through their input (the guard reads their paths and added text). */
export const EDIT_TOOLS: ReadonlySet<string> = new Set(["edit", "write", "ast_edit"]);

export const strings = (input: ToolInput, keys: string[]): string[] =>
  keys.flatMap((key) => [input[key] ?? []].flat());

export const addedText = (input: ToolInput): string =>
  strings(input, ["content", "input", "new_string", "newText", "patch", "diff", "out"])
    .join("\n")
    .split("\n")
    // hashline and patch edits: drop removed rows (-...) and apply_patch file headers
    .filter((line) => !line.startsWith("-") && !line.startsWith("*** "))
    .join("\n");

/** Repo-relative paths an edit writes; internal URLs and paths outside the repo are another repo's gates. */
export const touchedPaths = (input: ToolInput, cwd: string): string[] => {
  const found = new Set(strings(input, ["path", "file_path", "paths", "rename"]));
  for (const text of strings(input, ["input"])) {
    for (const match of text.matchAll(
      /^(?:\[([^\]#]+)#[0-9A-F]{4}\]|\*\*\* (?:Add|Update|Delete) File: (.+))$/gmu,
    )) {
      found.add(match[1] ?? match[2] ?? "");
    }
  }
  found.delete("");
  return [...found].flatMap((file) => repoPath(file, cwd) ?? []);
};

const SWITCH = new RegExp(String.raw`${GIT}(checkout|switch)\s+(.*?)\s*(?:;|&&|\|\||\||$|\n)`, "u");
const PREVIOUS_BRANCH = "-";

const switchesToProtected = (segment: string): boolean => {
  const sub = SWITCH.exec(segment);
  if (sub === null) {
    return false;
  }
  const tokens = (sub[2] ?? "")
    .split(/\s+/u)
    .filter((token) => token !== "")
    .map((token) => token.replaceAll(/^["']|["']$/gu, ""));
  if (tokens.includes("--")) {
    return false;
  }
  const [first = ""] = tokens;
  if (first === PREVIOUS_BRANCH) {
    return true;
  }
  const target = tokens.find((token) => !token.startsWith("-")) ?? "";
  return target === "main" || target === "staging";
};

/** A blocked git command's rule; `branch` is the checked-out branch (a push from `main` or `staging` too). */
export const gitViolation = (command: string, branch = ""): string | undefined => {
  const rule = BLOCKED_GIT.find((pattern) => pattern.test(command));
  if (rule !== undefined) {
    return rule.source;
  }
  if (
    PUSH.test(command) &&
    command.split(/&&|\|\||[;|\n]/u).some((segment) => switchesToProtected(segment))
  ) {
    return "switch to main|staging and push in one command";
  }
  return (branch === "main" || branch === "staging") && PUSH.test(command)
    ? `push while on ${branch}`
    : undefined;
};

export const suppressionViolation = (text: string): string | undefined =>
  text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => SUPPRESSION.test(line) && !ALLOWED_SUPPRESSION.test(line));

// The no-comments keep list in the forms a pattern can see: doc comments, license headers, tool
// directives, suppressions (checked by suppressionViolation), and links to the issue, RFC or vendor doc.
const KEPT_COMMENT = new RegExp(
  String.raw`^(\/\*\*|\/\/\/|#!)|SPDX-License-Identifier|@license|Copyright|https?:\/\/|(prettier|oxfmt)-ignore|${SUPPRESSION.source}`,
  "u",
);

/** First added line (hashline `+` stripped) that `bad` flags; lines already in `existing` (the touched files) pass. */
const firstNewLine = (
  text: string,
  existing: string,
  bad: (line: string) => boolean,
): string | undefined => {
  const old = new Set(existing.split("\n").map((line) => line.trim()));
  return text
    .split("\n")
    .map((line) => line.replace(/^\+/u, "").trim())
    .find((line) => !old.has(line) && bad(line));
};

/** First added comment line off the keep list; lines already in `existing` (the touched files) pass. */
export const commentViolation = (
  text: string,
  python: boolean,
  existing = "",
): string | undefined =>
  firstNewLine(text, existing, (line) => {
    const comment = lineComment(line, python);
    return comment !== undefined && !KEPT_COMMENT.test(comment);
  });

export const guardedConfig = (file: string): boolean => GUARDED_CONFIG.test(file);

/** True for a repo-relative path the kit installed at the repo root (`.omp/hooks`, `.omp/scripts`, the lock, `.agents/rules`). */
export const kitManaged = (file: string): boolean => KIT_MANAGED.test(file);

/** True when `current` DECISIONS.md has a table row, absent from `base`, that names `file`. */
export const decisionCovers = (current: string, base: string, file: string): boolean => {
  const old = new Set(base.split("\n"));
  const names = [file, basename(file)];
  return current
    .split("\n")
    .some(
      (line) =>
        /^\|\s*D?\d+\s*\|/u.test(line) &&
        !old.has(line) &&
        names.some((name) => line.includes(name)),
    );
};

// A DECISIONS row whose Who cell is `owner` unlocks a gate loosening (gate-ratchet); only the owner writes it.
const OWNER_ROW = /\|\s*owner\s*\|/iu;

/** True when text an agent adds would write an owner-signed DECISIONS row. */
export const forgesOwnerRow = (paths: string[], text: string): boolean =>
  paths.some((file) => file.endsWith("DECISIONS.md")) && OWNER_ROW.test(text);

const hasCheckScript = (cwd: string): boolean => {
  const file = join(cwd, "package.json");
  return existsSync(file) && /"check"\s*:/u.test(readFileSync(file, "utf8"));
};

// The Markdown the method names; any other new .md file is an unsolicited note. Workspace READMEs and
// changesets are tool conventions, not notes.
const NAMED_MARKDOWN =
  /^(?:(?:apps|packages)\/[^/]+\/)?(README|CLAUDE|AGENTS)\.md$|^docs\/(AFD|ARCHITECTURE|BSD|CAPABILITIES|DBD|DECISIONS|GLOSSARY|IPD|LINT|MIGRATION|PRD|RISKS|RUNBOOK|SECURITY|TRD|VERIFICATION)\.md$|^\.omp\/skills\/|^\.changeset\//u;
// Hedge words. Quoted examples ("…", `…`) are stripped first; capitalised MoSCoW `Should` and `Could` pass,
// and so does the factual "could not".
const HEDGE_MODAL = /\b(?:should|might|could(?! not\b|n't))\b/u;
const HEDGE_PHRASE =
  /\b(?:consider|usually|typically|generally|ideally|perhaps|maybe|probably|arguably|where appropriate|as appropriate|if possible|when possible|try to|feel free|it depends|in most cases|as needed|if needed)\b/iu;
const QUOTED = /"[^"\n]*"|`[^`\n]*`|“[^”\n]*”/gu;

/** First added line with a hedge word; lines already in `existing` (the touched files) pass. */
export const hedgeViolation = (text: string, existing = ""): string | undefined =>
  firstNewLine(text, existing, (line) => {
    const bare = line.replaceAll(QUOTED, "");
    return HEDGE_MODAL.test(bare) || HEDGE_PHRASE.test(bare);
  });

const pluginContent = (file: string, cwd: string): boolean =>
  /^(?:skills|agents|rules|templates\/(?:docs|\.agents\/rules))\//u.test(file) &&
  existsSync(join(cwd, ".omp-plugin", "plugin.json"));

/** A repo-relative path to a new Markdown file that the method does not name and that is not content a plugin source repo ships. */
export const unsolicitedMarkdown = (file: string, cwd: string): boolean =>
  file.endsWith(".md") &&
  !NAMED_MARKDOWN.test(file) &&
  !pluginContent(file, cwd) &&
  !existsSync(join(cwd, file));

const markdownBlock = (file: string): Block =>
  block(
    `${file} is Markdown the method does not name. Put the content in your reply or in a named doc; never write notes, plans, summaries or justifications to files.`,
  );

/** New unnamed Markdown files and hedge words in Markdown an edit tool writes. */
const markdownGate = (paths: string[], input: ToolInput, cwd: string): Block | undefined => {
  const files = paths.filter((file) => file.endsWith(".md"));
  const fresh = files.find((file) => unsolicitedMarkdown(file, cwd));
  if (fresh !== undefined) {
    return markdownBlock(fresh);
  }
  const existing = files
    .map((file) => join(cwd, file))
    .map((file) => (existsSync(file) ? readFileSync(file, "utf8") : ""))
    .join("\n");
  const hedge = files.length > 0 ? hedgeViolation(addedText(input), existing) : undefined;
  return hedge === undefined
    ? undefined
    : block(`hedge word in "${hedge}". State the rule or delete the line (AGENTS.md rule 18).`);
};

const TEXT_VIA_TOOL =
  "write code and Markdown with the edit or write tool, where the suppression, comment and hedge rules see the text; bash and eval may not write their content.";

/** Suppression and comment rules for an edit that touches code files. */
const codeGate = (paths: string[], input: ToolInput, cwd: string): Block | undefined => {
  const code = paths.filter((file) => CODE_FILE.test(file));
  if (code.length === 0) {
    return undefined;
  }
  const text = addedText(input);
  const bad = suppressionViolation(text);
  if (bad !== undefined) {
    return block(
      `suppression not in LINT.md §6 form: "${bad}". Fix the code, or use \`// oxlint-disable-next-line <rule> -- <why>\` on that one line.`,
    );
  }
  const existing = code
    .map((file) => join(cwd, file))
    .map((file) => (existsSync(file) ? readFileSync(file, "utf8") : ""))
    .join("\n");
  const comment = commentViolation(
    text,
    code.every((file) => file.endsWith(".py")),
    existing,
  );
  return comment === undefined
    ? undefined
    : block(
        `comment off the no-comments keep list: "${comment}". Delete it and make the code say it (name, type, test). ` +
          "Kept only: doc comments on public API, license headers, tool directives, and a link to the issue, RFC or vendor doc forcing the behaviour. See skill://no-comments.",
      );
};

type GitOut = (cwd: string, args: string[]) => Promise<string>;

const configGate = async (file: string, cwd: string, git: GitOut): Promise<Block | undefined> => {
  if (kitManaged(file)) {
    if (file.startsWith(".agents/rules/") && !existsSync(join(cwd, file))) {
      return undefined;
    }
    return block(
      `${file} is kit-managed. Never edit it; re-run the kit's init-project.ts to update it.`,
    );
  }
  const decisions = join(cwd, "docs", "DECISIONS.md");
  const current = existsSync(decisions) ? readFileSync(decisions, "utf8") : "";
  const base = await git(cwd, ["show", "HEAD:docs/DECISIONS.md"]);
  if (decisionCovers(current, base, file)) {
    return undefined;
  }
  return block(
    `${file} is gate config. First add a docs/DECISIONS.md row that names ${file} and says why; ` +
      "only tightening is allowed (gate-ratchet fails any loosening), and get a `reviewer` agent to check the change.",
  );
};

/** The first refusal among the gate-config files in `paths`; every one is checked, not only the first. */
const configGates = async (
  paths: string[],
  cwd: string,
  git: GitOut,
): Promise<Block | undefined> => {
  const refusals = await Promise.all(
    paths.flatMap((file) => (guardedConfig(file) ? [configGate(file, cwd, git)] : [])),
  );
  return refusals.find((refusal) => refusal !== undefined);
};

/** Owner-row, new-Markdown and config rules for the repo paths a bash command or eval cell moves or writes. */
const writeGate = async (
  paths: string[],
  text: string,
  cwd: string,
  git: GitOut,
): Promise<Block | undefined> => {
  if (forgesOwnerRow(paths, text)) {
    return block("only the owner writes a DECISIONS row with Who = owner.");
  }
  const markdown = paths.find((file) => unsolicitedMarkdown(file, cwd));
  return markdown === undefined ? configGates(paths, cwd, git) : markdownBlock(markdown);
};

const bashGate = async (command: string, cwd: string, git: GitOut): Promise<Block | undefined> => {
  const head = PUSH.test(command) ? await git(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]) : "";
  const rule = gitViolation(command, head.trim());
  if (rule !== undefined) {
    return block(
      `blocked git command (${rule}). Work on a branch from staging; main takes release PRs only; no force push, no history rewrite, no hook bypass.`,
    );
  }
  if (!bashWrites(command)) {
    return undefined;
  }
  const unseen = unseenWrite(command, cwd);
  if (unseen !== undefined) {
    return block(`${unseen}: ${TEXT_VIA_TOOL}`);
  }
  const moved = writtenPaths(command, cwd).filter((file) => !CODE_FILE.test(file));
  const decisions = command.includes("DECISIONS.md") ? ["DECISIONS.md"] : [];
  const text = command.replaceAll(String.raw`\n`, "\n");
  return writeGate([...moved, ...decisions], text, cwd, git);
};

/** An eval cell: the bash git rules on its text, then the write rules on the paths it writes. */
const evalGate = async (code: string, cwd: string, git: GitOut): Promise<Block | undefined> => {
  const rule = gitViolation(code);
  if (rule !== undefined) {
    return block(`blocked git command in an eval cell (${rule}). Run git through bash.`);
  }
  const unseen = evalUnseenWrite(code, cwd);
  if (unseen !== undefined) {
    return block(`${unseen}: ${TEXT_VIA_TOOL}`);
  }
  const paths = evalPaths(code, cwd).filter((file) => !CODE_FILE.test(file));
  return writeGate(paths, code, cwd, git);
};

/** Owner-row, config, Markdown, suppression and comment rules for an edit tool call. */
const editGate = async (input: ToolInput, cwd: string, git: GitOut): Promise<Block | undefined> => {
  const paths = touchedPaths(input, cwd);
  if (forgesOwnerRow(paths, addedText(input))) {
    return block(
      "only the owner writes a DECISIONS row with Who = owner. Record your own decisions with Who = agent.",
    );
  }
  const refused = await configGates(paths, cwd, git);
  return refused ?? markdownGate(paths, input, cwd) ?? codeGate(paths, input, cwd);
};

const field = (input: ToolInput, key: string): string => {
  const value = input[key];
  return typeof value === "string" ? value : "";
};

export default function guard(pi: HookAPI): void {
  let rounds = 0;
  let changed = false;
  let lastFailed = false;

  const git: GitOut = async (cwd, args) => {
    const result = await pi.exec("git", args, { cwd, timeout: 10_000 });
    return result.code === 0 ? result.stdout : "";
  };

  pi.on("tool_call", async (event, ctx): Promise<Block | undefined> => {
    const input = toolInput(event.input);
    if (event.toolName === "bash") {
      changed ||= bashWrites(field(input, "command"));
      return bashGate(field(input, "command"), ctx.cwd, git);
    }
    if (event.toolName === "eval") {
      changed ||= evalPaths(field(input, "code"), ctx.cwd).length > 0;
      return evalGate(field(input, "code"), ctx.cwd, git);
    }
    if (!EDIT_TOOLS.has(event.toolName)) {
      return undefined;
    }
    changed = true;
    return editGate(input, ctx.cwd, git);
  });

  pi.on("agent_end", async (_event, ctx) => {
    // Re-check while the last check failed: a fix through a formatter or script is not seen as a write.
    if (!changed && !lastFailed) {
      return;
    }
    changed = false;
    if (!hasCheckScript(ctx.cwd)) {
      ctx.ui.notify(
        "hi-quality-kit: no `check` script in package.json; run init-project.ts.",
        "warning",
      );
      return;
    }
    const result = await pi.exec("bun", ["run", "check"], { cwd: ctx.cwd, timeout: 600_000 });
    if (result.code === 0) {
      rounds = 0;
      lastFailed = false;
      return;
    }
    rounds += 1;
    if (rounds > MAX_ROUNDS) {
      ctx.ui.notify(
        "hi-quality-kit: `bun run check` still failing after 3 rounds; stopping auto-retry. The work is NOT done.",
        "error",
      );
      rounds = 0;
      lastFailed = false;
      return;
    }
    lastFailed = true;
    const output = `${result.stdout}\n${result.stderr}`.trim().slice(-6000);
    pi.sendMessage(
      {
        customType: "hi-quality-kit-check",
        content: `\`bun run check\` failed (round ${rounds}/${MAX_ROUNDS}). Fix the root cause; never suppress. The work is done only when \`bun run check\` exits 0; report its result, not partial checks.\n\n\`\`\`\n${output}\n\`\`\``,
        display: true,
      },
      { triggerTurn: true, deliverAs: "followUp" },
    );
  });
}
