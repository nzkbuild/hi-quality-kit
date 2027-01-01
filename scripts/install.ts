// Sets up a machine for the hi-quality-kit method. Safe to re-run.

import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { availableParallelism, homedir, tmpdir } from "node:os";
import nodePath from "node:path";

import { z } from "zod";

import { corePins } from "../extensions/kit-health";
import {
  CHROMIUM_ADVICE,
  cd4aConfigFile,
  findChromium,
  writeBrowserConfig,
} from "./browser-setup";
import { cleanLegacy } from "./legacy-cleanup";
import {
  DEFAULT_MODES,
  KIT_ROOT,
  PluginList,
  MARKETPLACE,
  McpConfig,
  agentDir,
  binDir,
  exe,
  fetchVerified,
  installedVersion,
  platformKey,
  kitSettings,
  mustRun,
  ompConfig,
  pluginsDir,
  readJsonFile,
  run,
  versions,
  writeJson,
} from "./lib";
import { duplicateMoves, looseSkillRoots, skillDirs } from "./lib-skills";
import {
  BUDGETS,
  DEFAULT_WARN_COST,
  argValue,
  changesFor,
  isBudget,
  numberArg,
  ownerValues,
} from "./owner-settings";
import {
  buildMirrorSkills,
  ensureMirror,
  pinnedSkillNames,
  withMirror,
} from "./pstack-mirror";

const step = (text: string): void => console.log(`\n== ${text}`);
const yes = process.argv.includes("--yes");

// Owner-only settings (`kit-setup` asks for them): a budget's models and the warn cost. Writes nothing without --apply.
const ownerSettings = (budget: string): void => {
  if (!isBudget(budget)) {
    throw new Error(
      `--budget must be one of ${Object.keys(BUDGETS).join(", ")}`
    );
  }
  const warnCost = numberArg("--warn-cost", DEFAULT_WARN_COST);
  const current = ompConfig();
  const wanted = ownerValues(budget, warnCost, current);
  const diff = changesFor(wanted, current);
  for (const change of diff) {
    console.log(`${change.key}: ${change.from} -> ${change.to}`);
  }
  // No cost cap: a leftover session.maxCost is cleared, since it stops work.
  const cap = current.get("session.maxCost");
  if (cap !== undefined) {
    console.log(`session.maxCost: ${cap} -> (unset)`);
  }
  if (!process.argv.includes("--apply")) {
    console.log(
      diff.length === 0 && cap === undefined
        ? "owner settings already match"
        : "dry run: nothing written. Re-run with --apply"
    );
    return;
  }
  for (const [key, value] of Object.entries(wanted)) {
    if (
      diff.some(
        (change) => change.key === key || change.key.startsWith(`${key}.`)
      )
    ) {
      mustRun(["omp", "config", "set", key, value]);
    }
  }
  if (cap !== undefined) {
    mustRun(["omp", "config", "reset", "session.maxCost"]);
  }
  console.log(`owner settings written: budget ${budget}`);
};

const budgetArg = argValue("--budget");
if (budgetArg !== undefined) {
  ownerSettings(budgetArg);
  process.exit(0);
}

