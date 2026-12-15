// Removes what kit versions before 3.0.0 left on a machine: the code-intelligence tools, the modern-CLI tools
// and the shell-rc hook. Safe to re-run; paths derive from `home` so tests can use a temp HOME.
import {
  existsSync,
  lstatSync,
  readFileSync,
  readlinkSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import nodePath from "node:path";

import { z } from "zod";

const Manifest = z.union([
  z.array(z.string()),
  z.object({
    files: z.array(z.string()),
    links: z.record(z.string(), z.string()),
  }),
]);
const RC_BLOCK =
  /(?:^|\n)# >>> hi-quality-kit >>>[\s\S]*?# <<< hi-quality-kit <<</u;

const uvUninstall = (bin: string, hqk: string): string[] => {
  const uv = Bun.which("uv", { PATH: `${bin}:${process.env["PATH"] ?? ""}` });
  if (uv === null) {
    return [];
  }
  return [
    ["graphifyy", bin],
    ["ast-grep-cli", nodePath.join(hqk, "bin")],
    ["yq", nodePath.join(hqk, "bin")],
  ].flatMap(([pkg = "", dir = ""]) =>
    Bun.spawnSync([uv, "tool", "uninstall", pkg], {
      env: { ...process.env, UV_TOOL_BIN_DIR: dir },
    }).exitCode === 0
      ? [`uv tool uninstall ${pkg}`]
      : []
  );
};

/** A link goes only while it points where the kit put it. */
const removeLinks = (
  bin: string,
  hqk: string,
  links: Record<string, string>
): string[] =>
  [...new Set(["ast-grep", "yq", ...Object.keys(links)])].flatMap((name) => {
    const link = nodePath.join(bin, name);
    const target =
      lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink() === true
        ? readlinkSync(link)
        : undefined;
    if (
      target === undefined ||
      (target !== links[name] && !target.startsWith(hqk + nodePath.sep))
    ) {
      return [];
    }
    unlinkSync(link);
    return [`removed ${link}`];
  });

/** Drops the rc block that sourced the old shell module; deletes an rc file the kit alone created. */
const removeRcBlocks = (home: string): string[] =>
  [".bashrc", ".zshrc"].flatMap((rc) => {
    const path = nodePath.join(home, rc);
    const text = existsSync(path) ? readFileSync(path, "utf-8") : "";
    if (!RC_BLOCK.test(text)) {
      return [];
    }
    const rest = text.replace(RC_BLOCK, "");
    if (rest.trim() === "" && !existsSync(`${path}.hqk-backup`)) {
      unlinkSync(path);
    } else {
      writeFileSync(path, rest);
    }
    return [`${rc}: hqk block removed`];
  });

/** `oldMcp`: the agent's mcp.json still named a server an older kit registered (read before install rewrites it). */
export const cleanLegacy = (
  home: string,
  agent: string,
  oldMcp = false
): string[] => {
  const bin = nodePath.join(home, ".local", "bin");
  const hqk = nodePath.join(home, ".local", "share", "hqk");
  // Without a kit footprint the tools below are the owner's own; only the kit's own rc block goes.
  if (!existsSync(hqk) && !oldMcp) {
    return removeRcBlocks(home);
  }
  const manifestFile = nodePath.join(hqk, "installed.json");
  const manifest = existsSync(manifestFile)
    ? Manifest.parse(JSON.parse(readFileSync(manifestFile, "utf-8")))
    : [];
  // Release binaries the old cli-tools.ts recorded, and the links it made.
  const [files, links] = Array.isArray(manifest)
    ? [manifest, {}]
    : [manifest.files, manifest.links];
  // A manifest entry outside the kit's bin and hqk folders is never the kit's to delete.
  const inKit = (path: string): boolean =>
    [bin, hqk].some((dir) =>
      nodePath.resolve(path).startsWith(dir + nodePath.sep)
    );
  const log = [...uvUninstall(bin, hqk), ...removeLinks(bin, hqk, links)];
  const delta = nodePath.join(hqk, "delta.gitconfig");
  if (existsSync(delta)) {
    Bun.spawnSync([
      "git",
      "config",
      "--global",
      "--fixed-value",
      "--unset-all",
      "include.path",
      delta,
    ]);
  }
  log.push(...removeRcBlocks(home));
  for (const path of [
    ...files.filter((file) => inKit(file)),
    hqk,
    nodePath.join(bin, "codebase-memory-mcp"),
    nodePath.join(bin, "codegraph"),
    nodePath.join(home, ".local", "lib", "node_modules", "@colbymchenry"),
    nodePath.join(home, ".cache", "codebase-memory-mcp"),
    nodePath.join(agent, "skills", "codebase-memory"),
    ...[
      "codebase-memory",
      "codebase-memory-scout",
      "codebase-memory-auditor",
    ].map((name) => nodePath.join(agent, "agents", `${name}.md`)),
  ]) {
    if (existsSync(path)) {
      rmSync(path, { recursive: true, force: true });
      log.push(`removed ${path}`);
    }
  }
  return log;
};
