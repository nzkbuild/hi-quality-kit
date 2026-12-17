import { existsSync, readFileSync, statSync } from "node:fs";
import nodePath from "node:path";

import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent/extensibility/extensions";
import type {
  InstalledPluginsRegistry,
  MarketplacesRegistry,
} from "@oh-my-pi/pi-coding-agent/extensibility/plugins/marketplace/types";

import kit from "../.omp-plugin/plugin.json" with { type: "json" };
import pinned from "../versions.json" with { type: "json" };

const MARKETPLACE = "hi-quality-kit";

const readJson = (path: string): unknown =>
  existsSync(path)
    ? (JSON.parse(readFileSync(path, "utf-8")) as unknown)
    : undefined;

const isMarketplaces = (value: unknown): value is MarketplacesRegistry =>
  typeof value === "object" &&
  value !== null &&
  "marketplaces" in value &&
  Array.isArray(value.marketplaces);

const isInstalledPlugins = (
  value: unknown
): value is InstalledPluginsRegistry =>
  typeof value === "object" &&
  value !== null &&
  "plugins" in value &&
  typeof value.plugins === "object" &&
  value.plugins !== null;

/** OMP's installed-plugin registry under `pluginsDir`, or undefined when absent or malformed. */
export const installedPlugins = (
  pluginsDir: string
): InstalledPluginsRegistry | undefined => {
  const plugins = readJson(nodePath.join(pluginsDir, "installed_plugins.json"));
  return isInstalledPlugins(plugins) ? plugins : undefined;
};

export const driftedFiles = (source: string, installed: string): string[] => {
  const listed = Bun.spawnSync(["git", "ls-files", "-z"], { cwd: source });
  if (listed.exitCode !== 0) {
    return ["(source is not a git checkout)"];
  }
  return listed.stdout
    .toString()
    .split("\0")
    .filter((path) => path !== "" && existsSync(nodePath.join(source, path)))
    .filter((path) => {
      const copy = nodePath.join(installed, path);
      return (
        !existsSync(copy) ||
        !readFileSync(copy).equals(readFileSync(nodePath.join(source, path)))
      );
    });
};

export const commitsBehind = (source: string): number => {
  const count = Bun.spawnSync(
    ["git", "rev-list", "--count", "HEAD..@{upstream}"],
    {
      cwd: source,
    }
  );
  return count.exitCode === 0 ? Number(count.stdout.toString().trim()) : 0;
};

const DAY_MS = 86_400_000;

const fetchIfDue = (source: string): void => {
  const path = Bun.spawnSync(["git", "rev-parse", "--git-path", "FETCH_HEAD"], {
    cwd: source,
  });
  if (path.exitCode !== 0) {
    return;
  }
  const file = nodePath.resolve(source, path.stdout.toString().trim());
  if (!existsSync(file) || Date.now() - statSync(file).mtimeMs > DAY_MS) {
    Bun.spawnSync(["git", "fetch", "--quiet"], { cwd: source, timeout: 5000 });
  }
};

export const pluginGaps = (
  pins: Record<string, { version: string }>,
  registry: InstalledPluginsRegistry | undefined
): string[] =>
  Object.entries(pins).flatMap(([name, { version }]) => {
    const have = registry?.plugins[`${name}@${MARKETPLACE}`]?.[0]?.version;
    if (have === version) {
      return [];
    }
    return [
      `${name}: ${have === undefined ? "missing" : `installed ${have}`}, pinned ${version}`,
    ];
  });

/** Plain warning (one line, or none) when the installed kit's version is not the checkout's, naming the command. */
export const staleKit = (
  installedVersion: string | undefined,
  repoVersion: string,
  source: string
): string[] =>
  installedVersion === repoVersion
    ? []
    : [
        `installed kit ${installedVersion ?? "missing"} is not the checkout's ${repoVersion}; sessions keep the old rules until you run: bun ${nodePath.join(source, "scripts", "install.ts")}`,
      ];

