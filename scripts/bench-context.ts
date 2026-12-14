// Usage: bun scripts/bench-context.ts [--clean] [--reps 2] [--jobs 4] [--tasks a,b] [--configs base,cbm] [--model m] [--timeout 600]
// Measures what each code-intelligence tool adds: headless omp answers fixed questions about
// tests/fixtures/bench-context under four tool sets, each its own OMP profile (bc-<config>).
// Each profile holds a COPY of your credentials, piped without a credential file outside the profile:
// `omp auth export | omp --profile bc-<config> auth import -`. Never export to a file.
// `--clean` removes the configured bc-<id> profiles under ~/.omp/profiles (the credential copies) and exits; run it when done.
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { CODEGRAPH_MCP, INDEX_BUILDS } from "./code-intel";
import { CONFIGS, callCount, parseRun, score, summarize, TASKS } from "./bench-context-lib";
import type { Config, Row, Task } from "./bench-context-lib";

const KIT = join(import.meta.dir, "..");
const BIN = join(homedir(), ".local", "bin");
const GRAPH_BINS = ["codegraph", "graphify", "graphify-mcp", "codebase-memory-mcp"];
type Env = Record<string, string | undefined>;
const profilesDir = (env: Env = Bun.env): string =>
  join(env["HOME"] ?? homedir(), ".omp", "profiles");

type Job = { task: Task; config: Config; rep: number };
type Options = { model: string; timeoutMs: number };

const sh = (cmd: string[], cwd: string, env: Record<string, string> = {}): void => {
  const result = Bun.spawnSync(cmd, {
    cwd,
    env: { ...process.env, ...env },
    stdout: "ignore",
  });
  if (result.exitCode !== 0) {
    throw new Error(`${cmd.join(" ")} failed in ${cwd}: ${result.stderr.toString()}`);
  }
};
const timed = (work: () => void): number => {
  const start = Date.now();
  work();
  return Math.round((Date.now() - start) / 100) / 10;
};

/** `~/.local/bin` minus the graph tools a config must not see. */
const shimDir = (config: Config): string => {
  const dir = mkdtempSync(join(tmpdir(), "bench-bin-"));
  const visible = new Set(config.graphify ? ["graphify"] : []);
  const hidden = new Set(GRAPH_BINS.filter((name) => !visible.has(name)));
  for (const name of readdirSync(BIN).filter((entry) => !hidden.has(entry))) {
    symlinkSync(join(BIN, name), join(dir, name));
  }
  return dir;
};

/** The kit's routing table, minus the bullet that only concerns the kit's guarded main session. */
const routingSection = (): string => {
  const text = readFileSync(join(KIT, "AGENTS.md"), "utf8");
  const start = text.indexOf("## Code Intelligence & CLI Routing");
  const end = text.indexOf("\n## ", start + 1);
  return text
    .slice(start, end === -1 ? undefined : end)
    .split("\n")
    .filter((line) => !line.startsWith("- The main session's guard"))
    .join("\n");
};

/** Credentials pass through a pipe from the exporter to the importer; no file holds them outside the profile. */
export const copyCredentials = (config: Config, env: Env = Bun.env): void => {
  const out = Bun.spawnSync(["omp", "auth", "export"], { env, stderr: "inherit" });
  try {
    if (out.exitCode !== 0) {
      throw new Error(`omp auth export failed (exit ${out.exitCode})`);
    }
    const imported = Bun.spawnSync(["omp", "--profile", `bc-${config.id}`, "auth", "import", "-"], {
      env,
      stdin: out.stdout,
      stdout: "ignore",
      stderr: "pipe",
    });
    if (imported.exitCode !== 0) {
      throw new Error(`credential copy into bc-${config.id} failed: ${imported.stderr.toString()}`);
    }
  } finally {
    out.stdout.fill(0);
  }
};

