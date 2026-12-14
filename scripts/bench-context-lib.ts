// Pure parts of scripts/bench-context.ts: the fixed tasks, the configurations, usage parsing and scoring.
import { z } from "zod";

export type Task = { id: string; prompt: string; must: string[]; mustNot: string[] };
export const TASKS: Task[] = [
  {
    id: "callers",
    prompt:
      "List every function that calls `chargeCustomer` directly (not transitively). One `functionName - path` per line, nothing else.",
    must: ["placeOrder", "retryPayment", "renewPlan"],
    mustNot: ["refundOrder", "upgradeToPro", "registerUser"],
  },
  {
    id: "impact",
    prompt:
      "I will change `reserveStock(sku, qty)` to take one object argument. Name the functions that must be edited (direct callers) and every test file that exercises it, directly or through those callers. Terse list.",
    must: [
      "placeOrder",
      "fulfilBackorders",
      "stock.test.ts",
      "checkout.test.ts",
      "backorder.test.ts",
    ],
    mustNot: ["refundOrder", "refund.test.ts", "renewPlan"],
  },
  {
    id: "module",
    prompt: "Explain the billing module in at most 5 lines. Name its exported (public) functions.",
    must: ["chargeCustomer", "refundCharge", "recordEntry", "getBalance"],
    mustNot: ["placeOrder", "reserveStock", "sendReceipt"],
  },
  {
    id: "tests",
    prompt: "Which test files directly call `recordEntry`? List the file paths only, nothing else.",
    must: ["ledger.test.ts", "charge.test.ts"],
    mustNot: [
      "checkout.test.ts",
      "refund.test.ts",
      "stock.test.ts",
      "mailer.test.ts",
      "plan.test.ts",
      "retry.test.ts",
      "service.test.ts",
    ],
  },
  {
    id: "table",
    prompt:
      "Which database table holds stock levels, and which functions run SQL that writes to it? Terse.",
    must: ["stock_levels", "reserveStock", "releaseStock"],
    mustNot: ["recordEntry", "saveOrder", "queueBackorder"],
  },
];

export type Config = { id: string; cbm: boolean; codegraph: boolean; graphify: boolean };
export const CONFIGS: Config[] = [
  { id: "base", cbm: false, codegraph: false, graphify: false },
  { id: "cbm", cbm: true, codegraph: false, graphify: false },
  { id: "cbm-cg", cbm: true, codegraph: true, graphify: false },
  { id: "all", cbm: true, codegraph: true, graphify: true },
];

export type Metrics = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number;
  calls: Record<string, number>;
  answer: string;
};

const Part = z.looseObject({
  type: z.string(),
  name: z.string().optional(),
  text: z.string().optional(),
  arguments: z.looseObject({ command: z.string().optional() }).optional(),
});
const Usage = z.looseObject({
  input: z.number().optional(),
  output: z.number().optional(),
  cacheRead: z.number().optional(),
  cacheWrite: z.number().optional(),
  cost: z.looseObject({ total: z.number().optional() }).optional(),
});
const Event = z.looseObject({
  type: z.string(),
  message: z
    .looseObject({
      role: z.string(),
      content: z.array(Part).optional(),
      usage: Usage.optional(),
    })
    .optional(),
});

const callName = (part: z.infer<typeof Part>): string => {
  // First word of the first pipeline stage that is not a `cd`: `cd x && rg foo | head` counts as `rg`.
  const word = (part.arguments?.command ?? "")
    .split(/&&|;|\|/u)
    .map((stage) => stage.trim().split(/\s+/u)[0] ?? "")
    .find((first) => first !== "" && first !== "cd");
  return part.name === "bash" ? `bash:${word ?? ""}` : (part.name ?? "?");
};

const safeJson = (line: string): unknown => {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
};

type Assistant = NonNullable<z.infer<typeof Event>["message"]>;

const assistantMessages = (jsonl: string): Assistant[] =>
  jsonl.split("\n").flatMap((line) => {
    const message = Event.safeParse(line.startsWith("{") ? safeJson(line) : undefined).data
      ?.message;
    return message?.role === "assistant" ? [message] : [];
  });

/** Sums usage and counts tool calls over the assistant `message_end` events of `omp --mode json` output. */
export const parseRun = (jsonl: string): Metrics => {
  const messages = assistantMessages(jsonl);
  const sum = (pick: (usage: z.infer<typeof Usage>) => number | undefined): number =>
    messages.reduce(
      (total, message) => total + (message.usage ? (pick(message.usage) ?? 0) : 0),
      0,
    );
  const calls: Record<string, number> = {};
  const names = messages.flatMap((message) =>
    (message.content ?? [])
      .filter((part) => part.type === "toolCall")
      .map((part) => callName(part)),
  );
  for (const name of names) {
    calls[name] = (calls[name] ?? 0) + 1;
  }
  // The last assistant message holds the final answer; earlier ones are narration around tool calls.
  const answer = (messages.at(-1)?.content ?? [])
    .filter((part) => part.type === "text")
    .map((part) => part.text ?? "")
    .join("\n");
  return {
    input: sum((usage) => usage.input),
    output: sum((usage) => usage.output),
    cacheRead: sum((usage) => usage.cacheRead),
    cacheWrite: sum((usage) => usage.cacheWrite),
    cost: sum((usage) => usage.cost?.total),
    calls,
    answer,
  };
};

const escapeRe = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&");
const mentions = (answer: string, term: string): boolean =>
  new RegExp(`(?<![\\w])${escapeRe(term)}(?![\\w])`, "u").test(answer);

/** Pass: every expected term present, no forbidden one. */
export const score = (answer: string, task: Pick<Task, "must" | "mustNot">): boolean =>
  task.must.every((term) => mentions(answer, term)) &&
  !task.mustNot.some((term) => mentions(answer, term));

export const median = (values: number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? 0;
  }
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
};

export type Row = {
  task: string;
  config: string;
  rep: number;
  pass: boolean;
  error: string;
  seconds: number;
  indexSeconds: Record<string, number>;
  tokensIn: number;
  metrics: Metrics;
};
export const callCount = (row: Row): number =>
  Object.values(row.metrics.calls).reduce((a, b) => a + b, 0);

/** Median per config: tokens in (input + cache read + cache write), tokens out, calls, seconds, cost, passes. */
export const summarize = (rows: Row[], configs: string[]): string[][] => [
  ["config", "in", "out", "calls", "seconds", "cost $", "pass"],
  ...configs.map((id) => {
    const mine = rows.filter((row) => row.config === id);
    const med = (pick: (row: Row) => number): string =>
      String(Math.round(median(mine.map((row) => pick(row)))));
    return [
      id,
      med((row) => row.tokensIn),
      med((row) => row.metrics.output),
      med((row) => callCount(row)),
      med((row) => row.seconds),
      median(mine.map((row) => row.metrics.cost)).toFixed(3),
      `${mine.filter((row) => row.pass).length}/${mine.length}`,
    ];
  }),
];
