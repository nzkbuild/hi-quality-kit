/**
 * Modern CLI tools for agents and humans: ripgrep fd bat eza fzf zoxide jq btop git-delta sd via the system
 * package manager (pinned release → cargo fallbacks), `ast-grep` and `yq` (the Python jq-syntax one, not
 * mikefarah's) via pinned `uv tool install`, a sourced shell module, and delta as git's pager.
 * Never writes /usr/bin, /bin or /usr/local/bin, never removes packages, never links `sg`
 * (ast-grep's `sg` would shadow /usr/bin/sg).
 *
 * bun scripts/cli-tools.ts [--check | --dry-run | --uninstall]
 */
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { KIT_ROOT, fetchVerified, run, versions } from "./lib";
import { cliChecks, uninstallCliTools } from "./cli-checks";
import { formatCheck } from "./doctor-lib";
import {
  BLOCK_RE,
  DEBIAN_LINKS,
  RC_BLOCK,
  UV_LINKS,
  deltaInclude,
  deltaIncluded,
  exists,
  find,
  git,
  home,
  hqkDir,
  isLink,
  localBin,
  manifestFile,
  read,
  readManifest,
  resolveTool,
  sh,
  uvBinDir,
  uvListed,
} from "./cli-env";
import { TOOLS } from "./cli-table";
import type { Tool } from "./cli-table";

type Binary = (typeof versions.cli)["uv"];
/** One change: printed, counted, and not run on --dry-run. */
type Action = { what: string; run: () => void | Promise<void> };

const perform = async (dryRun: boolean, actions: Action[]): Promise<number> => {
  const [action, ...rest] = actions;
  if (action === undefined) {
    return 0;
  }
  console.log(`${dryRun ? "would " : ""}${action.what}`);
  if (!dryRun) {
    await action.run();
  }
  return 1 + (await perform(dryRun, rest));
};

const installRelease = async (binary: Binary, names: string[]): Promise<string[]> => {
  const work = mkdtempSync(join(tmpdir(), "hqk-rel-"));
  try {
    const archive = join(work, "archive");
    await fetchVerified(binary, archive);
    const out = join(work, "x");
    mkdirSync(out);
    const tar = run(["tar", "-xf", archive, "-C", out]);
    if (tar.code !== 0) {
      throw new Error(`tar: ${tar.stderr.trim()}`);
    }
    mkdirSync(localBin(), { recursive: true });
    const wanted = new Set(names);
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.isDirectory()) {
          return walk(join(dir, entry.name));
        }
        return wanted.has(entry.name) ? [join(dir, entry.name)] : [];
      });
    return walk(out).map((file) => {
      const dest = join(localBin(), basename(file));
      copyFileSync(file, dest);
      chmodSync(dest, 0o755);
      return dest;
    });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
};

const recordInstalled = (files: string[], links: Record<string, string> = {}): void => {
  const manifest = readManifest();
  const known = [...new Set([...manifest.files, ...files])].toSorted();
  mkdirSync(hqkDir(), { recursive: true });
  writeFileSync(
    manifestFile(),
    `${JSON.stringify({ files: known, links: { ...manifest.links, ...links } }, null, 2)}\n`,
  );
};

/** Path of a usable `uv`: the one on PATH, else the pinned release copied into ~/.local/bin. */
export const ensureUv = async (): Promise<string> => {
  const existing = find("uv");
  if (existing !== undefined) {
    return existing;
  }
  const files = await installRelease(versions.cli.uv, ["uv", "uvx"]);
  recordInstalled(files);
  return join(localBin(), "uv");
};

// ---------------------------------------------------------------- packages

const platform = (): "apt" | "brew" | "none" => {
  if (process.platform === "darwin") {
    return find("brew") === undefined ? "none" : "brew";
  }
  const debian = /^ID(_LIKE)?=.*(debian|ubuntu)/mu.test(read("/etc/os-release"));
  return debian && find("apt-get") !== undefined ? "apt" : "none";
};

const aptAvailable = (pkg: string): boolean =>
  /Candidate: (?!\(none\))\S/u.test(sh(["apt-cache", "policy", pkg]).stdout);

const releaseFor = (name: string): Binary | undefined => {
  const pin = versions.cli.release[name];
  return pin?.assets[`${process.platform}-${process.arch}`] === undefined ? undefined : pin;
};

/**
 * Effective uid. HQK_UID overrides it: the tests run this script as a subprocess (stubbed PATH), so an
 * env var is the only way to reach the non-root path while running as root.
 */
const uid = (): number | undefined =>
  process.env["HQK_UID"] === undefined ? process.getuid?.() : Number(process.env["HQK_UID"]);

/** What a package manager can install: the action (none when nothing is usable or apt cannot run) and the tools it covers. */
type PackagePlan = { action: Action | undefined; covered: Tool[] };

const NO_PLAN: PackagePlan = { action: undefined, covered: [] };

