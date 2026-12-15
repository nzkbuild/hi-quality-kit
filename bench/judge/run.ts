// Measures the OMP `judge` role on labelled kit tasks (bench/judge/cases.jsonl).
// Usage: bun bench/judge/run.ts --max-usd 1 [--label judge-baseline]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import nodePath from "node:path";
// OMP's standalone judge lives in the local OMP install, outside this repo's dependencies.
const OMP_STANDALONE =
  "/root/.bun/install/global/node_modules/@oh-my-pi/pi-coding-agent/src/judgment/standalone.ts";
type StandaloneModule = {
  openStandaloneJudge: (
    cwd: string,
    purpose: string
  ) => Promise<{ judge: Judge; close: () => void }>;
};
const isStandaloneModule = (value: unknown): value is StandaloneModule =>
  typeof value === "object" &&
  value !== null &&
  "openStandaloneJudge" in value &&
  typeof value.openStandaloneJudge === "function";

export const PLAYBOOKS = [
  "investigation",
  "bug-fix",
  "perf-issue",
  "feature",
  "refactoring",
  "prototype",
  "visual-parity",
  "opening-a-pr",
  "session-pickup",
  "multi-phase-plan",
] as const;

export type Case = {
  case: string;
  session: string;
  date: string;
  text: string;
  labels: { risky: "yes" | "no"; docs_only: "yes" | "no"; playbook: string };
};

const isCase = (value: unknown): value is Case =>
  typeof value === "object" &&
  value !== null &&
  "case" in value &&
  "text" in value &&
  "labels" in value;

export const QUESTIONS = {
  risky: {
    type: "noul" as const,
    instructions:
      "Does this task touch money, sign-in, permissions, secrets, webhooks, parsers or concurrency?",
  },
  docs_only: {
    type: "noul" as const,
    instructions:
      "Is the change docs-only, touching only documentation and no code or config?",
  },
  playbook: {
    type: "choice" as const,
    instructions: "Which playbook best fits this task?",
    criteria: Object.fromEntries(PLAYBOOKS.map((p) => [p, null])),
  },
};

export type Answer =
  | { type: "noul"; noul: number }
  | { type: "choice"; choice: string };
export type JudgeResult = {
  answers: { risky: Answer; docs_only: Answer; playbook: Answer };
  usage?: { cost?: { total?: number } };
};
export type Judge = {
  judge: (
    request: { state: string; questions: typeof QUESTIONS },
    options: object
  ) => Promise<JudgeResult>;
};

export type Row = {
  case: string;
  session: string;
  truth: Case["labels"];
  pred: { risky: string; docs_only: string; playbook: string };
  noul: { risky: number; docs_only: number };
  latencyMs: number;
  costUsd: number;
};

/** Yes when the judge's probability is at least 0.5. */
export const yesNo = (noul: number): "yes" | "no" => {
  return noul >= 0.5 ? "yes" : "no";
};

const noulOf = (answer: Answer): number => {
  if (answer.type !== "noul") {
    throw new Error(`expected a noul answer, got ${answer.type}`);
  }
  return answer.noul;
};

const choiceOf = (answer: Answer): string => {
  if (answer.type !== "choice") {
    throw new Error(`expected a choice answer, got ${answer.type}`);
  }
  return answer.choice;
};

export const predict = (
  result: JudgeResult
): Row["pred"] & { noul: Row["noul"] } => {
  const risky = noulOf(result.answers.risky);
  const docs = noulOf(result.answers.docs_only);
  return {
    risky: yesNo(risky),
    docs_only: yesNo(docs),
    playbook: choiceOf(result.answers.playbook),
    noul: { risky, docs_only: docs },
  };
};

export type Summary = {
  n: number;
  accuracy: Record<"risky" | "docs_only" | "playbook", number>;
  binary: Record<
    "risky" | "docs_only",
    { tp: number; fp: number; fn: number; tn: number }
  >;
  playbookConfusion: Record<string, Record<string, number>>;
  costUsd: number;
  latencyMsMean: number;
  stoppedAt: string | null;
};

export const score = (rows: Row[], stoppedAt: string | null): Summary => {
  const acc = (q: "risky" | "docs_only" | "playbook") =>
    rows.filter((r) => r.pred[q] === r.truth[q]).length /
    Math.max(rows.length, 1);
  const bin = (q: "risky" | "docs_only") => {
    const m = { tp: 0, fp: 0, fn: 0, tn: 0 };
    for (const r of rows) {
      const t = r.truth[q] === "yes";
      const p = r.pred[q] === "yes";
      if (t && p) {
        m.tp += 1;
      } else if (!t && p) {
        m.fp += 1;
      } else if (t && !p) {
        m.fn += 1;
      } else {
        m.tn += 1;
      }
    }
    return m;
  };
  const playbookConfusion: Summary["playbookConfusion"] = {};
  for (const r of rows) {
    const row = playbookConfusion[r.truth.playbook] ?? {};
    row[r.pred.playbook] = (row[r.pred.playbook] ?? 0) + 1;
    playbookConfusion[r.truth.playbook] = row;
  }
  return {
    n: rows.length,
    accuracy: {
      risky: acc("risky"),
      docs_only: acc("docs_only"),
      playbook: acc("playbook"),
    },
    binary: { risky: bin("risky"), docs_only: bin("docs_only") },
    playbookConfusion,
    costUsd: rows.reduce((s, r) => s + r.costUsd, 0),
    latencyMsMean:
      rows.reduce((s, r) => s + r.latencyMs, 0) / Math.max(rows.length, 1),
    stoppedAt,
  };
};

