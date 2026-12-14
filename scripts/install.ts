// Sets up a machine for the hi-quality-kit method. Safe to re-run.

import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import {
  DEFAULT_MODES,
  KIT_ROOT,
  MODEL_ROLES,
  SETTINGS,
  PluginList,
  MARKETPLACE,
  McpConfig,
  agentDir,
  binDir,
  duplicateMoves,
  exe,
  fetchVerified,
  installedVersion,
  looseSkillRoots,
  modelRoles,
  mustRun,
  ompConfig,
  pinnedSkillNames,
  pluginsDir,
  readJsonFile,
  run,
  skillDirs,
  versions,
  writeJson,
} from "./lib";
import { CODEGRAPH_ENV, WANTED_MCP, mergeMcpServers, pythonOk, toolVersion } from "./code-intel";
import { ensureUv, installCliTools } from "./cli-tools";

// Installers must never prompt, phone home or edit shell rc files.
Object.assign(process.env, CODEGRAPH_ENV, { UV_NO_MODIFY_PATH: "1" });

const step = (text: string): void => console.log(`\n== ${text}`);
const yes = process.argv.includes("--yes");

const installFromRelease = async (name: string, binary: string): Promise<string> => {
  const pin = versions.binaries[name];
  if (pin === undefined) {
    throw new Error(`no pin for ${name}`);
  }
  const target = join(binDir, exe(binary));
  // Skip when already at the pin: no 300 MB re-download, no overwriting a binary a running OMP holds open.
  if (existsSync(target) && installedVersion(target).includes(pin.version)) {
    console.log(`${target}: already ${pin.version}`);
    return target;
  }
  mkdirSync(binDir, { recursive: true });
  const work = mkdtempSync(join(tmpdir(), `hqk-${name}-`));
  try {
    const asset = await fetchVerified(pin, join(work, "archive"));
    console.log(`${asset.file}: checksum ok`);
    // Windows' own bsdtar reads .zip; Git Bash's GNU tar (often first on PATH) cannot.
    const tar =
      process.platform === "win32"
        ? join(process.env["SystemRoot"] ?? "C:\\Windows", "System32", "tar.exe")
        : "tar";
    mustRun([tar, "-xf", join(work, "archive"), "-C", work]);
    copyFileSync(join(work, exe(binary)), target);
    if (process.platform !== "win32") {
      chmodSync(target, 0o755);
    }
    return target;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
};

step("OMP");
const ompVersion = run(["omp", "--version"]).stdout.trim();
if (!ompVersion.startsWith("omp/")) {
  throw new Error(
    `OMP not found. Install it first: bun install -g ${versions.omp.package}@${versions.omp.version}`,
  );
}
console.log(ompVersion);

step("Marketplace and pinned plugins");
const listed = run(["omp", "plugin", "marketplace", "list"]).stdout;
if (listed.includes(MARKETPLACE)) {
  mustRun(["omp", "plugin", "marketplace", "update", MARKETPLACE]);
} else {
  mustRun(["omp", "plugin", "marketplace", "add", KIT_ROOT]);
}
const listedJson = PluginList.parse(
  JSON.parse(run(["omp", "plugin", "list", "--json"]).stdout || "{}"),
);
const installedIds = (listedJson.marketplace ?? []).map((plugin) => plugin.id);
const kitPlugins = new Set(["hi-quality-kit", ...Object.keys(versions.plugins)]);
// OMP refuses two installs of one plugin package, so the same plugin from another marketplace
// (e.g. ponytail@ponytail) must go before the pinned copy can install. Ask once, then swap.
const upstream = installedIds.filter((id) => {
  const [name, market] = id.split("@");
  return name !== undefined && market !== MARKETPLACE && kitPlugins.has(name);
});
if (upstream.length > 0) {
  console.log(`These plugins are installed from their own marketplaces: ${upstream.join(", ")}`);
  console.log(
    "The kit replaces each with its pinned copy (same plugin, fixed commit). Settings are kept by OMP.",
  );
  if (!yes) {
    throw new Error(
      "stopped: nothing changed. Ask the owner whether to replace them; on yes, re-run with --yes.",
    );
  }
  for (const id of upstream) {
    mustRun(["omp", "plugin", "uninstall", id]);
    console.log(`${id}: uninstalled (replaced by the pinned copy)`);
  }
}
const installPlugin = (name: string): void => {
  const id = `${name}@${MARKETPLACE}`;
  const verb = installedIds.includes(id) ? "upgrade" : "install";
  mustRun(["omp", "plugin", verb, id]);
  console.log(`${id}: ${verb === "install" ? "installed" : "upgraded"}`);
};
// OMP copies a local plugin source whole; the kit's dev node_modules (~480 MB) made that copy take minutes,
// so it waits beside the repo during the copy. A run killed mid-copy leaves it there; the next run restores it.
const modules = join(KIT_ROOT, "node_modules");
const aside = join(KIT_ROOT, "..", ".hqk-node_modules-aside");
if (existsSync(aside) && !existsSync(modules)) {
  renameSync(aside, modules);
}
const moved = existsSync(modules);
if (moved) {
  renameSync(modules, aside);
}
try {
  installPlugin("hi-quality-kit");
} finally {
  if (moved) {
    renameSync(aside, modules);
  }
}
for (const [name, { version }] of Object.entries(versions.plugins)) {
  // Pinned to a commit: an installed copy at the pinned version needs no re-copy.
  if (
    installedIds.includes(`${name}@${MARKETPLACE}`) &&
    existsSync(join(pluginsDir, "cache", "plugins", `${MARKETPLACE}___${name}___${version}`))
  ) {
    console.log(`${name}@${MARKETPLACE}: already ${version}`);
  } else {
    installPlugin(name);
  }
}

// A plugin the kit stopped pinning (impeccable, database-skills, email-best-practices) would keep its skills in every session.
for (const id of installedIds) {
  const [name, market] = id.split("@");
  if (market === MARKETPLACE && name !== undefined && !kitPlugins.has(name)) {
    mustRun(["omp", "plugin", "uninstall", id]);
    console.log(`${id}: uninstalled (no longer pinned)`);
  }
}

const agent = agentDir();

step(`codebase-memory-mcp ${versions.binaries["codebase-memory-mcp"]?.version}`);
const cbm = await installFromRelease("codebase-memory-mcp", "codebase-memory-mcp");
// Writes the MCP entry, the codebase-memory skill and its three agents into OMP's agent dir.
mustRun([cbm, "install", "--clients=omp", "-y"]);
// Upstream default is off, which leaves every project unindexed and every graph lookup empty.
mustRun([cbm, "config", "set", "auto_index", "true"]);
// A CLI-indexed repo is never watched; this keeps a session-indexed one fresh. OMP and cbm have no tool
// allow-list, so every cbm tool schema stays in context (the routing policy in AGENTS.md says which to use).
mustRun([cbm, "config", "set", "auto_watch", "true"]);

const { codegraph, graphify } = versions.codeIntel;
step("Modern CLI tools");
try {
  await installCliTools({ dryRun: false });
} catch (error) {
  console.log(`skipped (non-fatal): ${String(error)}\n  retry: bun scripts/cli-tools.ts`);
}

step(`codegraph ${codegraph.version}`);
if (toolVersion("codegraph") === codegraph.version) {
  console.log("already at the pin");
} else {
  // --prefix keeps the binary in ~/.local/bin beside the other kit tools: no sudo, no root-owned npm dir.
  const prefix = process.platform === "win32" ? [] : ["--prefix", join(homedir(), ".local")];
  mustRun(["npm", "install", "-g", ...prefix, `${codegraph.npm}@${codegraph.version}`]);
  console.log(`installed ${codegraph.npm}@${codegraph.version}`);
}

step(`graphify ${graphify.version}`);
if (toolVersion("graphify") === graphify.version) {
  console.log("already at the pin");
} else {
  const uv = await ensureUv();
  if (!pythonOk()) {
    mustRun([uv, "python", "install", "3.12"]);
  }
  const spec = `${graphify.pypi}[${graphify.extras.join(",")}]==${graphify.version}`;
  // UV_TOOL_BIN_DIR puts graphify and graphify-mcp in ~/.local/bin; the pin is exact, so reinstall replaces.
  const env = { ...process.env, UV_TOOL_BIN_DIR: binDir };
  const result = Bun.spawnSync([uv, "tool", "install", "--force", spec], { env });
  if (result.exitCode !== 0) {
    throw new Error(`uv tool install ${spec} failed:\n${result.stderr.toString()}`);
  }
  console.log(`installed ${spec}`);
}

step(`gitleaks ${versions.binaries["gitleaks"]?.version}`);
console.log(await installFromRelease("gitleaks", "gitleaks"));

step("MCP servers");
const mcpFile = join(agent, "mcp.json");
const mcp = readJsonFile(mcpFile, McpConfig);
// graphify-mcp stays unregistered: the CLI's terse lookups cover it with no schema cost.
mcp.mcpServers = mergeMcpServers(mcp.mcpServers, WANTED_MCP);
writeJson(mcpFile, mcp);
console.log(`${mcpFile}: ${Object.keys(WANTED_MCP).join(", ")}`);

step("Settings");
const current = ompConfig();
for (const [key, value] of Object.entries(SETTINGS)) {
  if (current.get(key) !== value) {
    mustRun(["omp", "config", "set", key, value]);
  }
  console.log(`${key} = ${value}`);
}
const roles = modelRoles(current.get("modelRoles") ?? "{}");
const wantRoles = JSON.stringify({ ...roles, ...MODEL_ROLES });
if (JSON.stringify(roles) !== wantRoles) {
  mustRun(["omp", "config", "set", "modelRoles", wantRoles]);
}
console.log(`modelRoles = ${wantRoles}`);

// Both plugins read `defaultMode` at session start, in subagents too.
const configHome = process.env["XDG_CONFIG_HOME"] ?? join(homedir(), ".config");
for (const [name, defaultMode] of Object.entries(DEFAULT_MODES)) {
  const file = join(configHome, name, "config.json");
  mkdirSync(dirname(file), { recursive: true });
  writeJson(file, { ...readJsonFile(file, z.looseObject({})), defaultMode });
  console.log(`${file}: defaultMode = ${defaultMode}`);
}
step("Loose copies of pinned skills");

const moves = duplicateMoves(
  looseSkillRoots(agent).flatMap((root) => skillDirs(root)),
  pinnedSkillNames(),
  homedir(),
  join(agent, "skills-moved-by-hqk", new Date().toISOString().replaceAll(":", "-")),
);
if (moves.length > 0 && !yes) {
  throw new Error(
    `stopped: ${moves.map(([from]) => from).join(", ")} duplicate pinned skills, so which copy loads is not stable. Ask the owner whether to move them out of OMP's reach; on yes, re-run with --yes.`,
  );
}
for (const [from, to] of moves) {
  mkdirSync(dirname(to), { recursive: true });
  renameSync(from, to);
  console.log(`${from}: moved to ${to}`);
}
if (moves.length === 0) {
  console.log("none");
}

console.log(`\nDone. Next: README.md "Install" step 6.`);