/** Non-root apt: `sudo -n` when a sudo binary exists, else nothing can run (the fix is for root). */
const privilege = (how: "apt" | "brew"): { sudo: string[]; canRun: boolean } => {
  if (how === "brew" || uid() === 0) {
    return { sudo: [], canRun: true };
  }
  const hasSudo = find("sudo") !== undefined;
  return { sudo: hasSudo ? ["sudo", "-n"] : [], canRun: hasSudo };
};

/**
 * One `apt-get install` / `brew install` for what the manager has. For apt, `apt-get update` runs first
 * (once per call, skipped on --dry-run) so empty lists on a fresh machine do not hide every package.
 * Non-root runs `sudo -n`. Every failure prints the same single owner fix, built once, from the usable packages.
 */
const packagePlan = (how: "apt" | "brew", tools: Tool[], dryRun: boolean): PackagePlan => {
  const { sudo, canRun } = privilege(how);
  const updateFailed =
    how === "apt" && canRun && !dryRun && sh([...sudo, "apt-get", "update"]).code !== 0;
  const covered = how === "apt" ? tools.filter((tool) => aptAvailable(tool.apt)) : tools;
  if (covered.length === 0) {
    return NO_PLAN;
  }
  const names = covered.map((tool) => (how === "apt" ? tool.apt : tool.brew));
  const pkgs = names.join(" ");
  const prefix = sudo.length === 0 ? "" : "sudo ";
  const fix =
    how === "apt"
      ? `${prefix}apt-get update && ${prefix}apt-get install -y ${pkgs}`
      : `brew install ${pkgs}`;
  if (!canRun || updateFailed) {
    console.log(`warn: apt could not run; ${canRun ? "" : "as root "}run: ${fix}`);
    return NO_PLAN;
  }
  const install =
    how === "apt" ? [...sudo, "apt-get", "install", "-y", ...names] : ["brew", "install", ...names];
  return {
    covered,
    action: {
      what: `${how} install ${pkgs}`,
      run: () => {
        if (sh(install).code !== 0) {
          console.log(`warn: ${how} install failed; run: ${fix}`);
        }
      },
    },
  };
};

/** Fallbacks for what the package manager lacks: pinned release (sha256) → cargo → skip with a warning. */
const fallbackAction = (tool: Tool): Action | undefined => {
  const pin = releaseFor(tool.name);
  const cargoPin = find("cargo") === undefined ? undefined : versions.cli.release[tool.name];
  if (pin === undefined && cargoPin === undefined) {
    console.log(
      `warn: ${tool.name} not installed${tool.optional === true ? " (optional)" : ""}; skipped`,
    );
    return undefined;
  }
  return {
    what:
      pin === undefined
        ? `cargo install --locked ${tool.apt}@${cargoPin?.version}`
        : `release ${tool.name} ${pin.version} (sha256 checked)`,
    run: async () => {
      if (pin !== undefined) {
        try {
          recordInstalled(await installRelease(pin, [tool.name]));
          return;
        } catch (error) {
          const why = error instanceof Error ? error.message : String(error);
          console.log(`warn: release ${tool.name} failed: ${why}`);
        }
      }
      if (cargoPin === undefined) {
        console.log(`warn: ${tool.name} not installed; skipped`);
        return;
      }
      const spec = `${tool.apt}@${cargoPin.version}`;
      const install = ["cargo", "install", "--locked", spec, "--root", join(home(), ".local")];
      if (sh(install).code !== 0) {
        console.log(`warn: cargo install failed; run: ${install.join(" ")}`);
      }
    },
  };
};

const installPackages = async (dryRun: boolean): Promise<number> => {
  const missing = TOOLS.filter((tool) => resolveTool(tool) === undefined);
  if (missing.length === 0) {
    return 0;
  }
  const how = platform();
  if (how === "none") {
    console.log("skip: package install needs apt-get (Debian/Ubuntu) or brew (macOS)");
  }
  const plan = how === "none" ? NO_PLAN : packagePlan(how, missing, dryRun);
  let changed = await perform(dryRun, plan.action === undefined ? [] : [plan.action]);
  // A dry run installs nothing: what the package manager does not cover is what would need a fallback.
  const left = dryRun
    ? missing.filter((tool) => !plan.covered.includes(tool))
    : missing.filter((tool) => resolveTool(tool) === undefined);
  const fallbacks = left.flatMap((tool) => fallbackAction(tool) ?? []);
  changed += await perform(dryRun, fallbacks);
  return changed;
};

// ---------------------------------------------------------------- links, uv, shell, git

const linkAction = (name: string, target: string): Action[] => {
  const path = join(localBin(), name);
  if (isLink(path) && readlinkSync(path) === target) {
    // An install from before the manifest listed links made this one: own it, so uninstall removes it.
    return readManifest().links[name] === target
      ? []
      : [
          {
            what: `record ~/.local/bin/${name} -> ${target} in the manifest`,
            run: () => {
              recordInstalled([], { [name]: target });
            },
          },
        ];
  }
  if (exists(path)) {
    console.log(`warn: ~/.local/bin/${name} exists and is not the kit's link; left alone`);
    return [];
  }
  return [
    {
      what: `link ~/.local/bin/${name} -> ${target}`,
      run: () => {
        mkdirSync(localBin(), { recursive: true });
        symlinkSync(target, path);
        recordInstalled([], { [name]: target });
      },
    },
  ];
};

