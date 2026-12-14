// Code-intelligence stack shared by install, doctor, init-project and the kit-health status line:
// codegraph (npm), graphify (PyPI via uv), their MCP entry and per-project index freshness. Node built-ins only,
// so the OMP extension can import it without pulling in lib.ts.
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import pinned from "../versions.json" with { type: "json" };

export const CODEGRAPH_ENV = { CODEGRAPH_TELEMETRY: "0", DO_NOT_TRACK: "1" };
// GRAPHIFY_BACKEND=none keeps every build on the local AST pass: no LLM call, no token cost.
export const GRAPHIFY_ENV = { GRAPHIFY_BACKEND: "none" };
// One build per index tool: project-setup, the doctor fix strings and the bench run exactly these.
// graphify `update` re-extracts code only (no LLM); the upstream CLI has no `--code-only` or `--no-viz` on it.
export const INDEX_BUILDS = [
  { tool: "codegraph", args: ["init", "-y"], env: CODEGRAPH_ENV },
  { tool: "graphify", args: ["update", "."], env: GRAPHIFY_ENV },
] as const;
/** A build as a shell command: its env vars, tool and args. */
export const indexCommand = (build: (typeof INDEX_BUILDS)[number]): string =>
  [
    ...Object.entries(build.env).map(([key, value]) => `${key}=${value}`),
    build.tool,
    ...build.args,
  ].join(" ");
// Default CODEGRAPH_MCP_TOOLS stays unset: the single `codegraph_explore` tool.
export const CODEGRAPH_MCP: {
  type: "stdio";
  command: string;
  args: string[];
  env: Record<string, string>;
} = {
  type: "stdio",
  command: "codegraph",
  args: ["serve", "--mcp"],
  env: { CODEGRAPH_TELEMETRY: "0" },
};
/** Every MCP server the kit wants in mcp.json: the pinned ones plus codegraph. install and doctor both read this. */
export const WANTED_MCP = { ...pinned.mcp, codegraph: CODEGRAPH_MCP };

/** `current` plus every wanted server; a server the owner disabled (`"enabled": false`) stays disabled. */
export const mergeMcpServers = (
  current: Record<string, unknown> | undefined,
  wanted: Record<string, object>,
): Record<string, unknown> => ({
  ...current,
  ...Object.fromEntries(
    Object.entries(wanted).map(([name, server]) => {
      const old = current?.[name];
      const off =
        typeof old === "object" && old !== null && "enabled" in old && old.enabled === false;
      return [name, off ? { ...server, enabled: false } : server];
    }),
  ),
});

export type IndexState = "missing" | "fresh" | "stale";

const mtimeMs = (path: string): number => (existsSync(path) ? statSync(path).mtimeMs : 0);

/** Commit time of HEAD in ms; undefined outside a git repo or with no commit. */
const lastCommitMs = (root: string): number | undefined => {
  const out = Bun.spawnSync(["git", "log", "-1", "--format=%ct"], { cwd: root });
  const seconds = Number(out.stdout.toString().trim());
  return out.exitCode === 0 && seconds > 0 ? seconds * 1000 : undefined;
};

const stateOf = (newest: number, commit: number): IndexState => {
  if (newest === 0) {
    return "missing";
  }
  return newest < commit ? "stale" : "fresh";
};

/** A project's graph indexes against its last commit (undefined outside git or with no commit): WAL mode keeps codegraph's newest write in the `-wal` file. */
export const indexStates = (
  dir: string,
): { codegraph: IndexState; graphify: IndexState } | undefined => {
  const top = Bun.spawnSync(["git", "-C", dir, "rev-parse", "--show-toplevel"]);
  if (top.exitCode !== 0) {
    return undefined;
  }
  const root = top.stdout.toString().trim();
  const commit = lastCommitMs(root);
  if (commit === undefined) {
    return undefined;
  }
  const db = join(root, ".codegraph", "codegraph.db");
  return {
    codegraph: stateOf(Math.max(mtimeMs(db), mtimeMs(`${db}-wal`)), commit),
    graphify: stateOf(mtimeMs(join(root, "graphify-out", "graph.json")), commit),
  };
};

/**
 * First semver-looking token of a tool's `--version` output, or "" when the tool is absent or fails.
 * ~/.local/bin (where install puts it) wins over PATH, which may not list it yet.
 */
export const toolVersion = (bin: string): string => {
  const local = join(process.env["HOME"] ?? homedir(), ".local", "bin", bin);
  const path = existsSync(local) ? local : Bun.which(bin);
  if (path === null) {
    return "";
  }
  const out = Bun.spawnSync([path, "--version"], { env: { ...process.env, ...CODEGRAPH_ENV } });
  return /\d+\.\d+\.\d+/u.exec(out.stdout.toString())?.[0] ?? "";
};

/** Whether `python3` is at least 3.11.5 (graphifyy's floor). */
export const pythonOk = (): boolean => {
  const out = Bun.spawnSync(["python3", "--version"]);
  const [major = 0, minor = 0, patch = 0] = (
    /(\d+)\.(\d+)\.(\d+)/u.exec(out.stdout.toString()) ?? []
  )
    .slice(1)
    .map(Number);
  return major > 3 || (major === 3 && (minor > 11 || (minor === 11 && patch >= 5)));
};
