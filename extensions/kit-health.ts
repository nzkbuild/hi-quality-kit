import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent/extensibility/extensions";
import type {
  InstalledPluginsRegistry,
  MarketplacesRegistry,
} from "@oh-my-pi/pi-coding-agent/extensibility/plugins/marketplace/types";
import kit from "../.omp-plugin/plugin.json" with { type: "json" };
import pinned from "../versions.json" with { type: "json" };
import { indexStates } from "../scripts/code-intel";
import { TOOLS } from "../scripts/cli-table";

const MARKETPLACE = "hi-quality-kit";

const readJson = (path: string): unknown =>
  existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as unknown) : undefined;

const isMarketplaces = (value: unknown): value is MarketplacesRegistry =>
  typeof value === "object" &&
  value !== null &&
  "marketplaces" in value &&
  Array.isArray(value.marketplaces);

const isInstalledPlugins = (value: unknown): value is InstalledPluginsRegistry =>
  typeof value === "object" &&
  value !== null &&
  "plugins" in value &&
  typeof value.plugins === "object" &&
  value.plugins !== null;

/** OMP's installed-plugin registry under `pluginsDir`, or undefined when absent or malformed. */
export const installedPlugins = (pluginsDir: string): InstalledPluginsRegistry | undefined => {
  const plugins = readJson(join(pluginsDir, "installed_plugins.json"));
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
    .filter((path) => path !== "" && existsSync(join(source, path)))
    .filter((path) => {
      const copy = join(installed, path);
      return !existsSync(copy) || !readFileSync(copy).equals(readFileSync(join(source, path)));
    });
};

export const commitsBehind = (source: string): number => {
  const count = Bun.spawnSync(["git", "rev-list", "--count", "HEAD..@{upstream}"], {
    cwd: source,
  });
  return count.exitCode === 0 ? Number(count.stdout.toString().trim()) : 0;
};

const DAY_MS = 86_400_000;

const fetchIfDue = (source: string): void => {
  const path = Bun.spawnSync(["git", "rev-parse", "--git-path", "FETCH_HEAD"], { cwd: source });
  if (path.exitCode !== 0) {
    return;
  }
  const file = resolve(source, path.stdout.toString().trim());
  if (!existsSync(file) || Date.now() - statSync(file).mtimeMs > DAY_MS) {
    Bun.spawnSync(["git", "fetch", "--quiet"], { cwd: source, timeout: 5000 });
  }
};

export const pluginGaps = (
  pins: Record<string, { version: string }>,
  registry: InstalledPluginsRegistry | undefined,
): string[] =>
  Object.entries(pins).flatMap(([name, { version }]) => {
    const have = registry?.plugins[`${name}@${MARKETPLACE}`]?.[0]?.version;
    if (have === version) {
      return [];
    }
    return [`${name}: ${have === undefined ? "missing" : `installed ${have}`}, pinned ${version}`];
  });

const problems = (
  installed: string,
): { source: string | undefined; issues: string[]; behind: number } => {
  const cacheDir = join(installed, "..", "..");
  const pluginsDir = join(cacheDir, "..");
  const ompDir = join(pluginsDir, "..");
  const markets = readJson(join(ompDir, "marketplaces.json"));
  const entry = isMarketplaces(markets)
    ? markets.marketplaces.find((market) => market.name === MARKETPLACE)
    : undefined;
  const source = entry?.sourceType === "local" ? entry.sourceUri : undefined;
  const issues = pluginGaps(pinned.plugins, installedPlugins(pluginsDir));
  if (source === undefined) {
    return { source, issues, behind: 0 };
  }
  if (!existsSync(source)) {
    return { source, issues: [...issues, `kit checkout ${source} is missing`], behind: 0 };
  }
  const drift = driftedFiles(source, installed);
  if (drift.length > 0) {
    const more = drift.length > 5 ? ` and ${drift.length - 5} more` : "";
    issues.push(`installed kit differs from ${source}: ${drift.slice(0, 5).join(", ")}${more}`);
  }
  fetchIfDue(source);
  const behind = commitsBehind(source);
  if (behind > 0) {
    issues.push(`${source} is ${behind} commit(s) behind its remote branch`);
  }
  return { source, issues, behind };
};

/** Graph tools missing from PATH and indexes of `root` that are missing or older than its last commit (none outside git). */
export const graphGaps = (root: string): string[] => [
  ...["codegraph", "graphify"]
    .filter((tool) => Bun.which(tool) === null)
    .map((tool) => `${tool} missing`),
  ...Object.entries(indexStates(root) ?? {})
    .filter(([, state]) => state !== "fresh")
    .map(([index, state]) => `${index} index ${state}`),
];

/** The modern CLI tools (scripts/cli-table.ts) found nowhere on PATH (optional ones skipped), by `Bun.which` only (Debian `fdfind`/`batcat` count). */
export const missingCliTools = (PATH = Bun.env["PATH"] ?? ""): string[] =>
  TOOLS.filter(
    (tool) => tool.optional !== true && tool.bins.every((bin) => Bun.which(bin, { PATH }) === null),
  ).map((tool) => tool.name);

export default function kitHealth(pi: ExtensionAPI): void {
  pi.on("session_start", (_event, ctx) => {
    if (ctx.agent.kind === "sub") {
      return;
    }
    const { source, issues, behind } = problems(join(import.meta.dir, ".."));
    const { theme } = ctx.ui;
    const label = theme.fg("muted", "hi-quality-kit");
    if (issues.length === 0) {
      const gaps = graphGaps(process.cwd());
      const cli = missingCliTools().length;
      const graphNote =
        gaps.length === 0 ? "" : ` ${theme.fg("warning", `graph: ${gaps.join(", ")}`)}`;
      const cliNote =
        cli === 0
          ? ""
          : ` ${theme.fg("warning", `cli: ${cli} tools missing (bun ${join(import.meta.dir, "..", "scripts", "cli-tools.ts")})`)}`;
      ctx.ui.setStatus(
        MARKETPLACE,
        `${theme.fg("success", "✔")} ${label} ${theme.fg("text", kit.version)}${graphNote}${cliNote}`,
      );
      return;
    }
    ctx.ui.setStatus(
      MARKETPLACE,
      `${theme.fg("warning", "⚠")} ${label} ${theme.fg("warning", `out of date (${issues.length})`)}`,
    );
    const pull = behind > 0 ? "git pull --ff-only && " : "";
    const fix = `cd ${source ?? "<kit checkout>"} && ${pull}bun scripts/install.ts && bun scripts/doctor.ts`;
    const content = `hi-quality-kit is out of date on this machine:\n- ${issues.join("\n- ")}\nBefore the owner's task, run \`${fix}\`, then tell the owner to start a new session so OMP loads the updated kit.`;
    pi.sendMessage(
      { customType: "hqk-kit-health", content, display: true },
      { deliverAs: "nextTurn" },
    );
    ctx.ui.notify(
      `hi-quality-kit out of date: ${issues.length} problem(s). Fix: ${fix}`,
      "warning",
    );
  });
}
