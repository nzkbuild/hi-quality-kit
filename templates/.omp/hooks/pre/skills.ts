// Skill automation for the hi-quality-kit method. Loaded by OMP from <project>/.omp/hooks/pre/.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type {
  HookAPI,
  ToolCallEventResult,
  ToolResultEventResult,
} from "@oh-my-pi/pi-coding-agent/extensibility/hooks";
import type { SessionEntry } from "@oh-my-pi/pi-coding-agent/session/session-entries";
import {
  CODE_FILE,
  EVIDENCE_DIR,
  UI_FILE,
  baseRef,
  editProblem,
  git,
  lines,
  prKind,
  prProblems,
  productLogic,
  resolveRef,
  testFile,
} from "../../scripts/gates";
import type { Exec, PrKind } from "../../scripts/gates";
import {
  THERMO,
  TRACKED_AGENTS,
  blockedOnBranch,
  evidenceKindOf,
  recordEvidence,
  reviewState,
} from "../../scripts/reviews";
import {
  EDIT_TOOLS,
  runsTests,
  strings,
  toolInput,
  touchedPaths,
  writtenBy,
} from "../../scripts/writes";
import type { ToolInput } from "../../scripts/writes";

/** Skills the hook injects; doctor checks each resolves. */
export const HOOK_SKILLS = {
  ui: "ux-ui",
  code: "tdd",
  spec: "product-spec",
  design: "ux-ui",
  audit: "ponytail-audit",
  burnDown: "burn-down",
} as const;

// OMP's plugin cache: every pinned plugin, one version each.
const PLUGIN_CACHE = join(homedir(), ".omp", "plugins", "cache", "plugins");
const PR_CREATE = /\bgh\s+pr\s+create\b/u;
const PR_MERGE = /\bgh\s+pr\s+merge\b(.*)$/mu;

const skillRead = (toolName: string, input: ToolInput): string | undefined =>
  toolName === "read"
    ? /^skill:\/\/([\w-]+)/u.exec(strings(input, ["path"])[0] ?? "")?.[1]
    : undefined;

const COMMIT_ALL =
  "hi-quality-kit: `gh pr create` needs every change committed; the gates judge the committed code. Commit, then create the PR.";
const COMMIT_FIRST =
  "hi-quality-kit: commit your changes first, then spawn the review again; reviews judge the committed HEAD.";
const MAX_ROUNDS = 2;
const roundsReached = (kind: string): string =>
  `hi-quality-kit: the ${MAX_ROUNDS}-round limit (D81, D102) is reached for the ${kind} review on this branch. Do not spawn it again: start a new branch from the base carrying only the part to keep, or a redesign from METHOD §2 step 3, and tell the owner in one line; do not ask (D104).`;
const TEST_FIRST =
  "hi-quality-kit: product logic waits for its test (tdd). Write the failing test first and run it; for a change that keeps behavior, run the tests first. Either clears this hold for the session.";
const judgeFlagsOpen = (flags: string[]): string =>
  `hi-quality-kit: the rule judge flagged ${flags.join(", ")} after the last clean review. Fix each against its rule in .agents/rules/, commit, and run the ${THERMO} review again; its clean verdict closes the flags.`;
/** `gh pr checks` arguments for a `gh pr merge` command: its PR selector and `-R/--repo`, if given. */
export const checksArgs = (mergeArgs: string): string[] => {
  // Only this command's own arguments: stop at the first shell operator.
  const own = mergeArgs.split(/&&|\|\||;|\|/u)[0] ?? "";
  const tokens = own.split(/\s+/u).filter((token) => token !== "");
  const repoAt = tokens.findIndex((token) => token === "-R" || token === "--repo");
  const repo = repoAt === -1 ? [] : ["-R", tokens[repoAt + 1] ?? ""];
  // shortcut: a quoted --body/--subject value can be taken for the selector; checks then fail closed.
  const selector = tokens.find(
    (token, index) => !token.startsWith("-") && (repoAt === -1 || index !== repoAt + 1),
  );
  return ["pr", "checks", ...(selector === undefined ? [] : [selector]), ...repo];
};

