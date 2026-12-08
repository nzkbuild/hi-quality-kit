// Kit benchmark: each task runs headless with the kit on (default profile) and off (`hqkbare` profile),
// then a hidden check the agent never sees decides pass or fail.
// Usage: bun scripts/bench.ts [--model <omp model>] [--tasks a,b] [--timeout <seconds>]
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

const ROOT = join(import.meta.dir, "..", "bench", "tasks");
const TaskFile = z.object({ prompt: z.string() });
const MODES = [
  { name: "kit-on", args: [] as string[] },
  { name: "kit-off", args: ["--profile", "hqkbare"] },
];

type Row = { task: string; mode: string; pass: boolean; seconds: number };

const flag = (name: string, fallback: string): string => {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : (process.argv[at + 1] ?? fallback);
};

const model = flag("model", "opencode-go/deepseek-v4.1-flash:high");
const timeoutMs = Number(flag("timeout", "600")) * 1000;
const wanted = flag("tasks", "")
  .split(",")
  .filter((name) => name !== "");
const tasks = readdirSync(ROOT).filter((name) => wanted.length === 0 || wanted.includes(name));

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
  await agent.exited;
  const seconds = Math.round((Date.now() - started) / 1000);
  writeFileSync(join(dir, "check.test.ts"), readFileSync(join(ROOT, task, "check.test.ts")));
  const check = Bun.spawnSync(["bun", "test", "check.test.ts"], {
    cwd: dir,
    stdout: "ignore",
    stderr: "ignore",
  });
  return { task, mode: mode.name, pass: check.exitCode === 0, seconds };
};

const rows = await Promise.all(
  tasks.flatMap((task) =>
    MODES.map(async (mode) => {
      const row = await runOne(task, mode);
      console.log(`${row.task}\t${row.mode}\t${row.pass ? "pass" : "FAIL"}\t${row.seconds}s`);
      return row;
    }),
  ),
);

const passed = (mode: string): number => rows.filter((row) => row.mode === mode && row.pass).length;
const summary = {
  model,
  date: new Date().toISOString().slice(0, 10),
  tasks: tasks.length,
  "kit-on": passed("kit-on"),
  "kit-off": passed("kit-off"),
  rows,
};
const out = join(import.meta.dir, "..", "bench", "results");
mkdirSync(out, { recursive: true });
writeFileSync(
  join(out, `${summary.date}-${model.replaceAll(/[^\w.-]/gu, "_")}.json`),
  `${JSON.stringify(summary, null, 2)}\n`,
);
console.log(
  `kit-on ${summary["kit-on"]}/${tasks.length}  kit-off ${summary["kit-off"]}/${tasks.length}`,
);
