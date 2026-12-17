import { existsSync } from "node:fs";
import nodePath from "node:path";

import type { SessionEntry } from "@oh-my-pi/pi-coding-agent/session/session-entries";

import { KIND_OF_AGENT, evidenceFile, writeEvidence } from "./gates";
import type { Exec } from "./gates";

export const TRACKED_AGENTS: ReadonlySet<string> = new Set(
  KIND_OF_AGENT.keys()
);
const HOST_TRAILER = /^(?:<\/output>|<\/system-notice>|```)$/u;
const REVIEWED = /^Reviewed: (?<sha>[0-9a-f]{40})$/u;
const REPO = /^Repo: (?<path>\/\S.*)$/u;

export const textOf = (
  content: string | ReadonlyArray<{ type: string; text?: string }>
): string =>
  typeof content === "string"
    ? content
    : content.map((part) => part.text ?? "").join("\n");

type Run = {
  id: string;
  jobId: string;
  agent: string;
  output: string;
  resultText: string;
};

const toRun = (item: unknown): Run => {
  const fields = new Map(
    typeof item === "object" && item !== null ? Object.entries(item) : []
  );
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
  const items: unknown = Object.entries(details).find(
    ([name]) => name === key
  )?.[1];
  return Array.isArray(items) ? items.map((item: unknown) => toRun(item)) : [];
};

const linesBeforeHostNotes = (output: string): string[] => {
  const close = output.lastIndexOf("</task-result>");
  return (close === -1 ? output : output.slice(0, close))
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !HOST_TRAILER.test(line));
};

/**
 * The verdict and reviewed sha when an output's last lines are `Reviewed: <sha>` then `Verdict: clean|blocked`; `repo`
 * is the absolute path of an optional `Repo: <path>` line just before them, for a review of another repo.
 */
export const verdictSha = (
  output: string
):
  | { verdict: "clean" | "blocked"; sha: string; repo?: string | undefined }
  | undefined => {
  const tail = linesBeforeHostNotes(output).slice(-3);
  const [reviewed = "", line] = tail.slice(-2);
  const verdict = /^Verdict: (?<verdict>clean|blocked)$/u.exec(line ?? "")
    ?.groups?.["verdict"];
  const sha = REVIEWED.exec(reviewed)?.groups?.["sha"];
  if ((verdict !== "clean" && verdict !== "blocked") || sha === undefined) {
    return undefined;
  }
  const repo = REPO.exec(tail.length === 3 ? (tail[0] ?? "") : "")?.groups?.[
    "path"
  ];
  return { verdict, sha, repo };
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
  return [...runsOf(details, "progress"), ...runsOf(details, "results")].filter(
    (run) => TRACKED_AGENTS.has(run.agent)
  );
};

type Output = { agent: string; output: string };

const trackedOutputs = (
  entry: SessionEntry,
  jobs: ReadonlyMap<string, string>
): Output[] => {
  if (entry.type === "custom_message") {
    const listed = runsOf(entry.details, "jobs");
    const agent =
      listed.length === 1 ? jobs.get(listed[0]?.jobId ?? "") : undefined;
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

export type CleanVerdict = {
  agent: string;
  reviewed: string;
  repo?: string | undefined;
};

/** Clean review verdicts (agent, reviewed HEAD) of the session. */
export const cleanVerdicts = (
  entries: readonly SessionEntry[]
): CleanVerdict[] => {
  const jobs = new Map<string, string>();
  const clean: CleanVerdict[] = [];
  for (const entry of entries) {
    for (const { id, agent } of trackedSpawns(entry)) {
      jobs.set(id, agent);
    }
    for (const { agent, output } of trackedOutputs(entry, jobs)) {
      const result = verdictSha(output);
      if (result?.verdict === "clean") {
        clean.push({ agent, reviewed: result.sha, repo: result.repo });
      }
    }
  }
  return clean;
};

/** The git toplevel of a folder the reviewer named; undefined when it is not inside a repo. */
const toplevel = async (
  exec: Exec,
  folder: string
): Promise<string | undefined> => {
  if (!existsSync(folder)) {
    return undefined;
  }
  const top = await exec("git", ["-C", folder, "rev-parse", "--show-toplevel"]);
  return top.code === 0 ? top.stdout.trim() : undefined;
};

/**
 * Adds an evidence file for each new clean verdict whose commit is the HEAD-ancestor of a checked-out branch: in the
 * repo the verdict names with `Repo: <path>` when that path resolves to a git repo (preferred), else the session's.
 */
export const recordEvidence = async (
  exec: Exec,
  root: string,
  clean: CleanVerdict[]
): Promise<void> => {
  const records = new Map(
    clean.flatMap(({ agent, reviewed, repo }) => {
      const kind = KIND_OF_AGENT.get(agent);
      return kind === undefined
        ? []
        : [
            [
              `${repo ?? ""}\n${evidenceFile(kind, reviewed)}`,
              { kind, reviewed, repo },
            ] as const,
          ];
    })
  );
  await Promise.all(
    [...records.values()].map(async ({ kind, reviewed, repo }) => {
      const onBranch = async (dir: string | undefined): Promise<boolean> => {
        const result = await exec("git", [
          ...(dir === undefined ? [] : ["-C", dir]),
          "merge-base",
          "--is-ancestor",
          reviewed,
          "HEAD",
        ]);
        return result.code === 0;
      };
      const target =
        repo === undefined ? root : ((await toplevel(exec, repo)) ?? root);
      if (existsSync(nodePath.join(target, evidenceFile(kind, reviewed)))) {
        return;
      }
      if (await onBranch(target === root ? undefined : target)) {
        writeEvidence(target, kind, reviewed);
      }
    })
  );
};