/** Runs cases in order; stops before a call once spend reaches maxUsd. */
export const runCases = async (
  cases: Case[],
  judge: Judge,
  maxUsd: number,
  now = () => performance.now()
) => {
  const rows: Row[] = [];
  let spent = 0;
  let stoppedAt: string | null = null;
  for (const c of cases) {
    if (spent >= maxUsd) {
      stoppedAt = c.case;
      break;
    }
    const t0 = now();
    // oxlint-disable-next-line no-await-in-loop -- one call at a time: the spend cap is checked before each
    const result = await judge.judge(
      { state: c.text, questions: QUESTIONS },
      {}
    );
    const latencyMs = now() - t0;
    const costUsd = result.usage?.cost?.total ?? 0;
    spent += costUsd;
    const p = predict(result);
    rows.push({
      case: c.case,
      session: c.session,
      truth: c.labels,
      pred: { risky: p.risky, docs_only: p.docs_only, playbook: p.playbook },
      noul: p.noul,
      latencyMs,
      costUsd,
    });
  }
  return { rows, summary: score(rows, stoppedAt) };
};

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export const renderMarkdown = (
  label: string,
  date: string,
  s: Summary
): string => {
  const b = (q: "risky" | "docs_only") => {
    const m = s.binary[q];
    return `| ${q} | ${pct(s.accuracy[q])} | ${m.tp} | ${m.fp} | ${m.fn} | ${m.tn} |`;
  };
  const pbRows = Object.entries(s.playbookConfusion).map(
    ([t, cols]) =>
      `| ${t} | ${Object.entries(cols)
        .map(([p, n]) => `${p}:${n}`)
        .join(", ")} |`
  );
  const stopped =
    s.stoppedAt === null
      ? ""
      : ` Stopped before ${s.stoppedAt} at the spend cap.`;
  return [
    `# Judge eval ${label} (${date})`,
    "",
    `Cases: ${s.n}. Cost: $${s.costUsd.toFixed(4)}. Mean latency: ${s.latencyMsMean.toFixed(0)} ms.${stopped}`,
    "",
    "| Question | Accuracy | TP | FP | FN | TN |",
    "|---|---|---|---|---|---|",
    b("risky"),
    b("docs_only"),
    "",
    `Playbook accuracy: ${pct(s.accuracy.playbook)}.`,
    "",
    "| Playbook (truth) | Predicted counts |",
    "|---|---|",
    ...pbRows,
    "",
  ].join("\n");
};

const parseCase = (line: string): Case => {
  const value: unknown = JSON.parse(line);
  if (!isCase(value)) {
    throw new Error(`bad case line: ${line.slice(0, 80)}`);
  }
  return value;
};

const main = async () => {
  const args = process.argv.slice(2);
  const flag = (name: string) => {
    const i = args.indexOf(name);
    return i === -1 ? undefined : args[i + 1];
  };
  const maxUsd = Number(flag("--max-usd"));
  if (Number.isNaN(maxUsd) || maxUsd <= 0) {
    throw new Error("--max-usd <dollars> is required and must be > 0");
  }
  const label = flag("--label") ?? "judge-baseline";

  const here = import.meta.dirname;
  const repo = nodePath.join(here, "..", "..");
  const cases = readFileSync(nodePath.join(here, "cases.jsonl"), "utf-8")
    .split("\n")
    .filter(Boolean)
    .map((line) => parseCase(line));

  // OMP's standalone judge: same `judge` role chain, cache and telemetry as the product.
  // Static imports cannot be used: the path is outside the repo and this file type-checks without it.
  const omp: unknown = await import(OMP_STANDALONE);
  if (!isStandaloneModule(omp)) {
    throw new Error(`no openStandaloneJudge in ${OMP_STANDALONE}`);
  }
  const standalone = await omp.openStandaloneJudge(repo, "kit-judge-eval");
  try {
    const { rows, summary } = await runCases(cases, standalone.judge, maxUsd);
    const date = new Date().toISOString().slice(0, 10);
    const dir = nodePath.join(repo, "bench", "results");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      nodePath.join(dir, `${date}-judge-${label}.json`),
      `${JSON.stringify({ label, date, maxUsd, summary, rows }, null, 2)}\n`
    );
    const md = renderMarkdown(label, date, summary);
    writeFileSync(nodePath.join(dir, `${date}-judge-${label}.md`), md);
    process.stdout.write(md);
  } finally {
    standalone.close();
  }
};

if (import.meta.main) {
  await main();
}
