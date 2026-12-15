import type { Bucket, Key, Quantiles, Summary } from "./baseline";

const cell = (v: string | number): string => String(v).replaceAll("|", "\\|");
const row = (cells: Array<string | number>): string =>
  `| ${cells.map((c) => cell(c)).join(" | ")} |`;
const table = (head: string[], rows: Array<Array<string | number>>): string =>
  [row(head), row(head.map(() => "---")), ...rows.map((r) => row(r))].join(
    "\n"
  );
const usd = (n: number): string => `$${n.toFixed(2)}`;

type Column = [string, Key];
// Columns that only make sense per day or per session tree, not per model or purpose.
const COLUMNS: Column[] = [
  ["Sessions", "sessions"],
  ["Turns", "turns"],
  ["Input tok", "input"],
  ["Output tok", "output"],
  ["Cache read tok", "cacheRead"],
  ["Cache write tok", "cacheWrite"],
  ["Cost", "costUsd"],
  ["No-cost calls", "costMissing"],
  ["Model calls", "modelCalls"],
  ["Failed calls", "failedModelCalls"],
  ["Tool calls", "toolCalls"],
  ["Tool errors", "toolErrors"],
  ["Guard blocks", "guardBlocks"],
  ["Asks", "asks"],
  ["Spawns", "subagentSpawns"],
  ["Compactions", "compactions"],
];
const SESSION_KEYS = new Set<Key>(["sessions", "turns", "compactions"]);
const PARTIAL: Column[] = COLUMNS.filter(([, k]) => !SESSION_KEYS.has(k));

const cellsFor = (b: Bucket, cols: Column[]): Array<string | number> =>
  cols.map(([, k]) => (k === "costUsd" ? usd(b.costUsd) : b[k]));

const quantileRow = (
  label: string,
  qs: Quantiles,
  fmt: (n: number) => string
): Array<string | number> => [
  label,
  qs.count,
  qs.median === null ? "n/a" : fmt(qs.median),
  qs.p90 === null ? "n/a" : fmt(qs.p90),
  qs.max === null ? "n/a" : fmt(qs.max),
];

const namedRows = (
  rec: Record<string, Bucket>,
  cols: Column[]
): Array<Array<string | number>> => {
  const rows: Array<Array<string | number>> = [];
  for (const [name, b] of Object.entries(rec)) {
    rows.push([name, ...cellsFor(b, cols)]);
  }
  return rows;
};

/** Markdown report: one table per day, per model, per tool, plus session stats. */
export const renderMarkdown = (s: Summary): string => {
  const days = namedRows(s.byDay, COLUMNS);
  const models = namedRows(s.byModel, PARTIAL);
  const purposes = namedRows(s.byPurpose, PARTIAL);
  const tools = Object.entries(s.tools)
    .slice(0, 20)
    .map(([name, t]) => [name, t.calls, t.errors]);
  const top = s.topCost.map((r, i) => [
    i + 1,
    r.id,
    r.project,
    usd(r.costUsd),
    r.turns,
    r.subagentSpawns,
    r.firstPrompt,
  ]);
  return [
    `# Session baseline: last ${s.window.days} days`,
    "",
    `Window ${s.window.from} to ${s.window.to}. Top-level sessions ${s.counts.topSessions}, subagent transcripts ${s.counts.subagentSessions}, unparseable lines ${s.counts.badLines}.`,
    "",
    "## Per day (all sessions, subagents included)",
    table(
      ["Day", ...COLUMNS.map(([h]) => h)],
      [...days, ["Total", ...cellsFor(s.totals, COLUMNS)]]
    ),
    "",
    "## Per model id (sessions, turns and compactions are not model-attributed)",
    table(["Model", ...PARTIAL.map(([h]) => h)], models),
    "",
    "## Per model purpose (aux calls such as task-label or judge)",
    table(["Purpose", ...PARTIAL.map(([h]) => h)], purposes),
    "",
    "## Tools (top 20 by calls)",
    table(["Tool", "Calls", "Errors"], tools),
    "",
    "## Session stats (seconds; cost in USD per top-level session tree)",
    table(
      ["Metric", "Count", "Median", "P90", "Max"],
      [
        quantileRow("Top-level wall time", s.wallSec, (n) => n.toFixed(0)),
        quantileRow("Subagent wall time", s.subagentWallSec, (n) =>
          n.toFixed(0)
        ),
        quantileRow("Session cost (USD)", s.costUsd, usd),
      ]
    ),
    "",
    "## Five most expensive sessions",
    table(
      ["#", "Session", "Project", "Cost", "Turns", "Spawns", "First prompt"],
      top
    ),
    "",
  ].join("\n");
};
