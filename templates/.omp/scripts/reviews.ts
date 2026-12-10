import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { SessionEntry } from "@oh-my-pi/pi-coding-agent/session/session-entries";
import {
  EVIDENCE_DIR,
  KIND_OF_AGENT,
  REVIEW_AGENT,
  evidenceFile,
  git,
  writeEvidence,
  writeEvidenceFile,
} from "./gates";
import type { Exec } from "./gates";

const APPROACH_VERDICT = /^Approach: (approved|rework) (\S+)$/u;
export const THERMO = REVIEW_AGENT.review;
export const APPROACH_AGENT = "approach-reviewer";
const TRACKED: ReadonlySet<string> = new Set([...KIND_OF_AGENT.keys(), APPROACH_AGENT]);
const HOST_TRAILER = /^(?:<\/output>|<\/system-notice>|```)$/u;
const REVIEWED = /^Reviewed: ([0-9a-f]{7,40})$/u;
const JUDGE_FLAG =
  /<system-reminder reason="rule_violation" rule="(hqk-[\w-]+)"[^>]*>\s*Rule judge flagged/gu;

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

/** The reviewed sha when an output's last lines are `Reviewed: <sha>` then `Verdict: clean`. */
export const verdictSha = (output: string): string | undefined => {
  const [reviewed = "", verdict] = linesBeforeHostNotes(output).slice(-2);
  return verdict === "Verdict: clean" ? REVIEWED.exec(reviewed)?.[1] : undefined;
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
    TRACKED.has(run.agent),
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
    ? runsOf(details, "results").filter((run) => TRACKED.has(run.agent))
    : [];
};

/** One approach verdict and when its session entry was written, in unix seconds. */
export type ApproachVerdict = { approved: boolean; at: number };

/** Clean review verdicts (agent, reviewed HEAD), judged kit rules flagged since the last clean thermo, and each branch's last approach verdict. */
export type ReviewState = {
  clean: Array<{ agent: string; reviewed: string }>;
  flags: string[];
  approaches: Map<string, ApproachVerdict>;
};

export const reviewState = (entries: readonly SessionEntry[]): ReviewState => {
  const jobs = new Map<string, string>();
  const clean: ReviewState["clean"] = [];
  const flags = new Set<string>();
  const approaches = new Map<string, ApproachVerdict>();
  for (const entry of entries) {
    for (const { id, agent } of trackedSpawns(entry)) {
      jobs.set(id, agent);
    }
    for (const { agent, output } of trackedOutputs(entry, jobs)) {
      const reviewed = verdictSha(output);
      if (reviewed !== undefined) {
        clean.push({ agent, reviewed });
      }
      if (reviewed !== undefined && agent === THERMO) {
        flags.clear();
      }
      const approach = APPROACH_VERDICT.exec(linesBeforeHostNotes(output).at(-1) ?? "");
      if (agent === APPROACH_AGENT && approach !== null) {
        approaches.set(approach[2] ?? "", {
          approved: approach[1] === "approved",
          at: Date.parse(entry.timestamp) / 1000,
        });
      }
    }
    if (entry.type === "custom_message" && entry.customType === "ttsr-injection") {
      for (const [, rule = ""] of textOf(entry.content).matchAll(JUDGE_FLAG)) {
        flags.add(rule);
      }
    }
  }
  return { clean, flags: [...flags], approaches };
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

/** A branch as checked out now: its name and when git created it, so a branch made again under the same name is a new one. */
export type BranchKey = { branch: string; born: string };

/** The checked-out branch's key; undefined on a detached HEAD or a branch without a reflog. */
export const branchKey = async (exec: Exec): Promise<BranchKey | undefined> => {
  const head = await git(exec, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const branch = head.trim();
  if (branch === "HEAD") {
    return undefined;
  }
  const log = await exec("git", [
    "reflog",
    "show",
    "--date=unix",
    "--format=%gd",
    `refs/heads/${branch}`,
  ]);
  const born = /@\{(\d+)\}$/u.exec(log.stdout.trim().split("\n").at(-1) ?? "")?.[1];
  return born === undefined ? undefined : { branch, born };
};

/** The local approval file of one branch incarnation; `templates/.gitignore` keeps it out of git. */
export const approachFile = ({ branch, born }: BranchKey): string =>
  `${EVIDENCE_DIR}/approach-${encodeURIComponent(branch)}@${born}`;

/** Writes the checked-out branch's approval file when its last verdict approved this incarnation of the branch, and deletes it after a rework. */
export const recordApproach = (
  root: string,
  approaches: ReadonlyMap<string, ApproachVerdict>,
  key: BranchKey,
): void => {
  const verdict = approaches.get(key.branch);
  if (verdict?.approved === true && verdict.at >= Number(key.born)) {
    writeEvidenceFile(root, approachFile(key));
  } else if (verdict?.approved === false) {
    rmSync(join(root, approachFile(key)), { force: true });
  }
};
