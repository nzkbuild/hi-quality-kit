// Skill automation for the hi-quality-kit method. Loaded by OMP from <project>/.omp/hooks/pre/.
// Agents do not open listed skills on their own, so the hook puts them in context at the step that needs them:
// 1. The first successful edit of a code file in a session adds the job's lead skill (AGENTS.md §4) to the context.
// 2. The first thermo-nuclear review spawn of a session is held once to hand over the deslop skill, so deslop
//    runs before the review. `gh pr create` waits for that review's `Verdict: clean` on the committed HEAD.
// 3. `gh pr create` refuses a PR above PR_MAX_LINES changed lines; `gh pr merge` waits until CI is green.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type {
  HookAPI,
  ToolCallEventResult,
  ToolResultEventResult,
} from "@oh-my-pi/pi-coding-agent/extensibility/hooks";
import type { SessionEntry } from "@oh-my-pi/pi-coding-agent/session/session-entries";
import { CODE_FILE, EDIT_TOOLS, strings, toolInput, touchedPaths } from "./guard";

/** Skills the hook injects; doctor checks each resolves. */
export const HOOK_SKILLS = { ui: "ux-ui", code: "tdd", merge: "deslop" } as const;

// OMP's plugin cache: every pinned plugin, one version each.
const PLUGIN_CACHE = join(homedir(), ".omp", "plugins", "cache", "plugins");
const UI_FILE = /\.(?:tsx|jsx|css|html|vue|svelte)$/u;
const PR_CREATE = /\bgh\s+pr\s+create\b/u;
const PR_MERGE = /\bgh\s+pr\s+merge\b(.*)$/mu;
// A PR above this many changed lines is split, or a DECISIONS row on the branch names the branch and says why.
export const PR_MAX_LINES = 400;
// Generated and kit-managed files do not count toward the PR size.
const SIZE_EXEMPT = [":!*.lock", ":!.omp"];
const THERMO = "thermo-nuclear-code-quality-review";
// Closing tags and fences the host adds after a subagent's own last line.
const TRAILER = /^(?:<\/output>|<\/system-notice>|```)$/u;
const REVIEWED = /^Reviewed: ([0-9a-f]{7,40})$/u;

const DESLOP_FIRST = `hi-quality-kit: run the deslop pass below on the branch diff first, then spawn the ${THERMO} review again.`;
const MERGE_REVIEW = `hi-quality-kit: \`gh pr create\` needs the ${THERMO} agent's \`Verdict: clean\` on the current HEAD with nothing uncommitted. Commit, run AGENTS.md §4 "Before merge" in full, then create the PR.`;
const COMMIT_FIRST = `hi-quality-kit: commit your changes first, then spawn the ${THERMO} review; it reviews the committed HEAD.`;

/** Runs a command in the project; the hook passes OMP's `pi.exec`. */
export type Exec = (cmd: string, args: string[]) => Promise<{ code: number; stdout: string }>;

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

/** Changed lines (added + deleted) in `git diff --numstat` output; binary files count 0. */
export const changedLines = (numstat: string): number =>
  numstat
    .split("\n")
    .map((line) => line.split("\t"))
    .reduce(
      (sum, [added = "", deleted = ""]) => sum + (Number(added) || 0) + (Number(deleted) || 0),
      0,
    );

/** The PR base: `--base`/`-B` of the `gh pr create` command, else staging. */
export const prBase = (command: string): string =>
  /(?:--base|-B)[\s=]+(\S+)/u.exec(command)?.[1] ?? "staging";

/** Blocks a PR above PR_MAX_LINES changed lines unless a DECISIONS row added on the branch names the branch. */
export const sizeGate = async (command: string, exec: Exec): Promise<string | undefined> => {
  const base = prBase(command);
  const [numstat, branch, decisions] = await Promise.all([
    exec("git", ["diff", "--numstat", `${base}...HEAD`, "--", ".", ...SIZE_EXEMPT]),
    exec("git", ["rev-parse", "--abbrev-ref", "HEAD"]),
    exec("git", ["diff", `${base}...HEAD`, "--", "docs/DECISIONS.md"]),
  ]);
  if (numstat.code !== 0) {
    return `hi-quality-kit: cannot diff against base \`${base}\`; pass the PR base with --base.`;
  }
  const lines = changedLines(numstat.stdout);
  const name = branch.stdout.trim();
  // A detached HEAD has no branch to name, so no row can approve it.
  const approved =
    name !== "" &&
    name !== "HEAD" &&
    decisions.stdout.split("\n").some((line) => line.startsWith("+|") && line.includes(name));
  return lines <= PR_MAX_LINES || approved
    ? undefined
    : `hi-quality-kit: this PR changes ${lines} lines against \`${base}\` (limit ${PR_MAX_LINES}, lock files and .omp/ not counted). Split it into smaller PRs, or add a docs/DECISIONS.md row naming branch \`${name}\` and why it cannot be split.`;
};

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

/** Job ids the host's task details (progress before the run, results after a sync run) name as thermo runs. */
const thermoSpawns = (entry: SessionEntry): string[] => {
  if (
    entry.type !== "message" ||
    entry.message.role !== "toolResult" ||
    entry.message.toolName !== "task"
  ) {
    return [];
  }
  const { details } = entry.message;
  return [...runsOf(details, "progress"), ...runsOf(details, "results")].flatMap((run) =>
    run.agent === THERMO ? [run.id] : [],
  );
};

/**
 * Outputs of known thermo jobs in one entry. Identity comes from the host's structured details, never from
 * output text, so another agent printing a thermo-looking block does not count.
 */
const thermoOutputs = (entry: SessionEntry, thermoJobs: ReadonlySet<string>): string[] => {
  if (entry.type === "custom_message") {
    const jobs = runsOf(entry.details, "jobs");
    const only = jobs.length === 1 ? (jobs[0]?.jobId ?? "") : "";
    return entry.customType === "async-result" && thermoJobs.has(only)
      ? [textOf(entry.content)]
      : [];
  }
  if (entry.type !== "message" || entry.message.role !== "toolResult") {
    return [];
  }
  const { details, toolName } = entry.message;
  if (toolName === "wait") {
    return runsOf(details, "jobs").flatMap((job) =>
      thermoJobs.has(job.id) ? [job.resultText] : [],
    );
  }
  return toolName === "task"
    ? runsOf(details, "results").flatMap((run) => (run.agent === THERMO ? [run.output] : []))
    : [];
};

/** The HEAD the last thermo-nuclear result reviewed, when that result is `Verdict: clean`. */
export const cleanReviewSha = (entries: readonly SessionEntry[]): string | undefined => {
  const thermoJobs = new Set<string>();
  let sha: string | undefined;
  for (const entry of entries) {
    for (const id of thermoSpawns(entry)) {
      thermoJobs.add(id);
    }
    for (const output of thermoOutputs(entry, thermoJobs)) {
      // A wait on a still-running job carries no output; only a finished result decides.
      if (output !== "") {
        sha = verdictSha(output);
      }
    }
  }
  return sha;
};

const JUDGE_FLAG =
  /<system-reminder reason="rule_violation" rule="(hqk-[\w-]+)"[^>]*>\s*Rule judge flagged/u;

/** Kit rules the judge flagged after the last clean thermo verdict; a new clean review closes them. */
export const judgeFlagsSinceReview = (entries: readonly SessionEntry[]): string[] => {
  const thermoJobs = new Set<string>();
  const open = new Set<string>();
  for (const entry of entries) {
    for (const id of thermoSpawns(entry)) {
      thermoJobs.add(id);
    }
    if (thermoOutputs(entry, thermoJobs).some((output) => verdictSha(output) !== undefined)) {
      open.clear();
    }
    if (entry.type === "custom_message" && entry.customType === "ttsr-injection") {
      const rule = JUDGE_FLAG.exec(textOf(entry.content))?.[1];
      if (rule !== undefined) {
        open.add(rule);
      }
    }
  }
  return [...open];
};

const gitOut = async (exec: Exec, args: string[]): Promise<string> => {
  const result = await exec("git", args);
  return result.stdout.trim();
};

/** True when no tracked file differs from HEAD; the review and PR gates judge only committed work. */
const committed = async (exec: Exec): Promise<boolean> =>
  (await gitOut(exec, ["status", "--porcelain", "--untracked-files=no"])) === "";

/** Blocks `gh pr create` without a clean thermo verdict on the committed HEAD, or above the size cap. */
const createGate = async (
  command: string,
  exec: Exec,
  entries: readonly SessionEntry[],
): Promise<string | undefined> => {
  if (!PR_CREATE.test(command)) {
    return undefined;
  }
  const reviewed = cleanReviewSha(entries);
  if (reviewed === undefined) {
    return MERGE_REVIEW;
  }
  const flags = judgeFlagsSinceReview(entries);
  if (flags.length > 0) {
    return `hi-quality-kit: the rule judge flagged ${flags.join(", ")} after the last clean review. Fix each against its rule in .agents/rules/, commit, and run the thermo-nuclear review again; its clean verdict closes the flags.`;
  }
  const [head, clean, oversize] = await Promise.all([
    gitOut(exec, ["rev-parse", "HEAD"]),
    committed(exec),
    sizeGate(command, exec),
  ]);
  return oversize ?? (head.startsWith(reviewed) && clean ? undefined : MERGE_REVIEW);
};

export default function skills(pi: HookAPI): void {
  // Session id + skill name: one hand-over per skill per session, also when the hook outlives a /new.
  const handedOver = new Set<string>();

  const firstHandOver = (session: string, skill: string): boolean => {
    const key = `${session}:${skill}`;
    if (handedOver.has(key)) {
      return false;
    }
    handedOver.add(key);
    return true;
  };

  pi.on("tool_call", async (event, ctx): Promise<ToolCallEventResult | undefined> => {
    const input = toolInput(event.input);
    const exec: Exec = (cmd, args) => pi.exec(cmd, args, { cwd: ctx.cwd, timeout: 30_000 });
    if (event.toolName === "task") {
      if (!strings(input, ["agent"]).includes(THERMO)) {
        return undefined;
      }
      if (firstHandOver(ctx.sessionManager.getSessionId(), HOOK_SKILLS.merge)) {
        return { block: true, reason: `${DESLOP_FIRST}\n\n${skillBlock(HOOK_SKILLS.merge)}` };
      }
      // The PR gate accepts a verdict only on a clean HEAD, so a review of a dirty tree is wasted spend.
      return (await committed(exec)) ? undefined : { block: true, reason: COMMIT_FIRST };
    }
    const command = event.toolName === "bash" ? input["command"] : undefined;
    if (typeof command !== "string") {
      return undefined;
    }
    const reason =
      (await mergeGate(command, exec)) ??
      (await createGate(command, exec, ctx.sessionManager.getBranch()));
    return reason === undefined ? undefined : { block: true, reason };
  });

  // tool_result, not tool_call: a call the guard blocks never runs, so its skill stays unloaded.
  pi.on("tool_result", (event, ctx): ToolResultEventResult | undefined => {
    if (event.isError === true || !EDIT_TOOLS.has(event.toolName)) {
      return undefined;
    }
    const session = ctx.sessionManager.getSessionId();
    const skill = touchedPaths(toolInput(event.input), ctx.cwd)
      .map((file) => leadSkill(file))
      .find((name) => name !== undefined && firstHandOver(session, name));
    if (skill === undefined) {
      return undefined;
    }
    return {
      additionalContext: `hi-quality-kit: this edit starts a job whose lead skill is ${skill} (AGENTS.md §4). Follow it from now on.\n\n${skillBlock(skill)}`,
    };
  });
}
