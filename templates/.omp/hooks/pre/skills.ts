// Skill automation for the hi-quality-kit method. Loaded by OMP from <project>/.omp/hooks/pre/.
// Agents do not open listed skills on their own, so the hook puts them in context at the step that needs them:
// 1. The first successful edit of a code file in a session adds the job's lead skill (AGENTS.md §4) to the context.
// 2. The first thermo-nuclear review spawn of a session is held once to hand over deslop; every review agent
//    spawn waits for a committed tree.
// 3. Kit projects: product code waits for the PRD and IPD (hands over product-spec), screen code for a passed
//    design gate (hands over ux-ui); each review agent's clean verdict is added to .omp/evidence/.
// 4. `gh pr create` waits for the review verdicts the diff needs (kit projects: .omp/scripts/gates.ts, as CI),
//    no open judge flag and at most PR_MAX_LINES changed lines; `gh pr merge` waits until CI is green.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
  KINDS,
  REVIEW_AGENT,
  UI_FILE,
  editProblem,
  evidenceFile,
  prProblems,
} from "../../scripts/gates";
import type { Exec } from "../../scripts/gates";
import { EDIT_TOOLS, bashPaths, bashWrites, strings, toolInput, touchedPaths } from "./guard";
import type { ToolInput } from "./guard";

/** Skills the hook injects; doctor checks each resolves. */
export const HOOK_SKILLS = { ui: "ux-ui", code: "tdd", merge: "deslop" } as const;

