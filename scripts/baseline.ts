// Measures OMP session transcripts: tokens, cost, tool use, owner asks, guard blocks.
// Usage: bun scripts/baseline.ts [--days N] [--json] [--root DIR]
// Reads every project under DIR (default ~/.omp/agent/sessions). A top-level session is
// <project>/<id>.jsonl; its subagent transcripts sit in <project>/<id>/**.jsonl.
import { homedir } from "node:os";
import { join } from "node:path";

import { asRec, freshRecords, loadTraces, readSessions } from "./baseline-read";
import type { Rec, Session, Trace } from "./baseline-read";
import { renderMarkdown } from "./baseline-report";

export type Bucket = {
  sessions: number;
  turns: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  costUsd: number;
  /** Model calls whose record carries no usage.cost.total: their cost is unknown, not zero. */
  costMissing: number;
  modelCalls: number;
  failedModelCalls: number;
  toolCalls: number;
  toolErrors: number;
  /** Tool results that are errors whose text starts with the guard's `hi-quality-kit:` prefix. */
  guardBlocks: number;
  /** `ask` tool calls: each one interrupts the owner. */
  asks: number;
  subagentSpawns: number;
  compactions: number;
};
export type Key = keyof Bucket;
export type ToolStat = { calls: number; errors: number };
export type Options = { days: number; now: number };
export type Quantiles = {
  count: number;
  median: number | null;
  p90: number | null;
  max: number | null;
};
export type Ranked = {
  id: string;
  project: string;
  costUsd: number;
  turns: number;
  subagentSpawns: number;
  firstPrompt: string;
};
export type Summary = {
  window: { days: number; from: string; to: string };
  counts: { topSessions: number; subagentSessions: number; badLines: number };
  totals: Bucket;
  byDay: Record<string, Bucket>;
  byModel: Record<string, Bucket>;
  byPurpose: Record<string, Bucket>;
  tools: Record<string, ToolStat>;
  /** Top-level session wall time in seconds: first to last record. */
  wallSec: Quantiles;
  subagentWallSec: Quantiles;
  /** Top-level session cost in USD, its subagents included. */
  costUsd: Quantiles;
  topCost: Ranked[];
};

const GUARD_PREFIX = "hi-quality-kit:";
const DAY_MS = 864e5;
const FAILED = new Set(["error", "aborted"]);

const emptyBucket = (): Bucket => ({
  sessions: 0,
  turns: 0,
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  costUsd: 0,
  costMissing: 0,
  modelCalls: 0,
  failedModelCalls: 0,
  toolCalls: 0,
  toolErrors: 0,
  guardBlocks: 0,
  asks: 0,
  subagentSpawns: 0,
  compactions: 0,
});

const num = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) ? v : 0;
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const tsOf = (rec: Rec): number => Date.parse(text(rec["timestamp"]));

export function quantiles(values: number[]): Quantiles {
  if (values.length === 0) {
    return { count: 0, median: null, p90: null, max: null };
  }
  const sorted = values.toSorted((a, b) => a - b);
  const at = (q: number): number =>
    sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ?? 0;
  return {
    count: sorted.length,
    median: at(0.5),
    p90: at(0.9),
    max: sorted.at(-1) ?? 0,
  };
}

const isUserTurn = (rec: Rec): boolean =>
  rec["type"] === "message" && asRec(rec["message"])["role"] === "user";

const isSpawn = (rec: Rec): boolean => {
  if (rec["type"] !== "message") {
    return false;
  }
  const content = asRec(rec["message"])["content"];
  return (
    Array.isArray(content) &&
    content.some(
      (c) => asRec(c)["type"] === "toolCall" && asRec(c)["name"] === "task"
    )
  );
};

function countRecords(traces: Trace[], pred: (rec: Rec) => boolean): number {
  let n = 0;
  for (const t of traces) {
    n += t.records.filter(pred).length;
  }
  return n;
}

const promptText = (content: unknown): string => {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content.map((c) => text(asRec(c)["text"])).join(" ");
  }
  return "";
};

function firstPrompt(records: Rec[]): string {
  for (const rec of records) {
    const m = asRec(rec["message"]);
    if (rec["type"] === "message" && m["role"] === "user") {
      return promptText(m["content"])
        .replaceAll(/\s+/g, " ")
        .trim()
        .slice(0, 120);
    }
  }
  return "";
}

