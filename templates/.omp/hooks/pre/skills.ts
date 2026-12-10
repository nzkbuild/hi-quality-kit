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
  REVIEW_AGENT,
  UI_FILE,
  branchDiff,
  editProblem,
  evidenceFile,
  git,
  prKind,
  prProblems,
  productLogic,
  resolveRef,
  testFile,
  writeEvidence,
} from "../../scripts/gates";
import type { Exec, PrKind } from "../../scripts/gates";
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
const THERMO = REVIEW_AGENT.review;
// Closing tags and fences the host adds after a subagent's own last line.
const TRAILER = /^(?:<\/output>|<\/system-notice>|```)$/u;
const REVIEWED = /^Reviewed: ([0-9a-f]{7,40})$/u;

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

const textOf = (content: string | ReadonlyArray<{ type: string; text?: string }>): string =>
  typeof content === "string" ? content : content.map((part) => part.text ?? "").join("\n");

/** The string fields of one task run or job the host records in a tool result's details. */
type Run = { id: string; jobId: string; agent: string; output: string; resultText: string };

const toRun = (item: unknown): Run => {
  const fields = new Map(typeof item === "object" && item !== null ? Object.entries(item) : []);
  const text = (key: string): string => {
    const value: unknown = fields.get(key);
    return typeof value === "string" ? value : "";
  };
  return {
    id: text("id"),
    jobId: text("jobId"),
    agent: text("agent"),
    output: text("output"),
    resultText: text("resultText"),
  };
};

/** The runs listed under `key` (progress, results, jobs) in a details object. */
const runsOf = (details: unknown, key: string): Run[] => {
  if (typeof details !== "object" || details === null) {
    return [];
  }
  const items: unknown = Object.entries(details).find(([name]) => name === key)?.[1];
  return Array.isArray(items) ? items.map((item: unknown) => toRun(item)) : [];
};

/** The reviewed sha when an output's last lines are `Reviewed: <sha>` then `Verdict: clean`. */
export const verdictSha = (output: string): string | undefined => {
  // The host closes a job's output with the last </task-result>, then may append its own notes.
  const close = output.lastIndexOf("</task-result>");
  const lines = (close === -1 ? output : output.slice(0, close))
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !TRAILER.test(line));
  const [reviewed = "", verdict] = lines.slice(-2);
  return verdict === "Verdict: clean" ? REVIEWED.exec(reviewed)?.[1] : undefined;
};

/** Review jobs (id, agent) the host's task details name: progress before the run, results after a sync run. */
const reviewSpawns = (entry: SessionEntry): Run[] => {
  if (
    entry.type !== "message" ||
    entry.message.role !== "toolResult" ||
    entry.message.toolName !== "task"
  ) {
    return [];
  }
  const { details } = entry.message;
  return [...runsOf(details, "progress"), ...runsOf(details, "results")].filter((run) =>
    KIND_OF_AGENT.has(run.agent),
  );
};

type Output = { agent: string; output: string };

const reviewOutputs = (entry: SessionEntry, jobs: ReadonlyMap<string, string>): Output[] => {
  if (entry.type === "custom_message") {
    const listed = runsOf(entry.details, "jobs");
    const agent = listed.length === 1 ? jobs.get(listed[0]?.jobId ?? "") : undefined;
    return entry.customType === "async-result" && agent !== undefined
      ? [{ agent, output: textOf(entry.content) }]
      : [];
  }
  if (entry.type !== "message" || entry.message.role !== "toolResult") {
    return [];
  }
  const { details, toolName } = entry.message;
  if (toolName === "wait") {
    return runsOf(details, "jobs").flatMap((job): Output[] => {
      const agent = jobs.get(job.id);
      return agent === undefined ? [] : [{ agent, output: job.resultText }];
    });
  }
  return toolName === "task"
    ? runsOf(details, "results").filter((run) => KIND_OF_AGENT.has(run.agent))
    : [];
};

const JUDGE_FLAG =
  /<system-reminder reason="rule_violation" rule="(hqk-[\w-]+)"[^>]*>\s*Rule judge flagged/gu;

/** Every clean review verdict (agent, reviewed HEAD) and the judged kit rules flagged since the last clean thermo. */
export type ReviewState = { clean: Array<{ agent: string; reviewed: string }>; flags: string[] };

export const reviewState = (entries: readonly SessionEntry[]): ReviewState => {
  const jobs = new Map<string, string>();
  const clean: ReviewState["clean"] = [];
  const flags = new Set<string>();
  for (const entry of entries) {
    for (const { id, agent } of reviewSpawns(entry)) {
      jobs.set(id, agent);
    }
    for (const { agent, output } of reviewOutputs(entry, jobs)) {
      const reviewed = verdictSha(output);
      if (reviewed !== undefined) {
        clean.push({ agent, reviewed });
      }
      if (reviewed !== undefined && agent === THERMO) {
        flags.clear();
      }
    }
    if (entry.type === "custom_message" && entry.customType === "ttsr-injection") {
      for (const [, rule = ""] of textOf(entry.content).matchAll(JUDGE_FLAG)) {
        flags.add(rule);
      }
    }
  }
  return { clean, flags: [...flags] };
};

/** Adds an evidence file for each new clean verdict on a commit of the checked-out branch. */
export const recordEvidence = async (
  exec: Exec,
  root: string,
  clean: ReviewState["clean"],
): Promise<void> => {
  const records = new Map(
    clean.flatMap(({ agent, reviewed }) => {
      const kind = KIND_OF_AGENT.get(agent);
      return kind === undefined
        ? []
        : [[evidenceFile(kind, reviewed), { kind, reviewed }] as const];
    }),
  );
  await Promise.all(
    [...records].map(async ([file, { kind, reviewed }]) => {
      if (existsSync(join(root, file))) {
        return;
      }
      const onBranch = await exec("git", ["merge-base", "--is-ancestor", reviewed, "HEAD"]);
      if (onBranch.code === 0) {
        writeEvidence(root, kind, reviewed);
      }
    }),
  );
};

/** True when no tracked file differs from HEAD; the review and PR gates judge only committed work. */
const committed = async (exec: Exec): Promise<boolean> => {
  const status = await git(exec, ["status", "--porcelain", "--untracked-files=no"]);
  return status.trim() === "";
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
    const hold = editHold(session, ctx.cwd, writtenBy(event.toolName, input, ctx.cwd).written);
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
    await recordEvidence(exec, ctx.cwd, reviewState(ctx.sessionManager.getBranch()).clean);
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
