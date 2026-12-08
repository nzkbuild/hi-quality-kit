// Usage: bun scripts/bench.ts [--model <omp model>] [--tasks a,b] [--timeout <seconds>]
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

const ROOT = join(import.meta.dir, "..", "bench", "tasks");
const TaskFile = z.object({ prompt: z.string() });
const MODES = [
  { name: "kit-on", args: [] as string[] },
  { name: "kit-off", args: ["--profile", "hqkbare"] },
];

type Outcome = "pass" | "fail" | "error";
type Row = { task: string; mode: string; outcome: Outcome; seconds: number };

const flag = (name: string, fallback: string): string => {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : (process.argv[at + 1] ?? fallback);
};

const FLAGS = new Set(["--model", "--tasks", "--timeout"]);
const stray = process.argv
  .slice(2)
  .filter((arg, at, args) =>
    arg.startsWith("--") ? !FLAGS.has(arg) : !FLAGS.has(args[at - 1] ?? ""),
  );
if (stray.length > 0) {
  throw new Error(`bad arguments: ${stray.join(" ")}`);
}

const model = flag("model", "opencode-go/deepseek-v4.1-flash:high");
const timeoutMs = Number(flag("timeout", "600")) * 1000;
const wanted = flag("tasks", "")
  .split(",")
  .filter((name) => name !== "");
const allTasks = readdirSync(ROOT);
const unknown = wanted.filter((name) => !allTasks.includes(name));
if (unknown.length > 0 || !Number.isFinite(timeoutMs)) {
  throw new Error(`bad arguments: unknown tasks [${unknown.join(", ")}] or timeout`);
}
if (!existsSync(join(homedir(), ".omp", "profiles", "hqkbare"))) {
  throw new Error(
    "kit-off needs the OMP profile hqkbare: run `omp --profile hqkbare` once, log in, and leave the kit plugins out of it",
  );
}
const tasks = allTasks.filter((name) => wanted.length === 0 || wanted.includes(name));
const fullSet = tasks.length === allTasks.length;
const out = join(import.meta.dir, "..", "bench", "results");
const resultFile = join(
  out,
  `${new Date().toISOString().slice(0, 10)}-${model.replaceAll(/[^\w.-]/gu, "_")}${fullSet ? "" : "-partial"}.json`,
);
if (existsSync(resultFile)) {
  throw new Error(`${resultFile} exists: move it aside before rerunning`);
}

const runOne = async (task: string, mode: (typeof MODES)[number]): Promise<Row> => {
  const dir = mkdtempSync(join(tmpdir(), `bench-${task}-`));
  cpSync(join(ROOT, task, "fixture"), dir, { recursive: true });
  mkdirSync(join(dir, "src"), { recursive: true });
  const { prompt } = TaskFile.parse(
    JSON.parse(readFileSync(join(ROOT, task, "task.json"), "utf8")),
  );
  const started = Date.now();
  const agent = Bun.spawn(["omp", "-p", "--no-session", "--model", model, ...mode.args, prompt], {
    cwd: dir,
    stdout: "ignore",
    stderr: "ignore",
    timeout: timeoutMs,
  });
  const exitCode = await agent.exited;
  const elapsed = Date.now() - started;
  const timedOut = agent.signalCode !== null && elapsed >= timeoutMs;
  const crashed = exitCode !== 0 && !timedOut;
  const seconds = Math.round(elapsed / 1000);
  writeFileSync(join(dir, "check.test.ts"), readFileSync(join(ROOT, task, "check.test.ts")));
  const check = Bun.spawnSync(["bun", "test", "check.test.ts"], {
    cwd: dir,
    stdout: "ignore",
    stderr: "ignore",
  });
  rmSync(dir, { recursive: true, force: true });
  const checked: Outcome = check.exitCode === 0 ? "pass" : "fail";
  const outcome: Outcome = crashed ? "error" : checked;
  return { task, mode: mode.name, outcome, seconds };
};

const rows = await Promise.all(
  tasks.flatMap((task) =>
    MODES.map(async (mode) => {
      const row = await runOne(task, mode);
      console.log(`${row.task}\t${row.mode}\t${row.outcome}\t${row.seconds}s`);
      return row;
    }),
  ),
);

const passed = (mode: string): number =>
  rows.filter((row) => row.mode === mode && row.outcome === "pass").length;
const summary = {
  model,
  date: new Date().toISOString().slice(0, 10),
  tasks: tasks.length,
  "kit-on": passed("kit-on"),
  "kit-off": passed("kit-off"),
  rows,
};
mkdirSync(out, { recursive: true });
writeFileSync(resultFile, `${JSON.stringify(summary, null, 2)}\n`);
console.log(
  `kit-on ${summary["kit-on"]}/${tasks.length}  kit-off ${summary["kit-off"]}/${tasks.length}  errors ${rows.filter((row) => row.outcome === "error").length}`,
);