/** The checkout's `.omp-plugin/plugin.json` version, or undefined when unreadable. */
export const repoVersion = (source: string): string | undefined => {
  const plugin = readJson(nodePath.join(source, ".omp-plugin", "plugin.json"));
  return typeof plugin === "object" &&
    plugin !== null &&
    "version" in plugin &&
    typeof plugin.version === "string"
    ? plugin.version
    : undefined;
};

/** The pins every machine installs: plugins no stack owns (stack plugins install per project). */
export const corePins = (): Record<string, { version: string }> => {
  const stack = new Set(Object.values(pinned.stackPlugins).flat());
  return Object.fromEntries(
    Object.entries(pinned.plugins).filter(([name]) => !stack.has(name))
  );
};

/** Every plugin gap for this machine: a stale kit install first, then the core pins. */
export const kitGaps = (
  registry: InstalledPluginsRegistry | undefined,
  repoKitVersion: string,
  source: string
): string[] => [
  ...staleKit(
    registry?.plugins[`hi-quality-kit@${MARKETPLACE}`]?.[0]?.version,
    repoKitVersion,
    source
  ),
  ...pluginGaps(corePins(), registry),
];

const problems = (
  installed: string
): { source: string | undefined; issues: string[]; behind: number } => {
  const cacheDir = nodePath.join(installed, "..", "..");
  const pluginsDir = nodePath.join(cacheDir, "..");
  const ompDir = nodePath.join(pluginsDir, "..");
  const markets = readJson(nodePath.join(ompDir, "marketplaces.json"));
  const entry = isMarketplaces(markets)
    ? markets.marketplaces.find((market) => market.name === MARKETPLACE)
    : undefined;
  const source = entry?.sourceType === "local" ? entry.sourceUri : undefined;
  const issues = pluginGaps(corePins(), installedPlugins(pluginsDir));
  if (source === undefined) {
    return { source, issues, behind: 0 };
  }
  if (!existsSync(source)) {
    return {
      source,
      issues: [...issues, `kit checkout ${source} is missing`],
      behind: 0,
    };
  }
  issues.push(
    ...staleKit(kit.version, repoVersion(source) ?? kit.version, source)
  );
  const drift = driftedFiles(source, installed);
  if (drift.length > 0) {
    const more = drift.length > 5 ? ` and ${drift.length - 5} more` : "";
    issues.push(
      `installed kit differs from ${source}: ${drift.slice(0, 5).join(", ")}${more}`
    );
  }
  fetchIfDue(source);
  const behind = commitsBehind(source);
  if (behind > 0) {
    issues.push(`${source} is ${behind} commit(s) behind its remote branch`);
  }
  return { source, issues, behind };
};

export default function kitHealth(pi: ExtensionAPI): void {
  pi.on("session_start", (_event, ctx) => {
    if (ctx.agent.kind === "sub") {
      return;
    }
    const { source, issues, behind } = problems(
      nodePath.join(import.meta.dir, "..")
    );
    const { theme } = ctx.ui;
    const label = theme.fg("muted", "hi-quality-kit");
    if (issues.length === 0) {
      ctx.ui.setStatus(
        MARKETPLACE,
        `${theme.fg("success", "✔")} ${label} ${theme.fg("text", kit.version)}`
      );
      return;
    }
    ctx.ui.setStatus(
      MARKETPLACE,
      `${theme.fg("warning", "⚠")} ${label} ${theme.fg("warning", `out of date (${issues.length})`)}`
    );
    const pull = behind > 0 ? "git pull --ff-only && " : "";
    const fix = `cd ${source ?? "<kit checkout>"} && ${pull}bun scripts/install.ts && bun scripts/doctor.ts`;
    ctx.ui.notify(
      `hi-quality-kit out of date: ${issues.length} problem(s). Fix: ${fix}`,
      "warning"
    );
  });
}