/** Adds one record's usage to every target; returns the USD cost it carried (0 when unknown). */
function applyUsage(targets: Bucket[], rec: Rec): number {
  const usage = asRec(rec["usage"]);
  const cost = asRec(usage["cost"])["total"];
  for (const t of targets) {
    t.input += num(usage["input"]);
    t.output += num(usage["output"]);
    t.cacheRead += num(usage["cacheRead"]);
    t.cacheWrite += num(usage["cacheWrite"]);
    if (typeof cost === "number") {
      t.costUsd += cost;
    } else {
      t.costMissing += 1;
    }
  }
  return typeof cost === "number" ? cost : 0;
}

type Acc = {
  totals: Bucket;
  byDay: Map<string, Bucket>;
  byModel: Map<string, Bucket>;
  byPurpose: Map<string, Bucket>;
  tools: Map<string, ToolStat>;
  callModel: Map<string, string>;
};

function bucketIn(map: Map<string, Bucket>, key: string): Bucket {
  let b = map.get(key);
  if (b === undefined) {
    b = emptyBucket();
    map.set(key, b);
  }
  return b;
}

function targetsFor(
  acc: Acc,
  day: string,
  model?: string,
  purpose?: string
): Bucket[] {
  const out = [acc.totals, bucketIn(acc.byDay, day)];
  if (model !== undefined) {
    out.push(bucketIn(acc.byModel, model));
  }
  if (purpose !== undefined) {
    out.push(bucketIn(acc.byPurpose, purpose));
  }
  return out;
}

const bump = (targets: Bucket[], key: Key, n = 1): void => {
  for (const t of targets) {
    t[key] += n;
  }
};

function toolStat(tools: Map<string, ToolStat>, name: string): ToolStat {
  let stat = tools.get(name);
  if (stat === undefined) {
    stat = { calls: 0, errors: 0 };
    tools.set(name, stat);
  }
  return stat;
}

function visitModelUsage(acc: Acc, rec: Rec, day: string): number {
  const model = text(rec["model"]) || "unknown";
  const t = targetsFor(acc, day, model, text(rec["purpose"]) || "unknown");
  bump(t, "modelCalls");
  if (FAILED.has(text(rec["stopReason"]))) {
    bump(t, "failedModelCalls");
  }
  return applyUsage(t, rec);
}

function visitAssistant(acc: Acc, m: Rec, day: string): number {
  const model = text(m["model"]) || "unknown";
  const t = targetsFor(acc, day, model);
  bump(t, "modelCalls");
  if (FAILED.has(text(m["stopReason"]))) {
    bump(t, "failedModelCalls");
  }
  const content = Array.isArray(m["content"]) ? m["content"] : [];
  for (const item of content) {
    const block = asRec(item);
    if (block["type"] !== "toolCall") {
      continue;
    }
    const name = text(block["name"]);
    acc.callModel.set(text(block["id"]), model);
    bump(t, "toolCalls");
    toolStat(acc.tools, name).calls += 1;
    if (name === "ask") {
      bump(t, "asks");
    }
    if (name === "task") {
      bump(t, "subagentSpawns");
    }
  }
  return applyUsage(t, m);
}

function visitToolResult(acc: Acc, m: Rec, day: string): void {
  const model = acc.callModel.get(text(m["toolCallId"])) ?? "unknown";
  const t = targetsFor(acc, day, model);
  bump(t, "toolErrors");
  toolStat(acc.tools, text(m["toolName"])).errors += 1;
  const content = m["content"];
  const body = Array.isArray(content)
    ? content.map((c) => text(asRec(c)["text"])).join("")
    : "";
  if (body.startsWith(GUARD_PREFIX)) {
    bump(t, "guardBlocks");
  }
}

/** Counts one record into `acc`; returns its cost. */
function visit(acc: Acc, rec: Rec, ts: number): number {
  const day = dayOf(ts);
  const type = text(rec["type"]);
  if (type === "compaction") {
    bump(targetsFor(acc, day), "compactions");
    return 0;
  }
  if (type === "model_usage") {
    return visitModelUsage(acc, rec, day);
  }
  if (type !== "message") {
    return 0;
  }
  const m = asRec(rec["message"]);
  const role = text(m["role"]);
  if (role === "user") {
    bump(targetsFor(acc, day), "turns");
    return 0;
  }
  if (role === "assistant") {
    return visitAssistant(acc, m, day);
  }
  if (role === "toolResult" && m["isError"] === true) {
    visitToolResult(acc, m, day);
  }
  return 0;
}

const spanSec = (times: number[]): number => {
  if (times.length < 2) {
    return 0;
  }
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (const t of times) {
    lo = Math.min(lo, t);
    hi = Math.max(hi, t);
  }
  return (hi - lo) / 1000;
};

const sortedRecord = <T>(m: Map<string, T>): Record<string, T> =>
  Object.fromEntries([...m].toSorted(([a], [b]) => a.localeCompare(b)));

