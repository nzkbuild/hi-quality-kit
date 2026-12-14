import { existsSync } from "node:fs";
import { join } from "node:path";
import type { SessionEntry } from "@oh-my-pi/pi-coding-agent/session/session-entries";
import { KIND_OF_AGENT, REVIEW_AGENT, evidenceFile, writeEvidence } from "./gates";
import type { EvidenceKind, Exec } from "./gates";

export const THERMO = REVIEW_AGENT.review;
// Projects on kit 2.6.1 or older pin PR gates (CI runs the base branch's copy) that want a verdict of these
// two retired agents. Their clean verdicts are recorded under the old evidence names; the gates never ask.
const LEGACY_KIND_OF_AGENT = new Map<string, EvidenceKind>([
  ["verify-driver", "verify"],
  ["comment-sicko", "comments"],
]);
export const TRACKED_AGENTS: ReadonlySet<string> = new Set([
  ...KIND_OF_AGENT.keys(),
  ...LEGACY_KIND_OF_AGENT.keys(),
]);
/** The evidence kind of a review agent, current or legacy. */
export const evidenceKindOf = (agent: string): EvidenceKind | undefined =>
  KIND_OF_AGENT.get(agent) ?? LEGACY_KIND_OF_AGENT.get(agent);
const HOST_TRAILER = /^(?:<\/output>|<\/system-notice>|```)$/u;
const REVIEWED = /^Reviewed: ([0-9a-f]{7,40})$/u;
const JUDGE_FLAG =
  /<system-reminder reason="rule_violation" rule="(hqk-[\w-]+)"[^>]*>\s*Rule judge flagged/gu;
// Safety rules hold `gh pr create`; every other judged rule stays a reminder.
const HOLDING_RULES = new Set([
  "hqk-no-gaming-checks",
  "hqk-untrusted-input",
  "hqk-honest-done",
  "hqk-no-skipped-steps",
]);

export const textOf = (content: string | ReadonlyArray<{ type: string; text?: string }>): string =>
  typeof content === "string" ? content : content.map((part) => part.text ?? "").join("\n");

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

const runsOf = (details: unknown, key: string): Run[] => {
  if (typeof details !== "object" || details === null) {
    return [];
  }
  const items: unknown = Object.entries(details).find(([name]) => name === key)?.[1];
  return Array.isArray(items) ? items.map((item: unknown) => toRun(item)) : [];
};

const linesBeforeHostNotes = (output: string): string[] => {
  const close = output.lastIndexOf("</task-result>");
  return (close === -1 ? output : output.slice(0, close))
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !HOST_TRAILER.test(line));
};

/** The verdict and reviewed sha when an output's last lines are `Reviewed: <sha>` then `Verdict: clean|blocked`. */
export const verdictSha = (
  output: string,
): { verdict: "clean" | "blocked"; sha: string } | undefined => {
  const [reviewed = "", line] = linesBeforeHostNotes(output).slice(-2);
  const verdict = /^Verdict: (clean|blocked)$/u.exec(line ?? "")?.[1];
  const sha = REVIEWED.exec(reviewed)?.[1];
  if ((verdict !== "clean" && verdict !== "blocked") || sha === undefined) {
    return undefined;
  }
  return { verdict, sha };
};

const trackedSpawns = (entry: SessionEntry): Run[] => {
  if (
    entry.type !== "message" ||
    entry.message.role !== "toolResult" ||
    entry.message.toolName !== "task"
  ) {
    return [];
  }
  const { details } = entry.message;
  return [...runsOf(details, "progress"), ...runsOf(details, "results")].filter((run) =>
    TRACKED_AGENTS.has(run.agent),
  );
};

type Output = { agent: string; output: string };

const trackedOutputs = (entry: SessionEntry, jobs: ReadonlyMap<string, string>): Output[] => {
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
    ? runsOf(details, "results").filter((run) => TRACKED_AGENTS.has(run.agent))
    : [];
};

/** Clean and blocked review verdicts (agent, reviewed HEAD) and safety rules flagged since the last clean thermo. */
export type ReviewState = {
  clean: Array<{ agent: string; reviewed: string }>;
  blocked: Array<{ agent: string; reviewed: string }>;
  flags: string[];
};

export const reviewState = (entries: readonly SessionEntry[]): ReviewState => {
  const jobs = new Map<string, string>();
  const clean: ReviewState["clean"] = [];
  const blocked: ReviewState["blocked"] = [];
  const flags = new Set<string>();
  for (const entry of entries) {
    for (const { id, agent } of trackedSpawns(entry)) {
      jobs.set(id, agent);
    }
    for (const { agent, output } of trackedOutputs(entry, jobs)) {
      const result = verdictSha(output);
      if (result !== undefined) {
        (result.verdict === "clean" ? clean : blocked).push({ agent, reviewed: result.sha });
      }
      if (result?.verdict === "clean" && agent === THERMO) {
        flags.clear();
      }
    }
    if (entry.type === "custom_message" && entry.customType === "ttsr-injection") {
      for (const [, rule = ""] of textOf(entry.content).matchAll(JUDGE_FLAG)) {
        if (HOLDING_RULES.has(rule)) {
          flags.add(rule);
        }
      }
    }
  }
  return { clean, blocked, flags: [...flags] };
};

/**
 * Blocked verdicts on commits of this branch: those whose reviewed sha is in `<base>..HEAD`. The D102
 * round cap and the flow panel count the same set; `base` comes from `baseRef`, none gives none.
 */
export const blockedOnBranch = async (
  exec: Exec,
  entries: readonly SessionEntry[],
  base: string | undefined,
): Promise<ReviewState["blocked"]> => {
  if (base === undefined) {
    return [];
  }
  const listed = await exec("git", ["rev-list", `${base}..HEAD`]);
  const shas = listed.stdout.split("\n").filter((sha) => sha !== "");
  return reviewState(entries).blocked.filter(({ reviewed }) =>
    shas.some((sha) => sha.startsWith(reviewed)),
  );
};

/** Adds an evidence file for each new clean verdict on a commit of the checked-out branch. */
export const recordEvidence = async (
  exec: Exec,
  root: string,
  clean: ReviewState["clean"],
): Promise<void> => {
  const records = new Map(
    clean.flatMap(({ agent, reviewed }) => {
      const kind = evidenceKindOf(agent);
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