// OMP's plugin cache: every pinned plugin, one version each.
const PLUGIN_CACHE = join(homedir(), ".omp", "plugins", "cache", "plugins");
const PR_CREATE = /\bgh\s+pr\s+create\b/u;
const PR_MERGE = /\bgh\s+pr\s+merge\b(.*)$/mu;
// A PR above this many changed lines is split, or a DECISIONS row on the branch names the branch and says why.
export const PR_MAX_LINES = 400;
// Generated and kit-managed files do not count toward the PR size.
const SIZE_EXEMPT = [":!*.lock", ":!.omp"];
const THERMO = REVIEW_AGENT.review;
const REVIEW_AGENTS: ReadonlySet<string> = new Set(Object.values(REVIEW_AGENT));
// Closing tags and fences the host adds after a subagent's own last line.
const TRAILER = /^(?:<\/output>|<\/system-notice>|```)$/u;
const REVIEWED = /^Reviewed: ([0-9a-f]{7,40})$/u;

const DESLOP_FIRST = `hi-quality-kit: run the deslop pass below on the branch diff first, then spawn the ${THERMO} review again.`;
const MERGE_REVIEW = `hi-quality-kit: \`gh pr create\` needs the ${THERMO} agent's \`Verdict: clean\` on the current code with nothing uncommitted. Commit, run AGENTS.md §4 "Before merge" in full, then create the PR.`;
const COMMIT_FIRST =
  "hi-quality-kit: commit your changes first, then spawn the review again; reviews judge the committed HEAD.";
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

/** Review jobs (id, agent) the host's task details name: progress before the run, results after a sync run. */
const reviewSpawns = (entry: SessionEntry): Array<[string, string]> => {
  if (
    entry.type !== "message" ||
    entry.message.role !== "toolResult" ||
    entry.message.toolName !== "task"
  ) {
    return [];
  }
  const { details } = entry.message;
  return [...runsOf(details, "progress"), ...runsOf(details, "results")].flatMap(
    (run): Array<[string, string]> => (REVIEW_AGENTS.has(run.agent) ? [[run.id, run.agent]] : []),
  );
};

const reviewOutputs = (
  entry: SessionEntry,
  jobs: ReadonlyMap<string, string>,
): Array<[string, string]> => {
  if (entry.type === "custom_message") {
    const listed = runsOf(entry.details, "jobs");
    const agent = listed.length === 1 ? jobs.get(listed[0]?.jobId ?? "") : undefined;
    return entry.customType === "async-result" && agent !== undefined
      ? [[agent, textOf(entry.content)]]
      : [];
  }
  if (entry.type !== "message" || entry.message.role !== "toolResult") {
    return [];
  }
  const { details, toolName } = entry.message;
  if (toolName === "wait") {
    return runsOf(details, "jobs").flatMap((job): Array<[string, string]> => {
      const agent = jobs.get(job.id);
      return agent === undefined ? [] : [[agent, job.resultText]];
    });
  }
  return toolName === "task"
    ? runsOf(details, "results").flatMap((run): Array<[string, string]> =>
        REVIEW_AGENTS.has(run.agent) ? [[run.agent, run.output]] : [],
      )
    : [];
};

const JUDGE_FLAG =
  /<system-reminder reason="rule_violation" rule="(hqk-[\w-]+)"[^>]*>\s*Rule judge flagged/gu;

export type Verdict = { reviewed: string } | "blocked";
export type ReviewState = { verdicts: ReadonlyMap<string, Verdict>; flags: string[] };

export const reviewState = (entries: readonly SessionEntry[]): ReviewState => {
  const jobs = new Map<string, string>();
  const verdicts = new Map<string, Verdict>();
  const flags = new Set<string>();
  for (const entry of entries) {
    for (const [id, agent] of reviewSpawns(entry)) {
      jobs.set(id, agent);
    }
    for (const [agent, output] of reviewOutputs(entry, jobs)) {
      // A wait on a still-running job carries no output; only a finished result decides.
      if (output !== "") {
        const reviewed = verdictSha(output);
        verdicts.set(agent, reviewed === undefined ? "blocked" : { reviewed });
        if (agent === THERMO && reviewed !== undefined) {
          flags.clear();
        }
      }
    }
    if (entry.type === "custom_message" && entry.customType === "ttsr-injection") {
      for (const [, rule = ""] of textOf(entry.content).matchAll(JUDGE_FLAG)) {
        flags.add(rule);
      }
    }
  }
  return { verdicts, flags: [...flags] };
};

export const recordEvidence = async (
  exec: Exec,
  root: string,
  verdicts: ReadonlyMap<string, Verdict>,
): Promise<void> => {
  await Promise.all(
    KINDS.map(async (kind) => {
      const agent = REVIEW_AGENT[kind];
      const verdict = verdicts.get(agent);
      if (
        typeof verdict !== "object" ||
        existsSync(join(root, evidenceFile(kind, verdict.reviewed)))
      ) {
        return;
      }
      const onBranch = await exec("git", ["merge-base", "--is-ancestor", verdict.reviewed, "HEAD"]);
      if (onBranch.code === 0) {
        mkdirSync(join(root, EVIDENCE_DIR), { recursive: true });
        const record = { agent, reviewed: verdict.reviewed };
        writeFileSync(
          join(root, evidenceFile(kind, verdict.reviewed)),
          `${JSON.stringify(record, undefined, 2)}\n`,
        );
      }
    }),
  );
};

const editedPaths = (toolName: string, input: ToolInput, cwd: string): string[] => {
  if (EDIT_TOOLS.has(toolName)) {
    return touchedPaths(input, cwd);
  }
  const command = toolName === "bash" ? input["command"] : undefined;
  return typeof command === "string" && bashWrites(command) ? bashPaths(command, cwd) : [];
};

const isKitProject = (root: string): boolean => existsSync(join(root, ".omp", "kit-lock.json"));

const gitOut = async (exec: Exec, args: string[]): Promise<string> => {
  const result = await exec("git", args);
  return result.stdout.trim();
};

/** True when no tracked file differs from HEAD; the review and PR gates judge only committed work. */
const committed = async (exec: Exec): Promise<boolean> =>
  (await gitOut(exec, ["status", "--porcelain", "--untracked-files=no"])) === "";

const pipelineGate = async (
  command: string,
  exec: Exec,
  root: string,
): Promise<string | undefined> => {
  const base = prBase(command);
  const branch = await gitOut(exec, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const { release, problems } = await prProblems(exec, root, { base, branch, head: "HEAD" });
  if (problems.length === 0) {
    return undefined;
  }
  const fix = release
    ? `Run each gate (METHOD §5), record it in docs/VERIFICATION.md with its evidence, and close every Assumed claim.\n\n${skillBlock("ponytail-audit")}\n\n${skillBlock("burn-down")}`
    : `Spawn each named agent on the committed HEAD; the hook adds its clean verdict to ${EVIDENCE_DIR}/. Commit that folder, then create the PR.`;
  return `hi-quality-kit: \`gh pr create\` into \`${base}\` is held:\n- ${problems.join("\n- ")}\n${fix}`;
};

const sessionReviewGate = async (
  exec: Exec,
  verdicts: ReadonlyMap<string, Verdict>,
): Promise<string | undefined> => {
  const thermo = verdicts.get(THERMO);
  if (typeof thermo !== "object") {
    return MERGE_REVIEW;
  }
  const unchanged = await exec("git", ["diff", "--quiet", thermo.reviewed, "HEAD"]);
  return unchanged.code === 0 ? undefined : MERGE_REVIEW;
};

const createGate = async (
  command: string,
  exec: Exec,
  entries: readonly SessionEntry[],
  root: string,
): Promise<string | undefined> => {
  if (!PR_CREATE.test(command)) {
    return undefined;
  }
  const { verdicts, flags } = reviewState(entries);
  if (flags.length > 0) {
    return judgeFlagsOpen(flags);
  }
  const [clean, oversize] = await Promise.all([committed(exec), sizeGate(command, exec)]);
  if (oversize !== undefined) {
    return oversize;
  }
  if (!clean) {
    return MERGE_REVIEW;
  }
  return isKitProject(root) ? pipelineGate(command, exec, root) : sessionReviewGate(exec, verdicts);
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
    const held = isKitProject(ctx.cwd)
      ? editProblem(ctx.cwd, editedPaths(event.toolName, input, ctx.cwd))
      : undefined;
    if (held !== undefined) {
      const handOver = firstHandOver(ctx.sessionManager.getSessionId(), held.skill)
        ? `\n\n${skillBlock(held.skill)}`
        : "";
      return { block: true, reason: `hi-quality-kit: ${held.reason}${handOver}` };
    }
    const command = event.toolName === "bash" ? input["command"] : undefined;
    if (event.toolName === "task") {
      const agents = strings(input, ["agent"]);
      if (!agents.some((agent) => REVIEW_AGENTS.has(agent))) {
        return undefined;
      }
      if (
        agents.includes(THERMO) &&
        firstHandOver(ctx.sessionManager.getSessionId(), HOOK_SKILLS.merge)
      ) {
        return { block: true, reason: `${DESLOP_FIRST}\n\n${skillBlock(HOOK_SKILLS.merge)}` };
      }
      return (await committed(exec)) ? undefined : { block: true, reason: COMMIT_FIRST };
    }
    if (typeof command !== "string") {
      return undefined;
    }
    const reason =
      (await mergeGate(command, exec)) ??
      (await createGate(command, exec, ctx.sessionManager.getBranch(), ctx.cwd));
    return reason === undefined ? undefined : { block: true, reason };
  });

  // Verdicts arrive in wait results and async deliveries alike; each turn's end sees both.
  pi.on("turn_end", async (_event, ctx) => {
    if (isKitProject(ctx.cwd)) {
      const exec: Exec = (cmd, args) => pi.exec(cmd, args, { cwd: ctx.cwd, timeout: 30_000 });
      await recordEvidence(exec, ctx.cwd, reviewState(ctx.sessionManager.getBranch()).verdicts);
    }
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
