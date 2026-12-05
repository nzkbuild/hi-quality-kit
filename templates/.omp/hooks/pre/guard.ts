// Project guard for the hi-quality-kit method. Loaded by OMP from <project>/.omp/hooks/pre/.
// 1. Gate config (lint, format, types, package.json, CI, ...) may change only when docs/DECISIONS.md has a
//    new row naming the file; kit-managed files (.omp/hooks, .omp/scripts, .omp/kit-lock.json) never.
//    Applies to edit tools and to bash commands that write. Loosening is caught later by gate-ratchet.
// 2. Suppressions only in the LINT.md §6 form: `oxlint-disable-next-line <rule> -- <why>`.
// 3. Blocks pushes to main or from main, force pushes, history rewrites and hook bypasses.
// 4. After a run that changed files, or while the last check failed, runs `bun run check` and hands any
//    failure back (max 3 rounds).
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { HookAPI } from "@oh-my-pi/pi-coding-agent/extensibility/hooks";

// Any suppression marker; allowed ones are filtered out by ALLOWED_SUPPRESSION first.
const SUPPRESSION =
  /(oxlint-disable|eslint-disable|@ts-ignore|@ts-nocheck|@ts-expect-error|noqa|type:\s*ignore)/u;
// LINT.md §6: one line, one named rule, a reason. `@ts-expect-error` needs a description.
const ALLOWED_SUPPRESSION =
  /(oxlint-disable-next-line\s+[\w/@-]+(?:\s*,\s*[\w/@-]+)*\s+--\s+\S.*|@ts-expect-error\s+\S.*|noqa:\s*[A-Z]+\d+.*)$/u;
// Gate config: lint, format, types, boundaries, dead code, hooks, commits, secrets, the `check` script
// (package.json), the guard itself (.omp/) and CI (.github/).
const GUARDED_CONFIG =
  /(^|[\\/])(\.oxlintrc\.json|\.oxfmtrc\.json|tsconfig[^\\/]*\.json|\.dependency-cruiser\.c?js|knip\.jsonc?|lefthook\.yml|commitlint\.config\.[cm]?[jt]s|ruff\.toml|\.gitleaks\.toml|package\.json)$|(^|[\\/])\.(omp|github)([\\/]|$)/u;
