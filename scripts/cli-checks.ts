/** `cliChecks` (doctor, cli-tools --check) and `--uninstall` for scripts/cli-tools.ts. */
import { existsSync, readlinkSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Check } from "./doctor-lib";
import { versions } from "./lib";
import {
  BLOCK_RE,
  DEBIAN_LINKS,
  FIX,
  RC_BLOCK,
  SYSTEM_TOOLS,
  UV_LINKS,
  deltaInclude,
  deltaIncluded,
  find,
  git,
  home,
  hqkDir,
  isLink,
  localBin,
  read,
  readManifest,
  resolveTool,
  sh,
  uvBinDir,
  uvListed,
} from "./cli-env";
import { TOOLS } from "./cli-table";

const bashProbe = (script: string): string =>
  Bun.spawnSync(
    [
      "env",
      "-i",
      `HOME=${home()}`,
      "PATH=/usr/bin:/bin",
      "bash",
      "--noprofile",
      "--norc",
      "-c",
      script,
    ],
    { stdout: "pipe", stderr: "pipe" },
  ).stdout.toString();

const toolChecks = (add: Adder): void => {
  for (const tool of TOOLS) {
    const path = resolveTool(tool);
    add(`cli:${tool.name}`, path !== undefined, path ?? "not found", tool.optional);
  }
  const uv = find("uv");
  add("cli:uv", uv !== undefined, uv ?? "not found");
  const listed = uv === undefined ? "" : sh([uv, "tool", "list"]).stdout;
  for (const [pkg, pin] of Object.entries(versions.cli.uvTools)) {
    const have = uvListed(listed, pkg);
    add(`cli:${pkg}`, have === pin, `${have ?? "not installed"} (pin ${pin})`);
  }
  for (const name of UV_LINKS) {
    const path = join(localBin(), name);
    add(`cli:link:${name}`, isLink(path) && existsSync(path), path);
  }
};

const systemChecks = (add: Adder): void => {
  // A system tool must resolve to a system path even with ~/.local/bin first on PATH.
  const resolved = bashProbe(
    `PATH=${localBin()}:/usr/bin:/bin; for t in ${SYSTEM_TOOLS.join(" ")}; do echo "$t $(command -v $t)"; done`,
  );
  for (const line of resolved.trim().split("\n")) {
    const [name = "", path = ""] = line.split(" ");
    const absent = path === "";
    add(
      `cli:system:${name}`,
      absent || /^\/(usr\/)?s?bin\//u.test(path),
      absent ? "absent" : path,
      absent,
    );
  }
};

const shellChecks = (add: Adder): void => {
  const moduleFile = join(hqkDir(), "shell.sh");
  const block = read(join(home(), ".bashrc")).includes(RC_BLOCK);
  add("cli:shell-module", block && existsSync(moduleFile), "~/.bashrc block");
  const aliases = bashProbe(`. ${moduleFile} 2>/dev/null; alias`).trim();
  add("cli:no-aliases", aliases === "", aliases === "" ? "none" : (aliases.split("\n")[0] ?? ""));
  add("cli:git-delta", deltaIncluded(), "git include.path", true);
};

type Adder = (name: string, ok: boolean, detail: string, warn?: boolean) => void;

/** Fast, synchronous, never throws: a failure inside a probe becomes a failed check. */
export const cliChecks = (): Check[] => {
  const checks: Check[] = [];
  const add: Adder = (name, ok, detail, warn) => {
    checks.push({ name, ok, detail, fix: FIX, ...(warn === true ? { warn } : {}) });
  };
  try {
    toolChecks(add);
    systemChecks(add);
    shellChecks(add);
  } catch (error) {
    add("cli:checks", false, error instanceof Error ? error.message : String(error));
  }
  return checks;
};

const removeRcBlocks = (): void => {
  for (const rc of [".bashrc", ".zshrc"]) {
    const path = join(home(), rc);
    const text = read(path);
    if (!BLOCK_RE.test(text)) {
      continue;
    }
    const rest = text.replace(BLOCK_RE, "");
    if (rest.trim() === "" && !existsSync(`${path}.hqk-backup`)) {
      unlinkSync(path);
    } else {
      writeFileSync(path, rest);
    }
    console.log(`removed hqk block from ${rc}`);
  }
};

/** Only links that still point where the kit pointed them. */
const removeLinks = (): void => {
  const expected: Record<string, (target: string) => boolean> = {
    ...Object.fromEntries(
      Object.entries(DEBIAN_LINKS).map(([name, debian]) => [
        name,
        (target: string) => target.endsWith(`/${debian}`),
      ]),
    ),
    ...Object.fromEntries(
      UV_LINKS.map((name) => [name, (target: string) => target === join(uvBinDir(), name)]),
    ),
  };
  for (const [name, ours] of Object.entries(expected)) {
    const path = join(localBin(), name);
    if (isLink(path) && ours(readlinkSync(path))) {
      unlinkSync(path);
      console.log(`removed ~/.local/bin/${name}`);
    }
  }
};

const removeGitInclude = (): void => {
  if (!deltaIncluded()) {
    return;
  }
  git("--fixed-value", "--unset", "include.path", deltaInclude());
  const config = join(home(), ".gitconfig");
  if (existsSync(config) && read(config).trim() === "") {
    unlinkSync(config);
  }
  console.log("removed git include.path");
};

const removeUvTools = (): void => {
  const uv = find("uv");
  if (uv === undefined) {
    return;
  }
  for (const pkg of Object.keys(versions.cli.uvTools)) {
    if (uvListed(sh([uv, "tool", "list"]).stdout, pkg) !== undefined) {
      sh([uv, "tool", "uninstall", pkg], { UV_TOOL_BIN_DIR: uvBinDir() });
      console.log(`uv tool uninstall ${pkg}`);
    }
  }
};

/** Removes what the kit made; packages stay (never apt-remove), rc backups stay. */
export const uninstallCliTools = (): void => {
  removeRcBlocks();
  removeLinks();
  removeGitInclude();
  removeUvTools();
  for (const file of readManifest()) {
    rmSync(file, { force: true });
    console.log(`removed ${file}`);
  }
  for (const file of ["shell.sh", basename(deltaInclude()), "installed.json"]) {
    rmSync(join(hqkDir(), file), { force: true });
  }
  for (const dir of [uvBinDir(), hqkDir(), localBin()]) {
    try {
      rmdirSync(dir);
    } catch {
      // not empty or absent: keep it
    }
  }
};