// `gh -q` prints the plain lines parsed here; no JSON handling needed.
const JQ_REQUIRED =
  '.[] | select(.type=="required_status_checks") | .parameters.required_status_checks[].context';

/** The status checks the base branch's ruleset requires; none when unreadable or none required. */
const requiredChecks = async (viewArgs: string[], exec: Exec): Promise<string[]> => {
  const view = await exec("gh", [
    ...viewArgs,
    "--json",
    "baseRefName,url",
    "-q",
    '.baseRefName + " " + .url',
  ]);
  const [base = "", url = ""] = view.stdout.trim().split(" ");
  const repo = /github\.com\/([^/]+\/[^/]+)\/pull\//u.exec(url)?.[1];
  if (view.code !== 0 || base === "" || repo === undefined) {
    return [];
  }
  const rules = await exec("gh", [
    "api",
    `repos/${repo}/rules/branches/${base}`,
    "-q",
    JQ_REQUIRED,
  ]);
  return rules.code === 0 ? lines(rules.stdout) : [];
};

const notGreen = (detail: string, out: string): string =>
  `hi-quality-kit: CI is not green on this PR (${detail}). Wait for every check to pass, fix any failure, then merge.\n\n${out.slice(-1500)}`;

/**
 * Blocks `gh pr merge` until the checks the base branch's ruleset requires passed (`gh api .../rules/branches`);
 * when the ruleset cannot be read or requires none, until every check passed.
 */
export const mergeGate = async (command: string, exec: Exec): Promise<string | undefined> => {
  const merge = PR_MERGE.exec(command);
  if (merge === null) {
    return undefined;
  }
  const checksCommand = checksArgs(merge[1] ?? "");
  const required = await requiredChecks(["pr", "view", ...checksCommand.slice(2)], exec);
  if (required.length === 0) {
    const checks = await exec("gh", checksCommand);
    return checks.code === 0
      ? undefined
      : notGreen(`\`gh pr checks\` exit ${checks.code}`, checks.stdout);
  }
  const checks = await exec("gh", [
    ...checksCommand,
    "--json",
    "name,bucket",
    "-q",
    '.[] | .name + "\t" + .bucket',
  ]);
  const passed = new Set(
    lines(checks.stdout)
      .map((line) => line.split("\t"))
      .filter(([, bucket]) => bucket === "pass" || bucket === "skipping")
      .map(([name]) => name),
  );
  const open = required.filter((name) => !passed.has(name));
  return open.length === 0
    ? undefined
    : notGreen(`required checks not passed: ${open.join(", ")}`, checks.stdout);
};

