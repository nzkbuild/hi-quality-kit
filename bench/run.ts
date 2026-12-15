import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

// Runs the fixed bench tasks headless against the current OMP + kit and writes a scorecard.
// Usage: bun bench/run.ts --label <name> --max-usd <total USD> [--max-time 10m]
import { Glob } from "bun";
import { z } from "zod";

import type { SessionScore } from "./score";
import { scoreSession, sumScores } from "./score";

const TaskSchema = z.object({
  id: z.string(),
  hidden: z.string(),
  prompt: z.string(),
});
type Task = z.infer<typeof TaskSchema>;
type Result = {
  id: string;
  hiddenPass: boolean;
  checkPass: boolean;
  perfMs: number | null;
  wallSec: number;
  omp: SessionScore;
  stopped: "none" | "cost" | "time" | "error";
};

const HERE = import.meta.dir;
const KIT_ROOT = nodePath.join(HERE, "..");

const flag = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};

const label = flag("label");
const maxUsd = Number(flag("max-usd"));
if (label === undefined || !/^[\w.-]+$/u.test(label)) {
  throw new Error("--label <name> required");
}
if (!Number.isFinite(maxUsd) || maxUsd <= 0) {
  throw new Error(
    "refusing to start: --max-usd <positive USD> required (total cost cap)"
  );
}
const maxTime = flag("max-time") ?? "10m";

const tasks = z
  .array(TaskSchema)
  .parse(
    JSON.parse(
      readFileSync(nodePath.join(HERE, "tasks", "tasks.json"), "utf-8")
    )
  );
const perTask = maxUsd / tasks.length;

const sh = async (
  cmd: string[],
  cwd: string
): Promise<{ ok: boolean; out: string }> => {
  const p = Bun.spawn(cmd, { cwd, stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
  ]);
  return { ok: (await p.exited) === 0, out: out + err };
};

// omp print mode exits 3 when --max-cost is reached.
const stopReason = (code: number): Result["stopped"] => {
  if (code === 0) {
    return "none";
  }
  return code === 3 ? "cost" : "error";
};

const runTask = async (task: Task): Promise<Result> => {
  const dir = mkdtempSync(nodePath.join(tmpdir(), `bench-${task.id}-`));
  const work = nodePath.join(dir, "project");
  const sessions = nodePath.join(dir, "sessions");
  cpSync(nodePath.join(HERE, "sample"), work, { recursive: true });
  symlinkSync(
    nodePath.join(KIT_ROOT, "node_modules"),
    nodePath.join(work, "node_modules")
  );
  mkdirSync(sessions);
  await sh(["git", "init", "-q"], work);

  const start = Date.now();
  const p = Bun.spawn(
    [
      "omp",
      "-p",
      "--auto-approve",
      "--session-dir",
      sessions,
      "--max-cost",
      String(perTask),
      "--max-time",
      maxTime,
      task.prompt,
    ],
    { cwd: work, stdout: "pipe", stderr: "pipe" }
  );
  void new Response(p.stdout).text();
  void new Response(p.stderr).text();
  const code = await p.exited;
  const wallSec = Math.round((Date.now() - start) / 100) / 10;

  const files = [...new Glob("**/*.jsonl").scanSync(sessions)];
  const omp = sumScores(
    files.map((f) =>
      scoreSession(readFileSync(nodePath.join(sessions, f), "utf-8"))
    )
  );

  cpSync(
    nodePath.join(HERE, "tasks", task.hidden),
    nodePath.join(work, task.hidden.replace(/\.ts$/u, ".test.ts"))
  );
  const hidden = await sh(
    ["bun", "test", task.hidden.replace(/\.ts$/u, ".test.ts")],
    work
  );
  const check = await sh(["bun", "run", "check"], work);
  const perf = /dedupe_ms=(?<dedupeMs>[\d.]+)/u.exec(hidden.out);
  return {
    id: task.id,
    hiddenPass: hidden.ok,
    checkPass: check.ok,
    perfMs: perf === null ? null : Number(perf.groups?.["dedupeMs"]),
    wallSec,
    omp,
    stopped: stopReason(code),
  };
};

// Sequential on purpose: tasks share the 4-core machine and the cost cap.
const runAll = async ([task, ...rest]: Task[]): Promise<Result[]> =>
  task === undefined ? [] : [await runTask(task), ...(await runAll(rest))];
const results = await runAll(tasks);

const total = sumScores(results.map((r) => r.omp));
const date = new Date().toISOString().slice(0, 10);
const base = nodePath.join(HERE, "results", `${date}-${label}`);
const report = {
  label,
  date,
  maxUsd,
  model: total.model,
  totalUsd: total.costUsd,
  results,
};
writeFileSync(`${base}.json`, `${JSON.stringify(report, null, 2)}\n`);

const row = (r: Result): string =>
  `| ${r.id} | ${r.hiddenPass ? "pass" : "FAIL"} | ${r.checkPass ? "pass" : "FAIL"} | ${r.omp.costUsd.toFixed(2)} | ${r.omp.tokens} | ${r.wallSec} | ${r.omp.toolErrors} | ${r.omp.guardBlocks} | ${r.omp.askCalls} | ${r.stopped} |`;
writeFileSync(
  `${base}.md`,
  [
    `# Bench ${label} (${date})`,
    "",
    `Model: ${total.model || "unknown"}. Cap: $${maxUsd}. Spent: $${total.costUsd.toFixed(2)}.`,
    "",
    "| Task | Hidden tests | check | USD | Tokens | Wall s | Tool errors | Guard blocks | Asks | Stopped |",
    "|---|---|---|---|---|---|---|---|---|---|",
    ...results.map((r) => row(r)),
    "",
  ].join("\n")
);
process.stdout.write(readFileSync(`${base}.md`, "utf-8"));
