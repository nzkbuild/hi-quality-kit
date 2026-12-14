/** Shared pieces of scripts/cli-tools.ts: tool table, home-relative paths, shell and git helpers. */
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { KIT_ROOT } from "./lib";
import type { Tool } from "./cli-table";
import type { RunResult } from "./lib";

/** The Debian-named binaries the kit links under their upstream name. */
export const DEBIAN_LINKS: Record<string, string> = { fd: "fdfind", bat: "batcat" };
/** `sg` (also shipped by ast-grep-cli) is never linked: it would shadow /usr/bin/sg. */
export const UV_LINKS = ["ast-grep", "yq"];
export const SYSTEM_TOOLS = ["grep", "find", "cat", "ls", "sed", "diff", "top", "sg"];
const BEGIN = "# >>> hi-quality-kit >>>";
const END = "# <<< hi-quality-kit <<<";
export const RC_BLOCK = `${BEGIN}\n[ -f "$HOME/.local/share/hqk/shell.sh" ] && . "$HOME/.local/share/hqk/shell.sh"\n${END}\n`;
export const BLOCK_RE = new RegExp(`\\n?${BEGIN}[\\s\\S]*?${END}\\n?`, "u");
export const FIX = `bun ${join(KIT_ROOT, "scripts", "cli-tools.ts")}`;

// Every path derives from HOME at call time so tests can run in a temp HOME.
export const home = (): string => process.env["HOME"] ?? homedir();
export const localBin = (): string => join(home(), ".local", "bin");
export const hqkDir = (): string => join(home(), ".local", "share", "hqk");
export const uvBinDir = (): string => join(hqkDir(), "bin");
export const manifestFile = (): string => join(hqkDir(), "installed.json");

export const find = (name: string): string | undefined =>
  Bun.which(name, { PATH: `${localBin()}:${process.env["PATH"] ?? ""}` }) ?? undefined;
export const resolveTool = (tool: Tool): string | undefined =>
  tool.bins.map(find).find((path) => path !== undefined);

export const sh = (cmd: string[], env: Record<string, string> = {}): RunResult => {
  const proc = Bun.spawnSync(cmd, {
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      DEBIAN_FRONTEND: "noninteractive",
      UV_NO_MODIFY_PATH: "1",
      DO_NOT_TRACK: "1",
      ...env,
    },
  });
  return { code: proc.exitCode, stdout: proc.stdout.toString(), stderr: proc.stderr.toString() };
};

export const isLink = (path: string): boolean => {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
};
export const exists = (path: string): boolean => isLink(path) || existsSync(path);
export const read = (path: string): string => (existsSync(path) ? readFileSync(path, "utf8") : "");

export const git = (...args: string[]): RunResult => sh(["git", "config", "--global", ...args]);
export const deltaInclude = (): string => join(hqkDir(), "delta.gitconfig");
export const deltaIncluded = (): boolean =>
  git("--get-all", "include.path").stdout.split("\n").includes(deltaInclude());

/** Release binaries the kit copied into ~/.local/bin, so --uninstall removes exactly them. */
export const readManifest = (): { files: string[]; links: Record<string, string> } => {
  const parsed = z
    .union([
      z.array(z.string()),
      z.object({ files: z.array(z.string()), links: z.record(z.string(), z.string()) }),
    ])
    .parse(JSON.parse(read(manifestFile()) || "[]"));
  // Old manifests (a bare file list) name no links: those are the user's.
  return Array.isArray(parsed) ? { files: parsed, links: {} } : parsed;
};

/** The uv-tool version listed by `uv tool list` for a package, if installed. */
export const uvListed = (listed: string, pkg: string): string | undefined =>
  new RegExp(`^${pkg} v(\\S+)`, "mu").exec(listed)?.[1];