/** Deletes the credential copies of the configured profiles only. */
export const cleanProfiles = (env: Env = Bun.env): void => {
  for (const config of CONFIGS) {
    rmSync(join(profilesDir(env), `bc-${config.id}`), { recursive: true, force: true });
  }
};

const writeProfile = (config: Config): void => {
  const dir = join(profilesDir(), `bc-${config.id}`, "agent");
  mkdirSync(dir, { recursive: true });
  const cbm = { type: "stdio", command: join(BIN, "codebase-memory-mcp"), args: [] };
  const codegraph = { ...CODEGRAPH_MCP, command: join(BIN, "codegraph") };
  const mcpServers = {
    ...(config.cbm ? { "codebase-memory-mcp": cbm } : {}),
    ...(config.codegraph ? { codegraph } : {}),
  };
  writeFileSync(join(dir, "mcp.json"), JSON.stringify({ mcpServers }, null, 2));
  rmSync(join(dir, "skills"), { recursive: true, force: true });
  if (config.graphify) {
    cpSync(join(KIT, "skills", "graphify"), join(dir, "skills", "graphify"), { recursive: true });
  }
};

/** A committed temp copy of the fixture with its AGENTS.md, plus whichever indexes the config uses (timed). */
const prepare = (config: Config): { dir: string; indexSeconds: Record<string, number> } => {
  const dir = mkdtempSync(join(tmpdir(), `bench-${config.id}-`));
  cpSync(join(KIT, "tests", "fixtures", "bench-context"), dir, { recursive: true });
  const agents =
    config.id === "base"
      ? "No code-intelligence tools here: use grep and file reads only."
      : routingSection();
  writeFileSync(join(dir, "AGENTS.md"), `# Shopfront\n\n${agents}\n`);
  const git = ["git", "-c", "user.email=b@b", "-c", "user.name=bench"];
  sh([...git, "init", "-q"], dir);
  sh([...git, "add", "-A"], dir);
  sh([...git, "commit", "-qm", "fixture"], dir);
  const indexSeconds: Record<string, number> = {};
  if (config.cbm) {
    const cbm = [join(BIN, "codebase-memory-mcp"), "cli", "index_repository", "--repo-path", dir];
    indexSeconds["cbm"] = timed(() => sh(cbm, dir));
  }
  for (const { tool, args, env } of INDEX_BUILDS.filter((build) => config[build.tool])) {
    indexSeconds[tool] = timed(() => sh([join(BIN, tool), ...args], dir, env));
  }
  return { dir, indexSeconds };
};

const preamble = (config: Config): string => {
  const how =
    config.id === "base"
      ? "Use grep and file reads only."
      : "Follow the Code Intelligence & CLI Routing table in AGENTS.md.";
  return `Answer a question about the codebase in this directory. ${how} Do not modify files. Final answer only, no commentary.\n\nQuestion: `;
};

const measure = async (
  { task, config, rep }: Job,
  { model, timeoutMs }: Options,
  { shim, dir, indexSeconds }: { shim: string; dir: string; indexSeconds: Record<string, number> },
): Promise<Row> => {
  const rest = (process.env["PATH"] ?? "").split(":").filter((entry) => entry !== BIN);
  const start = Date.now();
  const agent = Bun.spawn(
    [
      "omp",
      "--profile",
      `bc-${config.id}`,
      "-p",
      "--mode",
      "json",
      "--no-session",
      "--no-title",
      "--model",
      model,
      preamble(config) + task.prompt,
    ],
    {
      cwd: dir,
      stdout: "pipe",
      stderr: "ignore",
      timeout: timeoutMs,
      env: { ...process.env, PATH: [shim, ...rest].join(":") },
    },
  );
  const [stdout, exitCode] = await Promise.all([new Response(agent.stdout).text(), agent.exited]);
  const seconds = Math.round((Date.now() - start) / 1000);
  const metrics = parseRun(stdout);
  let error = "";
  if (exitCode !== 0) {
    error = `exit ${exitCode}`;
  } else if (metrics.answer === "") {
    error = "empty answer";
  }
  return {
    task: task.id,
    config: config.id,
    rep,
    pass: error === "" && score(metrics.answer, task),
    error,
    seconds,
    indexSeconds,
    tokensIn: metrics.input + metrics.cacheRead + metrics.cacheWrite,
    metrics,
  };
};