// Copied from the kit and pinned by .omp/kit-lock.json: changed only by re-running init-project.ts.
const KIT_MANAGED = /(^|[\\/])\.omp([\\/](hooks|scripts)([\\/]|$)|[\\/]kit-lock\.json$|$)/u;
// A bash command that can write files: redirection (not 2>&1, =>, ->), in-place edits, moves, copies, deletes.
const BASH_WRITE =
  /(^|[^\d&>=-])>|\btee\b|\b(sed|perl)\s[^|;&]*-\w*i\b|\b(mv|cp|rm|ln|truncate|dd|patch|install)\s|\bgit\s+(checkout|restore|apply|stash|mv|rm)\b|\b(npm|bun\s+pm)\s+pkg\s+(set|delete)\b|\bwriteFile|\bBun\.write\b|\bopen\([^)]*["'][wa]/u;
// `git` plus any global options (`-C dir`, `-c key=value`, `--git-dir=...`) before the subcommand.
const GIT = String.raw`\bgit(?:\s+(?:-[Cc]\s+\S+|--?[\w-]+(?:=\S+)?))*\s+`;
const BLOCKED_GIT = [
  new RegExp(
    String.raw`${GIT}push\b[^\n]*\s(-f|--force|--force-with-lease|--force-if-includes)\b`,
    "u",
  ),
  new RegExp(String.raw`${GIT}push\b[^\n]*\s\+\S`, "u"),
  new RegExp(String.raw`${GIT}push\b[^\n]*([\s:]main(\s|$)|refs/heads/main\b)`, "u"),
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

export const addedText = (input: Record<string, unknown>): string => {
  const parts: string[] = [];
  for (const key of ["content", "input", "new_string", "newText", "patch"]) {
    const value = input[key];
    if (typeof value === "string") {
      parts.push(value);
    }
  }
  // hashline edits: keep only added body rows (+...)
  return parts
    .join("\n")
    .split("\n")
    .filter((line) => !line.startsWith("-"))
    .join("\n");
};

export const touchedPaths = (input: Record<string, unknown>): string[] => {
  const found = new Set<string>();
  for (const key of ["path", "file_path", "paths"]) {
    const value = input[key];
    if (typeof value === "string") {
      found.add(value);
    } else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === "string") {
          found.add(item);
        }
      }
    }
  }
  const text = typeof input["input"] === "string" ? input["input"] : "";
  for (const match of text.matchAll(/^\[([^\]#]+)#[0-9A-F]{4}\]/gmu)) {
    if (match[1] !== undefined) {
      found.add(match[1]);
    }
  }
  return [...found];
};

/** A blocked git command's rule; `branch` is the checked-out branch (a push from `main` is blocked too). */
export const gitViolation = (command: string, branch = ""): string | undefined => {
  const rule = BLOCKED_GIT.find((pattern) => pattern.test(command));
  if (rule !== undefined) {
    return rule.source;
  }
  return branch === "main" && PUSH.test(command) ? "push while on main" : undefined;
};

// Suppressions only matter in code; docs (LINT.md) quote them as examples.
export const CODE_FILE = /\.(?:[cm]?[jt]sx?|py)$/u;

export const suppressionViolation = (text: string): string | undefined =>
  text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => SUPPRESSION.test(line) && !ALLOWED_SUPPRESSION.test(line));

export const bashWrites = (command: string): boolean => BASH_WRITE.test(command);

/** First gate-config path a writing bash command names; `npm|bun pm pkg set|delete` writes package.json. */
export const bashConfigWrite = (command: string): string | undefined => {
  if (/\b(npm|bun\s+pm)\s+pkg\s+(set|delete)\b/u.test(command)) {
    return "package.json";
  }
  if (!bashWrites(command)) {
    return undefined;
  }
  return command.split(/[\s'"`;|&<>()=,]+/u).find((token) => GUARDED_CONFIG.test(token));
};

export const guardedConfig = (file: string): boolean => GUARDED_CONFIG.test(file);

export const kitManaged = (file: string): boolean => KIT_MANAGED.test(file);

/** True when `current` DECISIONS.md has a table row, absent from `base`, that names `file`. */
export const decisionCovers = (current: string, base: string, file: string): boolean => {
  const old = new Set(base.split("\n"));
  const names = [file.replace(/^\.\//u, ""), basename(file)];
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
const OWNER_ROW = /^\s*\+?\s*\|.*\|\s*owner\s*\|\s*$/imu;

/** True when text an agent adds would write an owner-signed DECISIONS row. */
export const forgesOwnerRow = (paths: string[], text: string): boolean =>
  paths.some((file) => file.endsWith("DECISIONS.md")) && OWNER_ROW.test(text);

const hasCheckScript = (cwd: string): boolean => {
  const file = join(cwd, "package.json");
  return existsSync(file) && /"check"\s*:/u.test(readFileSync(file, "utf8"));
};

export default function guard(pi: HookAPI): void {
  let rounds = 0;
  let changed = false;
  let lastFailed = false;

  const gitOut = async (cwd: string, args: string[]): Promise<string> => {
    const result = await pi.exec("git", args, { cwd, timeout: 10_000 });
    return result.code === 0 ? result.stdout : "";
  };

  const configGate = async (file: string, cwd: string): Promise<Block | undefined> => {
    if (kitManaged(file)) {
      return block(
        `${file} is kit-managed. Never edit it; re-run the kit's init-project.ts to update it.`,
      );
    }
    const decisions = join(cwd, "docs", "DECISIONS.md");
    const current = existsSync(decisions) ? readFileSync(decisions, "utf8") : "";
    const base = await gitOut(cwd, ["show", "HEAD:docs/DECISIONS.md"]);
    if (decisionCovers(current, base, file)) {
      return undefined;
    }
    return block(
      `${file} is gate config. First add a docs/DECISIONS.md row that names ${file} and says why; ` +
        "only tightening is allowed (gate-ratchet fails any loosening), and get a `reviewer` agent to check the change.",
    );
  };

  const bashGate = async (command: string, cwd: string): Promise<Block | undefined> => {
    const head = PUSH.test(command) ? await gitOut(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]) : "";
    const rule = gitViolation(command, head.trim());
    if (rule !== undefined) {
      return block(
        `blocked git command (${rule}). Work on a branch from staging; main takes release PRs only; no force push, no history rewrite, no hook bypass.`,
      );
    }
    if (!bashWrites(command)) {
      return undefined;
    }
    changed = true;
    const target = command.includes("DECISIONS.md") ? ["DECISIONS.md"] : [];
    if (forgesOwnerRow(target, command.replaceAll("\\n", "\n"))) {
      return block("only the owner writes a DECISIONS row with Who = owner.");
    }
    const config = bashConfigWrite(command);
    return config === undefined ? undefined : configGate(config, cwd);
  };

  pi.on("tool_call", async (event, ctx): Promise<Block | void> => {
    const input = event.input;
    if (event.toolName === "bash") {
      return bashGate(typeof input["command"] === "string" ? input["command"] : "", ctx.cwd);
    }
    if (event.toolName !== "edit" && event.toolName !== "write" && event.toolName !== "ast_edit") {
      return;
    }
    changed = true;
    if (forgesOwnerRow(touchedPaths(input), addedText(input))) {
      return block(
        "only the owner writes a DECISIONS row with Who = owner. Record your own decisions with Who = agent.",
      );
    }
    const config = touchedPaths(input).find((file) => guardedConfig(file));
    if (config !== undefined) {
      const refused = await configGate(config, ctx.cwd);
      if (refused !== undefined) {
        return refused;
      }
    }
    const bad = touchedPaths(input).some((file) => CODE_FILE.test(file))
      ? suppressionViolation(addedText(input))
      : undefined;
    if (bad !== undefined) {
      return block(
        `suppression not in LINT.md §6 form: "${bad}". Fix the code, or use \`// oxlint-disable-next-line <rule> -- <why>\` on that one line.`,
      );
    }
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
