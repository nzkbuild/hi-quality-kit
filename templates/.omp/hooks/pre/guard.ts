import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  BashToolResultEvent,
  HookAPI,
  HookContext,
  ToolResultEvent,
} from "@oh-my-pi/pi-coding-agent/extensibility/hooks";
import { CODE_FILE } from "../../scripts/gates";
import {
  EDIT_TOOLS,
  evalUnseenWrite,
  strings,
  toolInput,
  unseenWrite,
  writtenBy,
} from "../../scripts/writes";
import type { ToolInput, UnseenWrite } from "../../scripts/writes";

// Any suppression marker; allowed ones are filtered out by ALLOWED_SUPPRESSION first.
const SUPPRESSION =
  /(oxlint-disable|eslint-disable|@ts-ignore|@ts-nocheck|@ts-expect-error|noqa|type:\s*ignore)/u;
// LINT.md §6: one line, one named rule, a reason. `@ts-expect-error` needs a description.
const ALLOWED_SUPPRESSION =
  /(oxlint-disable-next-line\s+[\w/@-]+(?:\s*,\s*[\w/@-]+)*\s+--\s+\S.*|@ts-expect-error\s+\S.*|noqa:\s*[A-Z]+\d+.*)$/u;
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
const MAX_ROUNDS = 1;
const OWN_CHECK = /^\s*bun run check\s*(?:&&|$)/u;

type Block = { block: true; reason: string };

const block = (reason: string): Block => ({
  block: true,
  reason: `hi-quality-kit: ${reason}`,
});

export const addedText = (input: ToolInput): string =>
  strings(input, ["content", "input", "new_string", "newText", "patch", "diff", "out"])
    .join("\n")
    .split("\n")
    // hashline and patch edits: drop removed rows (-...) and apply_patch file headers
    .filter((line) => !line.startsWith("-") && !line.startsWith("*** "))
    .join("\n");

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

/** True for a repo-relative path the kit installed at the repo root (`.omp/hooks`, `.omp/scripts`, the lock, `.agents/rules`). */
export const kitManaged = (file: string): boolean => KIT_MANAGED.test(file);

// A DECISIONS row whose Who cell is `owner` unlocks a gate loosening (gate-ratchet); only the owner writes it.
const OWNER_ROW = /\|\s*owner\s*\|/iu;

/** True when text an agent adds would write an owner-signed DECISIONS row. */
export const forgesOwnerRow = (paths: string[], text: string): boolean =>
  paths.some((file) => file.endsWith("DECISIONS.md")) && OWNER_ROW.test(text);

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
        `suppression not in LINT.md §6 form: "${bad}". Fix the code, or use \`// oxlint-disable-next-line <rule> -- <why>\` on that one line.`,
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

type GitOut = (cwd: string, args: string[]) => Promise<string>;

const writeGate = (paths: string[], text: string, cwd: string): Block | undefined =>
  forgesOwnerRow(paths, text)
    ? block(
        "only the owner writes a DECISIONS row with Who = owner. Record your own decisions with Who = agent.",
      )
    : paths.map((file) => kitGate(file, cwd)).find((refusal) => refusal !== undefined);

const unseenBlock = (unseen: UnseenWrite): Block =>
  block(`${"path" in unseen ? unseen.path : unseen.reason}: ${TEXT_VIA_TOOL}`);

const bashGate = async (
  command: string,
  written: string[],
  cwd: string,
  git: GitOut,
): Promise<Block | undefined> => {
  const head = PUSH.test(command) ? await git(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]) : "";
  const rule = gitViolation(command, head.trim());
  if (rule !== undefined) {
    return block(
      `blocked git command (${rule}). Work on a branch from staging; main takes release PRs only; no force push, no history rewrite, no hook bypass.`,
    );
  }
  const unseen = unseenWrite(command, cwd);
  if (unseen !== undefined) {
    return unseenBlock(unseen);
  }
  return written.length === 0
    ? undefined
    : writeGate(written, command.replaceAll(String.raw`\n`, "\n"), cwd);
};

const evalGate = (code: string, written: string[], cwd: string): Block | undefined => {
  const rule = gitViolation(code);
  if (rule !== undefined) {
    return block(`blocked git command in an eval cell (${rule}). Run git through bash.`);
  }
  const unseen = evalUnseenWrite(code, written, cwd);
  return unseen === undefined ? writeGate(written, code, cwd) : unseenBlock(unseen);
};

const isBashResult = (event: ToolResultEvent): event is BashToolResultEvent =>
  event.toolName === "bash";

export default function guard(pi: Pick<HookAPI, "on" | "exec" | "sendMessage">): void {
  let rounds = 0;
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
    if (event.toolName === "bash") {
      return bashGate(text, written, ctx.cwd, git);
    }
    if (event.toolName === "eval") {
      return evalGate(text, written, ctx.cwd);
    }
    return EDIT_TOOLS.has(event.toolName)
      ? (writeGate(written, addedText(input), ctx.cwd) ?? codeGate(written, input))
      : undefined;
  });

  const clearAfterOwnGreenCheck = (event: ToolResultEvent): void => {
    if (!isBashResult(event) || event.isError === true) {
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
      rounds = 0;
    }
  };

  pi.on("tool_result", clearAfterOwnGreenCheck);

  pi.on("agent_end", async (_event, ctx) => {
    // The extension context carries the agent identity; the hooks type predates it.
    const { agent } = ctx as HookContext & { agent?: { kind: "main" | "sub" } };
    if (agent?.kind === "sub") {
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
      rounds = 0;
      lastFailed = false;
      return;
    }
    rounds += 1;
    if (rounds > MAX_ROUNDS) {
      ctx.ui.notify(
        "hi-quality-kit: `bun run check` still failing; stopping auto-retry. The work is NOT done.",
        "error",
      );
      rounds = 0;
      lastFailed = false;
      return;
    }
    lastFailed = true;
    failedTree = await tree(ctx.cwd);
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
