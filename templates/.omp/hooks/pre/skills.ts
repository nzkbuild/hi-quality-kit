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
  KIND_OF_AGENT,
  UI_FILE,
  branchDiff,
  editProblem,
  git,
  prKind,
  prProblems,
  productLogic,
  resolveRef,
  riskyLogic,
  testFile,
  writeEvidenceFile,
} from "../../scripts/gates";
import type { Exec, PrKind } from "../../scripts/gates";
import {
  APPROACH_AGENT,
  THERMO,
  approachFile,
  branchKey,
  recordApproach,
  recordEvidence,
  reviewState,
  textOf,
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
  merge: "deslop",
  spec: "product-spec",
  design: "ux-ui",
  audit: "ponytail-audit",
  burnDown: "burn-down",
} as const;

// OMP's plugin cache: every pinned plugin, one version each.
const PLUGIN_CACHE = join(homedir(), ".omp", "plugins", "cache", "plugins");
const PR_CREATE = /\bgh\s+pr\s+create\b/u;
const PR_MERGE = /\bgh\s+pr\s+merge\b(.*)$/mu;
const DESLOPPED = /^Deslop: ([0-9a-f]{7,40})$/u;

const skillRead = (toolName: string, input: ToolInput): string | undefined =>
  toolName === "read"
    ? /^skill:\/\/([\w-]+)/u.exec(strings(input, ["path"])[0] ?? "")?.[1]
    : undefined;

const DESLOP_FIRST = `hi-quality-kit: run the deslop pass (skill://deslop) on the branch diff first, then spawn the ${THERMO} review again.`;
const COMMIT_ALL =
  "hi-quality-kit: `gh pr create` needs every change committed; the gates judge the committed code. Commit, then create the PR.";
const COMMIT_FIRST =
  "hi-quality-kit: commit your changes first, then spawn the review again; reviews judge the committed HEAD.";
const TEST_FIRST =
  "hi-quality-kit: product logic waits for its test (tdd). Write the failing test first and run it; for a change that keeps behavior, run the tests first. Either clears this hold for the session.";
const judgeFlagsOpen = (flags: string[]): string =>
  `hi-quality-kit: the rule judge flagged ${flags.join(", ")} after the last clean review. Fix each against its rule in .agents/rules/, commit, and run the ${THERMO} review again; its clean verdict closes the flags.`;
const approachFirst = (branch: string | undefined): string =>
  branch === undefined
    ? "hi-quality-kit: this code handles money, sign-in or permissions, and an approach is approved per branch. Check out a branch (with its git reflog) first."
    : `hi-quality-kit: this code handles money, sign-in or permissions. Before writing it, spawn the ${APPROACH_AGENT} agent with the branch \`${branch}\` and your plan (what changes, the data it touches, how it fails, the tests); its \`Approach: approved ${branch}\` clears this for the branch.`;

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