const installFromRelease = async (
  name: string,
  binary: string
): Promise<string> => {
  const pin = versions.binaries[name];
  if (pin === undefined) {
    throw new Error(`no pin for ${name}`);
  }
  const target = nodePath.join(binDir, exe(binary));
  // Skip when already at the pin: no 300 MB re-download, no overwriting a binary a running OMP holds open.
  if (existsSync(target) && installedVersion(target).includes(pin.version)) {
    console.log(`${target}: already ${pin.version}`);
    return target;
  }
  mkdirSync(binDir, { recursive: true });
  const work = mkdtempSync(nodePath.join(tmpdir(), `hqk-${name}-`));
  try {
    const asset = await fetchVerified(pin, nodePath.join(work, "archive"));
    console.log(`${asset.file}: checksum ok`);
    // Windows' own bsdtar reads .zip; Git Bash's GNU tar (often first on PATH) cannot.
    const tar =
      process.platform === "win32"
        ? nodePath.join(
            process.env["SystemRoot"] ?? "C:\\Windows",
            "System32",
            "tar.exe"
          )
        : "tar";
    mustRun([tar, "-xf", nodePath.join(work, "archive"), "-C", work]);
    copyFileSync(nodePath.join(work, exe(binary)), target);
    if (process.platform !== "win32") {
      chmodSync(target, 0o755);
    }
    return target;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
};

/** Unpacks a pinned release that is a folder, not one file, and links its launcher into the bin folder. */
const installBundle = async (name: string): Promise<string> => {
  const pin = versions.binaries[name];
  if (pin?.assets[platformKey] === undefined) {
    return `${name}: no release for ${platformKey}, skipped`;
  }
  const link = nodePath.join(binDir, name);
  const dir = nodePath.join(homedir(), ".local", "share", name);
  if (
    existsSync(dir) &&
    existsSync(link) &&
    installedVersion(link).includes(pin.version)
  ) {
    return `${link}: already ${pin.version}`;
  }
  const work = mkdtempSync(nodePath.join(tmpdir(), `hqk-${name}-`));
  try {
    const archive = nodePath.join(work, "archive");
    const asset = await fetchVerified(pin, archive);
    console.log(`${asset.file}: checksum ok`);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    mustRun(["tar", "-xzf", archive, "-C", dir, "--strip-components=1"]);
    mkdirSync(binDir, { recursive: true });
    rmSync(link, { force: true });
    symlinkSync(nodePath.join(dir, "bin", name), link);
    return link;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
};

step("OMP");
const ompVersion = run(["omp", "--version"]).stdout.trim();
if (!ompVersion.startsWith("omp/")) {
  throw new Error(
    `OMP not found. Install it first: bun install -g ${versions.omp.package}@${versions.omp.version}`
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
  JSON.parse(run(["omp", "plugin", "list", "--json"]).stdout || "{}")
);
const installedIds = (listedJson.marketplace ?? []).map((plugin) => plugin.id);
const userIds = (listedJson.marketplace ?? [])
  .filter((plugin) => plugin.scope === "user")
  .map((plugin) => plugin.id);
const core = corePins();
const kitPlugins = new Set(["hi-quality-kit", ...Object.keys(core)]);
// OMP refuses two installs of one plugin package, so the same plugin from another marketplace
// (e.g. ponytail@ponytail) must go before the pinned copy can install. Ask once, then swap.
const upstream = installedIds.filter((id) => {
  const [name, market] = id.split("@");
  return name !== undefined && market !== MARKETPLACE && kitPlugins.has(name);
});
if (upstream.length > 0) {
  console.log(
    `These plugins are installed from their own marketplaces: ${upstream.join(", ")}`
  );
  console.log(
    "The kit replaces each with its pinned copy (same plugin, fixed commit). Settings are kept by OMP."
  );
  if (!yes) {
    throw new Error(
      "stopped: nothing changed. Ask the owner whether to replace them; on yes, re-run with --yes."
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
const modules = nodePath.join(KIT_ROOT, "node_modules");
const aside = nodePath.join(KIT_ROOT, "..", ".hqk-node_modules-aside");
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
for (const [name, { version }] of Object.entries(core)) {
  // Pinned to a commit: an installed copy at the pinned version needs no re-copy.
  if (
    installedIds.includes(`${name}@${MARKETPLACE}`) &&
    existsSync(
      nodePath.join(
        pluginsDir,
        "cache",
        "plugins",
        `${MARKETPLACE}___${name}___${version}`
      )
    )
  ) {
    console.log(`${name}@${MARKETPLACE}: already ${version}`);
  } else {
    installPlugin(name);
  }
}

// A stack plugin (init-project installs it per project) or a retired pin would keep its skills in every session.
for (const id of userIds) {
  const [name, market] = id.split("@");
  if (market === MARKETPLACE && name !== undefined && !kitPlugins.has(name)) {
    mustRun(["omp", "plugin", "uninstall", id, "--scope", "user"]);
    console.log(
      `${id}: uninstalled from the user scope (stack plugins install per project)`
    );
  }
}

// Pinned skill repos (no plugin): a checkout per pin under the agent folder, read through `skills.customDirectories`.
step("Skill mirrors");
const mirrorRoot = nodePath.join(agentDir(), "kit");
for (const [name, pin] of Object.entries(versions.mirrors)) {
  const dir = ensureMirror(
    mirrorRoot,
    name,
    pin,
    `https://github.com/${pin.repo}.git`
  );
  console.log(`${dir}: ${pin.sha.slice(0, 7)}`);
  buildMirrorSkills(mirrorRoot, name, pin.sha);
}

const agent = agentDir();

step(`gitleaks ${versions.binaries["gitleaks"]?.version}`);
console.log(await installFromRelease("gitleaks", "gitleaks"));

// The code map behind `cg` (D145).
step(`codegraph ${versions.binaries["codegraph"]?.version}`);
console.log(await installBundle("codegraph"));
const codegraph = nodePath.join(binDir, "codegraph");
if (existsSync(codegraph)) {
  mustRun([codegraph, "telemetry", "off"]);
  const cg = nodePath.join(binDir, "cg");
  copyFileSync(nodePath.join(KIT_ROOT, "scripts", "cg"), cg);
  chmodSync(cg, 0o755);
}

step("MCP servers");
const mcpFile = nodePath.join(agent, "mcp.json");
const mcp = readJsonFile(mcpFile, McpConfig);
// Servers older kits registered are dropped; their tools are removed in the upgrade cleanup below.
const legacyMcp = new Set(["codebase-memory-mcp", "codegraph"]);
// The upgrade cleanup deletes old tools only on a machine an older kit set up; the entry is that proof, read before it is dropped.
const hadLegacyMcp = [...legacyMcp].some(
  (name) => mcp.mcpServers?.[name] !== undefined
);
// Design MCPs stay configured but off: their tool schemas cost context in every session. An agent turns one on
// with `o2ctl mcp mount <name>` (OMP skips a server whose entry says "enabled": false).
const wantedMcp = Object.fromEntries(
  Object.entries(versions.mcp).map(([name, server]) => {
    const old = mcp.mcpServers?.[name];
    return [
      name,
      { ...(typeof old === "object" ? old : {}), ...server, enabled: false },
    ];
  })
);
mcp.mcpServers = {
  ...Object.fromEntries(
    Object.entries(mcp.mcpServers ?? {}).filter(
      ([name]) => !legacyMcp.has(name)
    )
  ),
  ...wantedMcp,
};
writeJson(mcpFile, mcp);
console.log(
  `${mcpFile}: ${Object.keys(wantedMcp).join(", ")} (disabled until mounted)`
);

step("Settings");
const current = ompConfig();
const wanted = kitSettings(availableParallelism());
let customDirs = current.get("skills.customDirectories") ?? "";
for (const [name, pin] of Object.entries(versions.mirrors)) {
  customDirs = withMirror(customDirs, mirrorRoot, name, pin.sha);
}
if (customDirs !== "") {
  wanted["skills.customDirectories"] = customDirs;
}
for (const change of changesFor(wanted, current)) {
  mustRun(["omp", "config", "set", change.key, wanted[change.key] ?? ""]);
}
for (const [key, value] of Object.entries(wanted)) {
  console.log(`${key} = ${value}`);
}

// Both plugins read `defaultMode` at session start, in subagents too.
const configHome =
  process.env["XDG_CONFIG_HOME"] ?? nodePath.join(homedir(), ".config");
for (const [name, defaultMode] of Object.entries(DEFAULT_MODES)) {
  const file = nodePath.join(configHome, name, "config.json");
  mkdirSync(nodePath.dirname(file), { recursive: true });
  writeJson(file, { ...readJsonFile(file, z.looseObject({})), defaultMode });
  console.log(`${file}: defaultMode = ${defaultMode}`);
}
// Measurement runs headless on the machine's own Chromium; chrome-devtools reads only this global file.
const chromium = findChromium();
const cd4a = cd4aConfigFile();
writeBrowserConfig(cd4a, chromium, process.getuid?.() === 0);
console.log(`${cd4a}: headless, isolated, files under ${tmpdir()} only`);
console.log(
  chromium === undefined
    ? `no Chromium found. Ask the owner to run: ${CHROMIUM_ADVICE}, then re-run install.ts`
    : `executablePath = ${chromium}`
);
step("Loose copies of pinned skills");

const moves = duplicateMoves(
  looseSkillRoots(agent).flatMap((root) => skillDirs(root)),
  pinnedSkillNames(mirrorRoot),
  homedir(),
  nodePath.join(
    agent,
    "skills-moved-by-hqk",
    new Date().toISOString().replaceAll(":", "-")
  )
);
if (moves.length > 0 && !yes) {
  throw new Error(
    `stopped: ${moves.map(([from]) => from).join(", ")} duplicate pinned skills, so which copy loads is not stable. Ask the owner whether to move them out of OMP's reach; on yes, re-run with --yes.`
  );
}
for (const [from, to] of moves) {
  mkdirSync(nodePath.dirname(to), { recursive: true });
  renameSync(from, to);
  console.log(`${from}: moved to ${to}`);
}
if (moves.length === 0) {
  console.log("none");
}

step("Upgrade cleanup");
console.log(cleanLegacy(homedir(), agent, hadLegacyMcp).join("\n") || "none");

console.log(`\nDone. Next: README.md "Install" step 6.`);
