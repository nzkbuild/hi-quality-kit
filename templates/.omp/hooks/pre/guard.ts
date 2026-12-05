// Project guard for the hi-quality-kit method. Loaded by OMP from <project>/.omp/hooks/pre/.
// 1. Edits to lint/type/gate config, package.json, .omp/ and .github/ need the owner's yes (asked in the
//    UI; refused without one), whether made by an edit tool or a bash command that writes.
// 2. Suppressions only in the LINT.md §6 form: `oxlint-disable-next-line <rule> -- <why>`.
// 3. Blocks pushes to main, force pushes, history rewrites and --no-verify.
// 4. After an agent run that edited files, runs `bun run check` and hands any failure back (max 3 rounds).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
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
// A bash command that can write files: redirection (not 2>&1, =>, ->), in-place edits, moves, copies, deletes.
const BASH_WRITE =
  /(^|[^\d&>=-])>|\btee\b|\b(sed|perl)\s[^|;&]*-\w*i\b|\b(mv|cp|rm|ln|truncate|dd|patch|install)\s|\bgit\s+(checkout|restore|apply|stash|mv|rm)\b|\b(npm|bun\s+pm)\s+pkg\s+(set|delete)\b|\bwriteFile|\bBun\.write\b|\bopen\([^)]*["'][wa]/u;
const BLOCKED_GIT = [
  /\bgit\s+push\b[^\n]*\s(-f|--force|--force-with-lease)\b/,
  /\bgit\s+push\b[^\n]*[\s:]main(\s|$)/,
  /\bgit\s+(reset\s+--hard|rebase|filter-branch|filter-repo)\b/,
  /\bgit\s+commit\b[^\n]*--no-verify\b/,
  /\bgit\s+push\b[^\n]*--no-verify\b/,
];
const MAX_ROUNDS = 3;

const block = (reason: string): { block: true; reason: string } => ({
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

export const gitViolation = (command: string): string | undefined =>
  BLOCKED_GIT.find((rule) => rule.test(command))?.source;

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

const hasCheckScript = (cwd: string): boolean => {
  const file = join(cwd, "package.json");
  return existsSync(file) && /"check"\s*:/u.test(readFileSync(file, "utf8"));
};

const approveConfig = async (
  config: string,
  ctx: { hasUI: boolean; ui: { confirm: (title: string, body: string) => Promise<boolean> } },
): Promise<{ block: true; reason: string } | undefined> => {
  const approved =
    ctx.hasUI &&
    (await ctx.ui.confirm(
      "hi-quality-kit: gate config change",
      `The agent wants to change ${config}. Approve only with a DECISIONS row for it.`,
    ));
  return approved
    ? undefined
    : block(
        `${config} is gate config. The owner did not approve this change; write a DECISIONS row and ask.`,
      );
};

export default function guard(pi: HookAPI): void {
  let rounds = 0;
  let changed = false;

  pi.on("tool_call", async (event, ctx): Promise<{ block: true; reason: string } | void> => {
    const input = event.input;
    if (event.toolName === "bash") {
      const command = typeof input["command"] === "string" ? input["command"] : "";
      const rule = gitViolation(command);
      if (rule !== undefined) {
        return block(
          `blocked git command (${rule}). main takes release PRs only; no force push, no history rewrite, no --no-verify.`,
        );
      }
      if (bashWrites(command)) {
        changed = true;
      }
      const config = bashConfigWrite(command);
      return config === undefined ? undefined : approveConfig(config, ctx);
    }
    if (event.toolName !== "edit" && event.toolName !== "write" && event.toolName !== "ast_edit") {
      return;
    }
    changed = true;
    const config = touchedPaths(input).find((file) => guardedConfig(file));
    if (config !== undefined) {
      const refused = await approveConfig(config, ctx);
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
    if (!changed) {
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
      return;
    }
    rounds += 1;
    if (rounds > MAX_ROUNDS) {
      ctx.ui.notify(
        "hi-quality-kit: bun check still failing after 3 rounds; stopping auto-retry.",
        "error",
      );
      rounds = 0;
      return;
    }
    const output = `${result.stdout}\n${result.stderr}`.trim().slice(-6000);
    pi.sendMessage(
      {
        customType: "hi-quality-kit-check",
        content: `\`bun check\` failed after your changes (round ${rounds}/${MAX_ROUNDS}). Fix the root cause; never suppress.\n\n\`\`\`\n${output}\n\`\`\``,
        display: true,
      },
      { triggerTurn: true, deliverAs: "followUp" },
    );
  });
}