/** Folds one session tree (main file plus subagents) into the accumulators; returns its cost. */
function visitTree(acc: Acc, traces: Trace[]): TreeTally {
  const tally: TreeTally = {
    cost: 0,
    badLines: 0,
    subagents: 0,
    wall: [],
    subWall: [],
  };
  for (const trace of traces) {
    tally.badLines += trace.badLines;
    if (trace.subagent) {
      tally.subagents += 1;
    }
    const times: number[] = [];
    for (const rec of trace.records) {
      const ts = tsOf(rec);
      if (Number.isNaN(ts)) {
        continue;
      }
      times.push(ts);
      tally.cost += visit(acc, rec, ts);
    }
    (trace.subagent ? tally.subWall : tally.wall).push(spanSec(times));
  }
  return tally;
}

type TreeTally = {
  cost: number;
  badLines: number;
  subagents: number;
  wall: number[];
  subWall: number[];
};

/** Aggregates every top-level session that started inside the window. One session is in memory at a time. */
export function summarize(sessions: Session[], opts: Options): Summary {
  const from = opts.now - opts.days * DAY_MS;
  const acc: Acc = {
    totals: emptyBucket(),
    byDay: new Map(),
    byModel: new Map(),
    byPurpose: new Map(),
    tools: new Map(),
    callModel: new Map(),
  };
  const counts = { topSessions: 0, subagentSessions: 0, badLines: 0 };
  const wall: number[] = [];
  const subWall: number[] = [];
  const costs: number[] = [];
  const ranked: Ranked[] = [];

  const seen = new Set<string>();
  const chronological = sessions.toSorted((a, b) => a.id.localeCompare(b.id));
  for (const s of chronological) {
    const traces = loadTraces(s);
    for (const t of traces) {
      t.records = freshRecords(t.records, seen);
    }
    // Subagent folders can hold records older than the session itself; the main file is the session's start.
    let start = Number.POSITIVE_INFINITY;
    for (const rec of traces[0]?.records ?? []) {
      const ts = tsOf(rec);
      if (!Number.isNaN(ts)) {
        start = Math.min(start, ts);
      }
    }
    if (!Number.isFinite(start) || start < from) {
      continue;
    }
    counts.topSessions += 1;
    bump(targetsFor(acc, dayOf(start)), "sessions");

    const tree = visitTree(acc, traces);
    counts.badLines += tree.badLines;
    counts.subagentSessions += tree.subagents;
    wall.push(...tree.wall);
    subWall.push(...tree.subWall);
    costs.push(tree.cost);
    ranked.push({
      id: s.id,
      project: s.project,
      costUsd: tree.cost,
      turns: countRecords(traces, isUserTurn),
      subagentSpawns: countRecords(traces, isSpawn),
      firstPrompt: firstPrompt(traces[0]?.records ?? []),
    });
  }

  ranked.sort((a, b) => b.costUsd - a.costUsd);
  return {
    window: {
      days: opts.days,
      from: new Date(from).toISOString(),
      to: new Date(opts.now).toISOString(),
    },
    counts,
    totals: acc.totals,
    byDay: sortedRecord(acc.byDay),
    byModel: sortedRecord(acc.byModel),
    byPurpose: sortedRecord(acc.byPurpose),
    tools: Object.fromEntries(
      [...acc.tools].toSorted((a, b) => b[1].calls - a[1].calls)
    ),
    wallSec: quantiles(wall),
    subagentWallSec: quantiles(subWall),
    costUsd: quantiles(costs),
    topCost: ranked.slice(0, 5),
  };
}

function parseArgs(argv: string[]): {
  days: number;
  json: boolean;
  root: string;
} {
  const out = {
    days: 14,
    json: false,
    root: join(homedir(), ".omp", "agent", "sessions"),
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = (): string => {
      const v = argv[++i];
      if (v === undefined) {
        throw new Error(`${flag} needs a value`);
      }
      return v;
    };
    if (flag === "--days") {
      out.days = Number(value());
    } else if (flag === "--json") {
      out.json = true;
    } else if (flag === "--root") {
      out.root = value();
    } else {
      throw new Error(`unknown flag ${String(flag)}`);
    }
  }
  if (!Number.isFinite(out.days) || out.days <= 0) {
    throw new Error("--days must be a positive number");
  }
  return out;
}

if (import.meta.main) {
  const opts = parseArgs(Bun.argv.slice(2));
  const summary = summarize(readSessions(opts.root), {
    days: opts.days,
    now: Date.now(),
  });
  process.stdout.write(
    opts.json
      ? `${JSON.stringify(summary, null, 2)}\n`
      : `${renderMarkdown(summary)}\n`
  );
}