const debianLinks = (): Action[] =>
  Object.entries(DEBIAN_LINKS).flatMap(([name, debian]) => {
    const target = find(debian);
    return target !== undefined && find(name) === undefined ? linkAction(name, target) : [];
  });

const installUvTools = async (dryRun: boolean): Promise<number> => {
  let changed = 0;
  let uv = find("uv");
  if (uv === undefined) {
    changed += await perform(dryRun, [
      {
        what: `release uv ${versions.cli.uv.version} (sha256 checked)`,
        run: async () => {
          uv = await ensureUv();
        },
      },
    ]);
  }
  const listed = uv === undefined ? "" : sh([uv, "tool", "list"]).stdout;
  const actions = Object.entries(versions.cli.uvTools).flatMap(([pkg, pin]): Action[] => {
    const have = uvListed(listed, pkg);
    if (have === pin) {
      return [];
    }
    const force = have === undefined ? [] : ["--force"];
    return [
      {
        what: `uv tool install ${pkg}==${pin}`,
        run: () => {
          const result = sh([uv ?? "uv", "tool", "install", ...force, `${pkg}==${pin}`], {
            UV_TOOL_BIN_DIR: uvBinDir(),
          });
          if (result.code !== 0) {
            console.log(`warn: uv tool install ${pkg} failed: ${result.stderr.trim()}`);
          }
        },
      },
    ];
  });
  changed += await perform(dryRun, actions);
  const links = UV_LINKS.flatMap((name) =>
    exists(join(uvBinDir(), name)) || dryRun ? linkAction(name, join(uvBinDir(), name)) : [],
  );
  return changed + (await perform(dryRun, links));
};

const writeAction = (path: string, content: string, what: string): Action[] =>
  read(path) === content
    ? []
    : [
        {
          what,
          run: () => {
            mkdirSync(hqkDir(), { recursive: true });
            writeFileSync(path, content);
          },
        },
      ];

const rcAction = (rc: string): Action[] => {
  const path = join(home(), rc);
  const text = read(path);
  if (text.includes(RC_BLOCK)) {
    return [];
  }
  return [
    {
      what: `${rc}: source the hqk shell module`,
      run: () => {
        const backup = `${path}.hqk-backup`;
        if (existsSync(path) && !existsSync(backup)) {
          copyFileSync(path, backup);
        }
        const base = text.replace(BLOCK_RE, "");
        let sep = "";
        if (base !== "") {
          sep = base.endsWith("\n") ? "\n" : "\n\n";
        }
        writeFileSync(path, `${base}${sep}${RC_BLOCK}`);
      },
    },
  ];
};

const deltaConfig = (customPager: boolean): string => {
  const pager = customPager
    ? ""
    : "[core]\n\tpager = delta\n[interactive]\n\tdiffFilter = delta --color-only\n";
  return `# hi-quality-kit: written by scripts/cli-tools.ts\n${pager}[delta]\n\tnavigate = true\n`;
};

const gitActions = (dryRun: boolean): Action[] => {
  if (find("delta") === undefined && !dryRun) {
    return [];
  }
  const file = deltaInclude();
  const pager = git("--get", "core.pager").stdout.trim();
  const custom = pager !== "" && pager !== "delta";
  if (custom) {
    console.log(`note: core.pager is "${pager}"; delta left out of the pager`);
  }
  const include: Action[] = deltaIncluded()
    ? []
    : [
        {
          what: "git config --global --add include.path delta.gitconfig",
          run: () => {
            git("--add", "include.path", file);
          },
        },
      ];
  return [
    ...writeAction(file, deltaConfig(custom), "write ~/.local/share/hqk/delta.gitconfig"),
    ...include,
  ];
};

export const installCliTools = async (opts: { dryRun: boolean }): Promise<void> => {
  const { dryRun } = opts;
  let changed = await installPackages(dryRun);
  changed += await perform(dryRun, debianLinks());
  changed += await installUvTools(dryRun);
  const shell = writeAction(
    join(hqkDir(), "shell.sh"),
    readFileSync(join(KIT_ROOT, "scripts", "hqk-shell.sh"), "utf8"),
    "write ~/.local/share/hqk/shell.sh",
  );
  const zsh = existsSync(join(home(), ".zshrc")) || find("zsh") !== undefined;
  changed += await perform(dryRun, [
    ...shell,
    ...rcAction(".bashrc"),
    ...(zsh ? rcAction(".zshrc") : []),
  ]);
  changed += await perform(dryRun, gitActions(dryRun));
  console.log(changed === 0 ? "no changes" : `${changed} change(s)`);
};

if (import.meta.main) {
  const flag = process.argv[2];
  if (flag === "--check") {
    const checks = cliChecks();
    for (const check of checks) {
      console.log(formatCheck(check));
    }
    process.exit(checks.some((check) => !check.ok && check.warn !== true) ? 1 : 0);
  } else if (flag === "--uninstall") {
    uninstallCliTools();
  } else {
    await installCliTools({ dryRun: flag === "--dry-run" });
  }
}