/** The value of a `gh pr create` flag (`--base x`, `--base=x`, `-B x`), unquoted, without an `owner:` prefix. */
export const prFlag = (command: string, names: string[]): string | undefined => {
  const own = command.slice(command.search(PR_CREATE)).split(/&&|\|\||;|\|/u)[0] ?? "";
  const tokens = own.match(/"[^"]*"|'[^']*'|\S+/gu) ?? [];
  const at = tokens.findIndex((token) => names.includes(token.split("=")[0] ?? ""));
  const token = tokens[at] ?? "";
  const raw = token.includes("=") ? token.slice(token.indexOf("=") + 1) : tokens[at + 1];
  return at === -1 || raw === undefined
    ? undefined
    : raw.replaceAll(/^["']|["']$/gu, "").replace(/^[^:]*:/u, "");
};

/** The PR base: `--base`/`-B` of the `gh pr create` command, else staging. */
export const prBase = (command: string): string => prFlag(command, ["--base", "-B"]) ?? "staging";

/** The lead skill of the job a file edit belongs to. */
export const leadSkill = (file: string): string | undefined => {
  if (UI_FILE.test(file)) {
    return HOOK_SKILLS.ui;
  }
  return CODE_FILE.test(file) ? HOOK_SKILLS.code : undefined;
};

/** A skill's SKILL.md body from the plugin cache, at any depth under a plugin's skills/. */
export const skillBody = (name: string, root = PLUGIN_CACHE): string | undefined => {
  if (!existsSync(root)) {
    return undefined;
  }
  // shortcut: first match wins when two plugins ship the same skill name; pick by plugin once names collide.
  const first = new Bun.Glob(`*/skills/**/${name}/SKILL.md`).scanSync(root).next();
  return first.done === true ? undefined : readFileSync(join(root, first.value), "utf8");
};

const skillBlock = (name: string): string =>
  `<skill name="${name}" files="skill://${name}/<file>">\n${skillBody(name) ?? `Read skill://${name}.`}\n</skill>`;

/** True when no tracked file differs from HEAD; a commit through another index leaves the real one stale. */
export const committed = async (exec: Exec): Promise<boolean> => {
  const diff = await exec("git", ["diff", "--name-only", "HEAD", "--"]);
  return diff.code === 0 && diff.stdout.trim() === "";
};

/** Blocks `gh pr create` on an open safety-rule flag, uncommitted work, an oversized feature PR, or the pipeline gates. */
export const createGate = async (
  command: string,
  exec: Exec,
  entries: readonly SessionEntry[],
): Promise<string | undefined> => {
  if (!PR_CREATE.test(command)) {
    return undefined;
  }
  const { flags } = reviewState(entries);
  if (flags.length > 0) {
    return judgeFlagsOpen(flags);
  }
  const named = prBase(command);
  const [current, clean, base] = await Promise.all([
    git(exec, ["rev-parse", "--abbrev-ref", "HEAD"]),
    committed(exec),
    resolveRef(exec, named),
  ]);
  const branch = current.trim();
  if (base === undefined) {
    return `hi-quality-kit: base \`${named}\` not found locally or on origin; fetch it, or pass the PR base with --base.`;
  }
  const head = prFlag(command, ["--head", "-H"]);
  if (head !== undefined && head !== branch) {
    return `hi-quality-kit: run \`gh pr create\` from \`${head}\` itself; the gates judge the checked-out branch.`;
  }
  if (!clean) {
    return COMMIT_ALL;
  }
  const kind = await prKind(exec, base, branch);
  const problems = await prProblems(exec, { kind, base, branch, head: "HEAD" });
  if (problems.length === 0) {
    return undefined;
  }
  const fix: Record<PrKind, string> = {
    release: `Run each gate (METHOD §5), record it in docs/VERIFICATION.md with its evidence, and close every Assumed claim.\n\n${skillBlock(HOOK_SKILLS.audit)}\n\n${skillBlock(HOOK_SKILLS.burnDown)}`,
    feature: `Spawn each named agent on the committed HEAD; the hook adds its clean verdict to ${EVIDENCE_DIR}/. Commit that folder, then create the PR.`,
    "wrong-base": "Retarget the PR with `--base staging`.",
  };
  return `hi-quality-kit: \`gh pr create\` into \`${named}\` is held:\n- ${problems.join("\n- ")}\n${fix[kind]}`;
};

export default function skills(pi: HookAPI): void {
  // Session id + skill name: one hand-over per skill per session, also when the hook outlives a /new.
  const handedOver = new Set<string>();
  const readSkills = new Set<string>();
  const sessionsWithTests = new Set<string>();

  const firstHandOver = (session: string, skill: string): boolean => {
    const key = `${session}:${skill}`;
    if (handedOver.has(key)) {
      return false;
    }
    handedOver.add(key);
    return true;
  };

  const unreadSkillBody = (session: string, skill: string): string =>
    readSkills.has(`${session}:${skill}`) ? "" : `\n\n${skillBlock(skill)}`;

  const handedOverReason = (
    session: string,
    reason: string,
    skill: string,
  ): ToolCallEventResult => ({
    block: true,
    reason: `${reason}${firstHandOver(session, skill) ? unreadSkillBody(session, skill) : ""}`,
  });

  const editHold = (
    session: string,
    cwd: string,
    written: string[],
  ): ToolCallEventResult | undefined => {
    const held = editProblem(cwd, written);
    if (held !== undefined) {
      return handedOverReason(session, `hi-quality-kit: ${held.reason}`, HOOK_SKILLS[held.gate]);
    }
    return !sessionsWithTests.has(session) && written.some((file) => productLogic(file))
      ? handedOverReason(session, TEST_FIRST, HOOK_SKILLS.code)
      : undefined;
  };

  pi.on("tool_call", async (event, ctx): Promise<ToolCallEventResult | undefined> => {
    const input = toolInput(event.input);
    const session = ctx.sessionManager.getSessionId();
    const read = skillRead(event.toolName, input);
    if (read !== undefined) {
      readSkills.add(`${session}:${read}`);
      return undefined;
    }
    const exec: Exec = async (cmd, args) => pi.exec(cmd, args, { cwd: ctx.cwd, timeout: 30_000 });
    const written = writtenBy(event.toolName, input, ctx.cwd).written;
    const hold = editHold(session, ctx.cwd, written);
    if (hold !== undefined) {
      return hold;
    }
    const command = event.toolName === "bash" ? input["command"] : undefined;
    if (event.toolName === "task") {
      const agents = strings(input, ["agent"]).filter((agent) => TRACKED_AGENTS.has(agent));
      if (agents.length === 0) {
        return undefined;
      }
      if (!(await committed(exec))) {
        return { block: true, reason: COMMIT_FIRST };
      }
      const onBranch = await blockedOnBranch(
        exec,
        ctx.sessionManager.getBranch(),
        await baseRef(exec),
      );
      const capped = agents
        .map((agent) => evidenceKindOf(agent))
        .find(
          (kind) =>
            onBranch.filter(({ agent }) => evidenceKindOf(agent) === kind).length >= MAX_ROUNDS,
        );
      if (capped !== undefined) {
        return { block: true, reason: roundsReached(capped) };
      }
      return undefined;
    }
    if (typeof command !== "string") {
      return undefined;
    }
    const reason =
      (await mergeGate(command, exec)) ??
      (await createGate(command, exec, ctx.sessionManager.getBranch()));
    return reason === undefined ? undefined : { block: true, reason };
  });

  // Verdicts arrive in wait results and async deliveries alike; each turn's end sees both.
  pi.on("turn_end", async (_event, ctx) => {
    const exec: Exec = async (cmd, args) => pi.exec(cmd, args, { cwd: ctx.cwd, timeout: 30_000 });
    const state = reviewState(ctx.sessionManager.getBranch());
    await recordEvidence(exec, ctx.cwd, state.clean);
  });

  // tool_result, not tool_call: a call the guard blocks never runs, so its skill stays unloaded.
  pi.on("tool_result", (event, ctx): ToolResultEventResult | undefined => {
    const session = ctx.sessionManager.getSessionId();
    const input = toolInput(event.input);
    if (event.toolName === "bash" && runsTests(strings(input, ["command"])[0] ?? "")) {
      sessionsWithTests.add(session);
    }
    if (event.isError === true || !EDIT_TOOLS.has(event.toolName)) {
      return undefined;
    }
    const paths = touchedPaths(input, ctx.cwd);
    if (paths.some((file) => testFile(file))) {
      sessionsWithTests.add(session);
    }
    const skill = paths
      .map((file) => leadSkill(file))
      .find(
        (name) =>
          name !== undefined &&
          !readSkills.has(`${session}:${name}`) &&
          firstHandOver(session, name),
      );
    if (skill === undefined) {
      return undefined;
    }
    return {
      additionalContext: `hi-quality-kit: this edit starts a job whose lead skill is ${skill}. Follow it from now on.\n\n${skillBlock(skill)}`,
    };
  });
}
