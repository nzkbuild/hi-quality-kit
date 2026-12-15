// Measures the OMP `judge` role on labelled kit tasks (bench/judge/cases.jsonl).
// Usage: bun bench/judge/run.ts --max-usd 1 [--label judge-baseline]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
// OMP's standalone judge lives in the local OMP install, outside this repo's dependencies.
const OMP_STANDALONE =
  "/root/.bun/install/global/node_modules/@oh-my-pi/pi-coding-agent/src/judgment/standalone.ts";
type StandaloneModule = {
  openStandaloneJudge(cwd: string, purpose: string): Promise<{ judge: Judge; close(): void }>;
};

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

export const QUESTIONS = {
  risky: {
    type: "noul" as const,
    instructions:
      "Does this task touch money, sign-in, permissions, secrets, webhooks, parsers or concurrency?",
  },
  docs_only: {
    type: "noul" as const,
    instructions: "Is the change docs-only, touching only documentation and no code or config?",
  },
  playbook: {
    type: "choice" as const,
    instructions: "Which playbook best fits this task?",
    criteria: Object.fromEntries(PLAYBOOKS.map((p) => [p, null])) as Record<
      (typeof PLAYBOOKS)[number],
      null
    >,
  },
};

export type Answer = { type: "noul"; noul: number } | { type: "choice"; choice: string };
export type JudgeResult = {
  answers: { risky: Answer; docs_only: Answer; playbook: Answer };
  usage?: { cost?: { total?: number } };
};
export type Judge = {
  judge(
    request: { state: string; questions: typeof QUESTIONS },
    options: object,
  ): Promise<JudgeResult>;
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
export function yesNo(noul: number): "yes" | "no" {
  return noul >= 0.5 ? "yes" : "no";
}

export function predict(result: JudgeResult): Row["pred"] & { noul: Row["noul"] } {
  const risky = result.answers.risky as Extract<Answer, { type: "noul" }>;
  const docs = result.answers.docs_only as Extract<Answer, { type: "noul" }>;
  const pb = result.answers.playbook as Extract<Answer, { type: "choice" }>;
  return {
    risky: yesNo(risky.noul),
    docs_only: yesNo(docs.noul),
    playbook: pb.choice,
    noul: { risky: risky.noul, docs_only: docs.noul },
  };
}

export type Summary = {
  n: number;
  accuracy: Record<"risky" | "docs_only" | "playbook", number>;
  binary: Record<"risky" | "docs_only", { tp: number; fp: number; fn: number; tn: number }>;
  playbookConfusion: Record<string, Record<string, number>>;
  costUsd: number;
  latencyMsMean: number;
  stoppedAt: string | null;
};

export function score(rows: Row[], stoppedAt: string | null): Summary {
  const acc = (q: "risky" | "docs_only" | "playbook") =>
    rows.filter((r) => r.pred[q] === r.truth[q]).length / Math.max(rows.length, 1);
  const bin = (q: "risky" | "docs_only") => {
    const m = { tp: 0, fp: 0, fn: 0, tn: 0 };
    for (const r of rows) {
      const t = r.truth[q] === "yes";
      const p = r.pred[q] === "yes";
      if (t && p) m.tp++;
      else if (!t && p) m.fp++;
      else if (t && !p) m.fn++;
      else m.tn++;
    }
    return m;
  };
  const playbookConfusion: Summary["playbookConfusion"] = {};
  for (const r of rows) {
    const row = (playbookConfusion[r.truth.playbook] ??= {});
    row[r.pred.playbook] = (row[r.pred.playbook] ?? 0) + 1;
  }
  return {
    n: rows.length,
    accuracy: { risky: acc("risky"), docs_only: acc("docs_only"), playbook: acc("playbook") },
    binary: { risky: bin("risky"), docs_only: bin("docs_only") },
    playbookConfusion,
    costUsd: rows.reduce((s, r) => s + r.costUsd, 0),
    latencyMsMean: rows.reduce((s, r) => s + r.latencyMs, 0) / Math.max(rows.length, 1),
    stoppedAt,
  };
}

/** Runs cases in order; stops before a call once spend reaches maxUsd. */
export async function runCases(
  cases: Case[],
  judge: Judge,
  maxUsd: number,
  now = () => performance.now(),
) {
  const rows: Row[] = [];
  let spent = 0;
  let stoppedAt: string | null = null;
  for (const c of cases) {
    if (spent >= maxUsd) {
      stoppedAt = c.case;
      break;
    }
    const t0 = now();
    const result = await judge.judge({ state: c.text, questions: QUESTIONS }, {});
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
}

export function renderMarkdown(label: string, date: string, s: Summary): string {
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const b = (q: "risky" | "docs_only") => {
    const m = s.binary[q];
    return `| ${q} | ${pct(s.accuracy[q])} | ${m.tp} | ${m.fp} | ${m.fn} | ${m.tn} |`;
  };
  const pbRows = Object.entries(s.playbookConfusion).map(
    ([t, cols]) =>
      `| ${t} | ${Object.entries(cols)
        .map(([p, n]) => `${p}:${n}`)
        .join(", ")} |`,
  );
  return [
    `# Judge eval ${label} (${date})`,
    "",
    `Cases: ${s.n}. Cost: $${s.costUsd.toFixed(4)}. Mean latency: ${s.latencyMsMean.toFixed(0)} ms.${s.stoppedAt ? ` Stopped before ${s.stoppedAt} at the spend cap.` : ""}`,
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
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const maxUsd = Number(flag("--max-usd"));
  if (!(maxUsd > 0)) throw new Error("--max-usd <dollars> is required and must be > 0");
  const label = flag("--label") ?? "judge-baseline";

  const here = dirname(fileURLToPath(import.meta.url));
  const repo = join(here, "..", "..");
  const cases: Case[] = readFileSync(join(here, "cases.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));

  // OMP's standalone judge: same `judge` role chain, cache and telemetry as the product.
  // Static imports cannot be used: the path is outside the repo and this file type-checks without it.
  const omp = (await import(OMP_STANDALONE)) as StandaloneModule;
  const standalone = await omp.openStandaloneJudge(repo, "kit-judge-eval");
  try {
    const { rows, summary } = await runCases(cases, standalone.judge, maxUsd);
    const date = new Date().toISOString().slice(0, 10);
    const dir = join(repo, "bench", "results");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, `${date}-judge-${label}.json`),
      JSON.stringify({ label, date, maxUsd, summary, rows }, null, 2) + "\n",
    );
    writeFileSync(join(dir, `${date}-judge-${label}.md`), renderMarkdown(label, date, summary));
    console.log(renderMarkdown(label, date, summary));
  } finally {
    standalone.close();
  }
}

if (import.meta.main) await main();