/** Blocks `gh pr merge` until every CI check on the PR passed. */
export const mergeGate = async (command: string, exec: Exec): Promise<string | undefined> => {
  const merge = PR_MERGE.exec(command);
  if (merge === null) {
    return undefined;
  }
  const checks = await exec("gh", checksArgs(merge[1] ?? ""));
  return checks.code === 0
    ? undefined
    : `hi-quality-kit: CI is not green on this PR (\`gh pr checks\` exit ${checks.code}). Wait for every check to pass, fix any failure, then merge.\n\n${checks.stdout.slice(-1500)}`;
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

/** The lead skill (AGENTS.md §4) of the job a file edit belongs to. */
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

const approachHold = async (
  exec: Exec,
  cwd: string,
  written: string[],
): Promise<ToolCallEventResult | undefined> => {
  if (!written.some((file) => riskyLogic(file))) {
    return undefined;
  }
  const key = await branchKey(exec);
  return key !== undefined && existsSync(join(cwd, approachFile(key)))
    ? undefined
    : { block: true, reason: approachFirst(key?.branch) };
};

/** True when no tracked file differs from HEAD; a commit through another index leaves the real one stale. */
export const committed = async (exec: Exec): Promise<boolean> => {
  const diff = await exec("git", ["diff", "--name-only", "HEAD", "--"]);
  return diff.code === 0 && diff.stdout.trim() === "";
};

/** Commits named by a `Deslop: <sha>` last line of the agent's own replies, the deslop skill's report ending. */
export const deslopShas = (entries: readonly SessionEntry[]): string[] => [
  ...new Set(
    entries.flatMap((entry) => {
      if (entry.type !== "message" || entry.message.role !== "assistant") {
        return [];
      }
      const last = textOf(entry.message.content).trim().split("\n").at(-1) ?? "";
      const sha = DESLOPPED.exec(last.trim())?.[1];
      return sha === undefined ? [] : [sha];
    }),
  ),
];

/** The local file that remembers a deslop pass on commit `sha`; `templates/.gitignore` keeps it out of git. */
export const deslopFile = (sha: string): string => `${EVIDENCE_DIR}/deslop-${sha}`;

export const recordDeslop = async (
  exec: Exec,
  root: string,
  shas: readonly string[],
): Promise<void> => {
  await Promise.all(
    shas.map(async (sha) => {
      const commit = await exec("git", ["rev-parse", "--verify", "--quiet", `${sha}^{commit}`]);
      if (commit.code === 0) {
        writeEvidenceFile(root, deslopFile(commit.stdout.trim()));
      }
    }),
  );
};

const deslopRan = async (exec: Exec, cwd: string): Promise<boolean> => {
  const head = await exec("git", ["rev-parse", "HEAD"]);
  return head.code === 0 && existsSync(join(cwd, deslopFile(head.stdout.trim())));
};

const touchesCode = async (exec: Exec): Promise<boolean> => {
  const base = (await resolveRef(exec, "staging")) ?? (await resolveRef(exec, "main"));
  if (base === undefined) {
    return true;
  }
  try {
    const { files } = await branchDiff(exec, base, "HEAD");
    return files.some((file) => CODE_FILE.test(file));
  } catch {
    return true;
  }
};

/** Blocks `gh pr create` on an open judge flag, uncommitted work, an oversized feature PR, or the pipeline gates. */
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
    const hold =
      editHold(session, ctx.cwd, written) ?? (await approachHold(exec, ctx.cwd, written));
    if (hold !== undefined) {
      return hold;
    }
    const command = event.toolName === "bash" ? input["command"] : undefined;
    if (event.toolName === "task") {
      const agents = strings(input, ["agent"]);
      if (!agents.some((agent) => KIND_OF_AGENT.has(agent))) {
        return undefined;
      }
      if (
        agents.includes(THERMO) &&
        (await touchesCode(exec)) &&
        !(await deslopRan(exec, ctx.cwd)) &&
        firstHandOver(session, HOOK_SKILLS.merge)
      ) {
        return {
          block: true,
          reason: `${DESLOP_FIRST}${unreadSkillBody(session, HOOK_SKILLS.merge)}`,
        };
      }
      return (await committed(exec)) ? undefined : { block: true, reason: COMMIT_FIRST };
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
    const deslopKey = `${ctx.sessionManager.getSessionId()}:${HOOK_SKILLS.merge}`;
    const hadDeslop = readSkills.has(deslopKey) || handedOver.has(deslopKey);
    await Promise.all([
      recordEvidence(exec, ctx.cwd, state.clean),
      recordDeslop(exec, ctx.cwd, hadDeslop ? deslopShas(ctx.sessionManager.getBranch()) : []),
    ]);
    const key = state.approaches.size > 0 ? await branchKey(exec) : undefined;
    if (key !== undefined) {
      recordApproach(ctx.cwd, state.approaches, key);
    }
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
      additionalContext: `hi-quality-kit: this edit starts a job whose lead skill is ${skill} (AGENTS.md §4). Follow it from now on.\n\n${skillBlock(skill)}`,
    };
  });
}