const runOne = async ({ task, config, rep }: Job, { model, timeoutMs }: Options): Promise<Row> => {
  const shim = shimDir(config);
  const prepared = prepare(config);
  try {
    return await measure({ task, config, rep }, { model, timeoutMs }, { shim, ...prepared });
  } finally {
    rmSync(prepared.dir, { recursive: true, force: true });
    rmSync(shim, { recursive: true, force: true });
  }
};

const report = (row: Row): void => {
  const verdict = row.pass ? "pass" : "FAIL";
  const cells = [row.task, row.config, `#${row.rep}`, verdict, `in ${row.tokensIn}`];
  console.log(
    [
      ...cells,
      `out ${row.metrics.output}`,
      `calls ${callCount(row)}`,
      `${row.seconds}s`,
      row.error,
    ].join("\t"),
  );
};

const argValue = (name: string, fallback: string): string => {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : (process.argv[at + 1] ?? fallback);
};
const argList = (name: string): string[] =>
  argValue(name, "")
    .split(",")
    .filter((item) => item !== "");

const bench = async (): Promise<void> => {
  const model = argValue("model", "anthropic/claude-sonnet-5-5:low");
  const [reps, jobs, timeout] = [
    Number(argValue("reps", "2")),
    Number(argValue("jobs", "4")),
    Number(argValue("timeout", "600")),
  ];
  const tasks = TASKS.filter(
    (t) => argList("tasks").length === 0 || argList("tasks").includes(t.id),
  );
  const configs = CONFIGS.filter(
    (c) => argList("configs").length === 0 || argList("configs").includes(c.id),
  );
  if (
    ![reps, jobs, timeout].every((n) => Number.isFinite(n) && n > 0) ||
    tasks.length * configs.length === 0
  ) {
    throw new Error("bad arguments");
  }
  for (const bin of ["codegraph", "graphify", "codebase-memory-mcp"]) {
    if (!existsSync(join(BIN, bin))) {
      throw new Error(`${join(BIN, bin)} missing: run bun scripts/install.ts`);
    }
  }
  for (const config of configs) {
    copyCredentials(config);
    writeProfile(config);
  }
  const queue: Job[] = tasks.flatMap((task) =>
    configs.flatMap((config) =>
      Array.from({ length: reps }, (_, rep) => ({ task, config, rep: rep + 1 })),
    ),
  );
  // Static lanes: each lane runs its share one after another, `jobs` lanes in parallel.
  const options = { model, timeoutMs: timeout * 1000 };
  const rows: Row[] = [];
  const drain = async (lane: Job[]): Promise<void> => {
    const [job, ...rest] = lane;
    if (job !== undefined) {
      const row = await runOne(job, options);
      report(row);
      rows.push(row);
      await drain(rest);
    }
  };
  await Promise.all(
    Array.from({ length: jobs }, async (_, lane) =>
      drain(queue.filter((_job, at) => at % jobs === lane)),
    ),
  );
  const ids = configs.map((config) => config.id);
  const table = summarize(rows, ids);
  console.log(`\n${table.map((cells) => cells.join("\t")).join("\n")}`);
  const dir = join(KIT, "evidence", "bench-context");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${new Date().toISOString().replaceAll(/[:.]/gu, "-")}.json`);
  const summary = { model, reps, jobs, date: new Date().toISOString(), table, rows };
  writeFileSync(file, `${JSON.stringify(summary, null, 2)}\n`);
  console.log(file);
};

const main = async (): Promise<void> => {
  if (process.argv.includes("--clean")) {
    cleanProfiles();
    return;
  }
  try {
    await bench();
  } finally {
    cleanProfiles();
  }
};

if (import.meta.main) {
  await main();
}
