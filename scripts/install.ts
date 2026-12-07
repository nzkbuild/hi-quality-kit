// Sets up a machine for the hi-quality-kit method. Safe to re-run.
// Usage: bun scripts/install.ts   (respects OMP_PROFILE)
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import {
  KIT_ROOT,
  SETTINGS,
  PluginList,
  MARKETPLACE,
  McpConfig,
  agentDir,
  binDir,
  exe,
  fetchVerified,
  installedVersion,
  mustRun,
  readJsonFile,
  run,
  versions,
  writeJson,
} from "./lib";

const step = (text: string): void => console.log(`\n== ${text}`);

const ask = async (question: string): Promise<string> => {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
};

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
const kitPlugins = ["hi-quality-kit", ...Object.keys(versions.plugins)];
// OMP refuses two installs of one plugin package, so the same plugin from another marketplace
// (e.g. ponytail@ponytail) must go before the pinned copy can install. Ask once, then swap.
const upstream = installedIds.filter((id) => {
  const [name, market] = id.split("@");
  return name !== undefined && market !== MARKETPLACE && kitPlugins.includes(name);
});
if (upstream.length > 0) {
  console.log(`These plugins are installed from their own marketplaces: ${upstream.join(", ")}`);
  console.log(
    "The kit replaces each with its pinned copy (same plugin, fixed commit). Settings are kept by OMP.",
  );
  const answer = process.argv.includes("--yes") ? "y" : await ask("Replace them? [y/N] ");
  if (answer.trim().toLowerCase() !== "y") {
    throw new Error("stopped: nothing changed. Re-run and answer y, or pass --yes.");
  }
  for (const id of upstream) {
    mustRun(["omp", "plugin", "uninstall", id]);
    console.log(`${id}: uninstalled (replaced by the pinned copy)`);
  }
}
for (const name of kitPlugins) {
  const id = `${name}@${MARKETPLACE}`;
  const verb = installedIds.includes(id) ? "upgrade" : "install";
  mustRun(["omp", "plugin", verb, id]);
  console.log(`${id}: ${verb === "install" ? "installed" : "upgraded"}`);
}

step(`caveman ${versions.caveman.version}`);
// caveman's own OMP installer needs Node 22.13+; installed from the pinned commit, not the movable tag.
mustRun([
  "npx",
  "-y",
  `github:${versions.caveman.repo}#${versions.caveman.sha}`,
  "--",
  "--only",
  "omp",
  "--non-interactive",
]);

step(`codebase-memory-mcp ${versions.binaries["codebase-memory-mcp"]?.version}`);
const cbm = await installFromRelease("codebase-memory-mcp", "codebase-memory-mcp");
// Writes the MCP entry, the codebase-memory skill and its three agents into OMP's agent dir.
mustRun([cbm, "install", "--clients=omp", "-y"]);
// Upstream default is off, which leaves every project unindexed and every graph lookup empty.
mustRun([cbm, "config", "set", "auto_index", "true"]);

step(`gitleaks ${versions.binaries["gitleaks"]?.version}`);
console.log(await installFromRelease("gitleaks", "gitleaks"));

step("MCP servers");
const mcpFile = join(agentDir(), "mcp.json");
const mcp = readJsonFile(mcpFile, McpConfig);
// A server the owner disabled (`"enabled": false`) stays disabled.
const Disabled = z.looseObject({ enabled: z.literal(false) });
const disabled = (name: string): boolean => Disabled.safeParse(mcp.mcpServers?.[name]).success;
mcp.mcpServers = {
  ...mcp.mcpServers,
  ...Object.fromEntries(
    Object.entries(versions.mcp).map(([name, server]) => [
      name,
      disabled(name) ? { ...server, enabled: false } : server,
    ]),
  ),
};
writeJson(mcpFile, mcp);
console.log(`${mcpFile}: ${Object.keys(versions.mcp).join(", ")}`);

step("Settings");
for (const [key, value] of Object.entries(SETTINGS)) {
  mustRun(["omp", "config", "set", key, value]);
  console.log(`${key} = ${value}`);
}

console.log(
  `\nDone. Make sure ${binDir} is on PATH, pick your models in OMP (/model, incl. an advisor model cheaper than default and a typesafe/jev judge), then run: bun scripts/doctor.ts`,
);
