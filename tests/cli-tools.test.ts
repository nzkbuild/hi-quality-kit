import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  lstatSync,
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
import { dirname, join } from "node:path";
import { versions } from "../scripts/lib";

const script = join(import.meta.dir, "..", "scripts", "cli-tools.ts");
const root = mkdtempSync(join(tmpdir(), "hqk-cli-"));
const stubs = join(root, "stubs");

/** Tools exist as stubs, so no test touches apt, the network or the real machine. */
const stub = (name: string, body = "exit 0"): void => {
  const file = join(stubs, name);
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
};

// uv stub: `tool install pkg==ver` drops the pkg's bins into UV_TOOL_BIN_DIR and records it in `list`.
const uvStub = `
list="$STUB_STATE/uv-list"; touch "$list"
case "$1 $2" in
  "tool list") cat "$list" ;;
  "tool install")
    spec=$3; [ "$3" = --force ] && spec=$4
    name=\${spec%%==*}; ver=\${spec##*==}
    bins=$name; [ "$name" = ast-grep-cli ] && bins="ast-grep sg"
    mkdir -p "$UV_TOOL_BIN_DIR"
    for b in $bins; do : > "$UV_TOOL_BIN_DIR/$b"; chmod +x "$UV_TOOL_BIN_DIR/$b"; done
    grep -v "^$name " "$list" > "$list.n"; echo "$name v$ver" >> "$list.n"; mv "$list.n" "$list" ;;
  "tool uninstall")
    for b in ast-grep sg yq; do rm -f "$UV_TOOL_BIN_DIR/$b"; done
    grep -v "^$3 " "$list" > "$list.n"; mv "$list.n" "$list" ;;
esac`;

beforeAll(() => {
  mkdirSync(stubs, { recursive: true });
  for (const tool of "rg fdfind batcat eza fzf zoxide jq btop delta sd".split(" ")) {
    stub(tool);
  }
  stub("uv", uvStub);
  stub("apt-get", 'echo called >> "$STUB_STATE/apt"; exit 1');
  stub("apt-cache", 'echo called >> "$STUB_STATE/apt"; exit 1');
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const newHome = (): string => {
  const home = mkdtempSync(join(root, "home-"));
  writeFileSync(join(home, ".bashrc"), "# mine\nexport A=1\n");
  writeFileSync(join(home, ".gitconfig"), "[user]\n\tname = t\n");
  return home;
};

const stateDir = (home: string): string => {
  mkdirSync(`${home}-state`, { recursive: true });
  return `${home}-state`;
};

const envFor = (home: string, extra: Record<string, string> = {}): Record<string, string> => ({
  HOME: home,
  PATH: `${stubs}:${dirname(process.execPath)}:/usr/bin:/bin`,
  STUB_STATE: stateDir(home),
  BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0",
  GIT_CONFIG_NOSYSTEM: "1",
  ...extra,
});

const cli = (home: string, ...args: string[]): { code: number; out: string } => {
  const proc = Bun.spawnSync([process.execPath, script, ...args], { env: envFor(home) });
  return { code: proc.exitCode, out: proc.stdout.toString() + proc.stderr.toString() };
};

/** Every file and symlink under `dir` with its content or target; directories do not count. */
const snapshot = (dir: string, prefix = ""): Record<string, string> =>
  Object.fromEntries(
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      const rel = join(prefix, name);
      const info = lstatSync(path);
      if (info.isSymbolicLink()) {
        return [[rel, `-> ${readlinkSync(path)}`]];
      }
      return info.isDirectory()
        ? Object.entries(snapshot(path, rel))
        : [[rel, readFileSync(path, "utf8")]];
    }),
  );

const shell = (home: string, flags: string, env: Record<string, string> = {}): string => {
  const proc = Bun.spawnSync(["bash", "--noprofile", ...flags.split(" "), "-c", "alias"], {
    env: { ...envFor(home), TERM: "dumb", ...env },
  });
  return proc.stdout.toString();
};

describe("install", () => {
  test("second run changes nothing and says so", () => {
    const home = newHome();
    expect(cli(home).code).toBe(0);
    const first = snapshot(home);
    const second = cli(home);
    expect(second.out).toContain("no changes");
    expect(snapshot(home)).toEqual(first);
    expect(first[".bashrc"]?.match(/>>> hi-quality-kit >>>/gu)).toHaveLength(1);
    expect(first[".bashrc.hqk-backup"]).toBe("# mine\nexport A=1\n");
    expect(existsSync(join(stateDir(home), "apt"))).toBe(false);
  });

  test("dry run writes nothing", () => {
    const home = newHome();
    const before = snapshot(home);
    expect(cli(home, "--dry-run").code).toBe(0);
    expect(snapshot(home)).toEqual(before);
  });

  test("links ast-grep, yq, fd and bat; never sg", () => {
    const home = newHome();
    cli(home);
    const bin = join(home, ".local", "bin");
    expect(readdirSync(bin).toSorted()).toEqual(["ast-grep", "bat", "fd", "yq"]);
    expect(readlinkSync(join(bin, "fd"))).toBe(join(stubs, "fdfind"));
    const sg = Bun.spawnSync(["bash", "-c", "command -v sg"], {
      env: { ...envFor(home), PATH: `${bin}:/usr/bin:/bin` },
    }).stdout.toString();
    expect(sg === "" || sg.trim() === "/usr/bin/sg").toBe(true);
  });

  test("keeps a name another tool already owns", () => {
    const home = newHome();
    mkdirSync(join(home, ".local", "bin"), { recursive: true });
    writeFileSync(join(home, ".local", "bin", "yq"), "mine");
    cli(home);
    expect(readFileSync(join(home, ".local", "bin", "yq"), "utf8")).toBe("mine");
  });

  test("a custom core.pager stays", () => {
    const home = newHome();
    writeFileSync(join(home, ".gitconfig"), "[core]\n\tpager = less -R\n");
    cli(home);
    const get = Bun.spawnSync(["git", "config", "--global", "--includes", "core.pager"], {
      env: envFor(home),
    });
    expect(get.stdout.toString().trim()).toBe("less -R");
  });

  test("delta becomes the git pager", () => {
    const home = newHome();
    cli(home);
    const get = Bun.spawnSync(["git", "config", "--global", "--includes", "core.pager"], {
      env: envFor(home),
    });
    expect(get.stdout.toString().trim()).toBe("delta");
  });
});

describe("shell", () => {
  test("non-interactive shells get no aliases", () => {
    const home = newHome();
    cli(home);
    const out = Bun.spawnSync(["bash", "--noprofile", "--norc", "-c", `. ${home}/.bashrc; alias`], {
      env: envFor(home),
    }).stdout.toString();
    expect(out).toBe("");
  });

  test("interactive shells get aliases; HQK_NO_ALIASES and agent shells do not", () => {
    const home = newHome();
    cli(home);
    const aliases = shell(home, "-i");
    expect(aliases).toContain("alias ls='eza'");
    expect(aliases).toContain("alias cat='bat --paging=never'");
    expect(shell(home, "-i", { HQK_NO_ALIASES: "1" })).toBe("");
    expect(shell(home, "-i", { CLAUDECODE: "1" })).toBe("");
  });
});

/** A PATH of the shared stubs minus eza and delta, with apt reporting no candidate. */
const missingEzaDelta = (cargo?: string): { home: string; env: Record<string, string> } => {
  const home = newHome();
  const bin = join(`${home}-state`, "path");
  mkdirSync(bin, { recursive: true });
  for (const name of readdirSync(stubs).filter((n) => n !== "eza" && n !== "delta")) {
    symlinkSync(join(stubs, name), join(bin, name));
  }
  // Only the system tools the script and the stubs need: a real eza or delta must stay invisible.
  for (const name of "sh bash env git cat grep touch mv rm mkdir chmod tar uname dirname".split(
    " ",
  )) {
    const real = Bun.which(name, { PATH: "/usr/bin:/bin" });
    if (real !== null) {
      symlinkSync(real, join(bin, name));
    }
  }
  const write = (name: string, body: string): void => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  rmSync(join(bin, "apt-cache"), { force: true });
  write("apt-cache", 'echo "$2:"; echo "  Candidate: (none)"');
  if (cargo !== undefined) {
    write("cargo", cargo);
  }
  // The pinned release download must fail: an unreachable proxy, never the network.
  const proxy = "http://127.0.0.1:1";
  const env = {
    PATH: `${bin}:${dirname(process.execPath)}`,
    HTTPS_PROXY: proxy,
    https_proxy: proxy,
  };
  return { home, env };
};
const install = (home: string, env: Record<string, string>): { code: number; out: string } => {
  const proc = Bun.spawnSync([process.execPath, script], { env: envFor(home, env) });
  return { code: proc.exitCode, out: proc.stdout.toString() + proc.stderr.toString() };
};

describe("fallbacks when apt has no candidate", () => {
  test("cargo installs each missing crate at its pinned version", () => {
    const { home, env } = missingEzaDelta('echo "$@" >> "$STUB_STATE/cargo"');
    const done = install(home, env);
    expect(done.code).toBe(0);
    const calls = readFileSync(join(`${home}-state`, "cargo"), "utf8");
    expect(calls).toContain(`install --locked eza@${versions.cli.release["eza"]?.version}`);
    expect(calls).toContain(`install --locked git-delta@${versions.cli.release["delta"]?.version}`);
  });

  test("a failed cargo install warns and the run finishes", () => {
    const { home, env } = missingEzaDelta("exit 1");
    const done = install(home, env);
    expect(done.code).toBe(0);
    expect(done.out).toContain("warn: cargo install failed; run: cargo install --locked eza@");
  });

  test("without cargo each missing tool is a warning, not a crash", () => {
    const { home, env } = missingEzaDelta();
    const done = install(home, env);
    expect(done.code).toBe(0);
    expect(done.out).toContain("warn: eza not installed; skipped");
    expect(done.out).toContain("warn: delta not installed; skipped");
  });
});

/** missingEzaDelta's PATH with `name` replaced by a stub (the shared stub is a symlink: never write through it). */
const replace = (env: Record<string, string>, name: string, body: string): void => {
  const file = join(env["PATH"]?.split(":")[0] ?? "", name);
  rmSync(file, { force: true });
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
};

/** Fix lines the run printed: each carries the whole `apt-get update && … install -y …` command. */
const fixLines = (out: string): string[] =>
  out.split("\n").filter((line) => line.includes("apt-get update &&"));

describe("apt", () => {
  const candidate = 'echo "$2:"; echo "  Candidate: 1.0"';

  test("a failed install prints the one fix with sudo but without -n", () => {
    const { home, env } = missingEzaDelta();
    replace(env, "apt-cache", candidate);
    replace(
      env,
      "sudo",
      'printf "%s " "$@" >> "$STUB_STATE/sudo"; [ "$3" = update ] && exit 0; exit 1',
    );
    const done = install(home, { ...env, HQK_UID: "1000" });
    expect(done.code).toBe(0);
    expect(readFileSync(join(`${home}-state`, "sudo"), "utf8")).toContain("-n apt-get install -y");
    expect(fixLines(done.out)).toHaveLength(1);
    expect(done.out).toContain("run: sudo apt-get update && sudo apt-get install -y ");
    expect(done.out).not.toContain("sudo -n");
  });

  test("root with a failing apt-get update prints one fix without sudo", () => {
    const { home, env } = missingEzaDelta();
    replace(env, "apt-cache", candidate);
    const done = install(home, { ...env, HQK_UID: "0" });
    expect(done.code).toBe(0);
    const lines = fixLines(done.out);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("run: apt-get update && apt-get install -y ");
    expect(lines[0]).not.toContain("sudo");
  });

  test("non-root with a failing sudo prints one fix with sudo on both commands", () => {
    const { home, env } = missingEzaDelta();
    replace(env, "apt-cache", candidate);
    replace(env, "sudo", "exit 1");
    const done = install(home, { ...env, HQK_UID: "1000" });
    expect(done.code).toBe(0);
    const lines = fixLines(done.out);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("run: sudo apt-get update && sudo apt-get install -y ");
  });

  test("the fix never lists a package apt has no candidate for", () => {
    const { home, env } = missingEzaDelta();
    replace(
      env,
      "apt-cache",
      'echo "$2:"; if [ "$2" = eza ]; then echo "  Candidate: (none)"; else echo "  Candidate: 1.0"; fi',
    );
    const done = install(home, { ...env, HQK_UID: "0" });
    const lines = fixLines(done.out);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("git-delta");
    expect(lines[0]).not.toContain("eza");
    expect(done.out).toContain("warn: eza not installed; skipped");
  });

  test("dry run shows a fallback for what apt has no candidate for", () => {
    const { home, env } = missingEzaDelta('echo "$@" >> "$STUB_STATE/cargo"');
    replace(
      env,
      "apt-cache",
      'echo "$2:"; if [ "$2" = eza ]; then echo "  Candidate: (none)"; else echo "  Candidate: 1.0"; fi',
    );
    const proc = Bun.spawnSync([process.execPath, script, "--dry-run"], {
      env: envFor(home, { ...env, HQK_UID: "0" }),
    });
    const out = proc.stdout.toString();
    expect(out).toContain("apt install git-delta");
    expect(out).toMatch(/release eza |cargo install --locked eza@/u);
    expect(out).not.toMatch(/release delta |cargo install --locked git-delta@/u);
  });

  test("non-root without sudo prints the same one fix and carries on", () => {
    const { home, env } = missingEzaDelta();
    replace(env, "apt-cache", candidate);
    const done = install(home, { ...env, HQK_UID: "1000" });
    expect(done.code).toBe(0);
    expect(fixLines(done.out)).toHaveLength(1);
    expect(done.out).toContain("as root run: apt-get update && apt-get install -y ");
    expect(done.out).not.toContain("sudo");
    expect(done.out).toContain("uv tool install");
    expect(readFileSync(join(home, ".bashrc"), "utf8")).toContain(">>> hi-quality-kit >>>");
  });

  test("apt-get update runs before the availability check", () => {
    const { home, env } = missingEzaDelta();
    replace(env, "apt-get", 'case "$1" in update) touch "$STUB_STATE/updated";; esac');
    replace(
      env,
      "apt-cache",
      'echo "$2:"; if [ -e "$STUB_STATE/updated" ]; then echo "  Candidate: 1.0"; else echo "  Candidate: (none)"; fi',
    );
    const done = install(home, { ...env, HQK_UID: "0" });
    expect(done.out).toContain("apt install eza");
  });
});

describe(".zshrc", () => {
  test("gets the block when it exists, once, and uninstall removes it", () => {
    const home = newHome();
    writeFileSync(join(home, ".zshrc"), "# zsh mine\n");
    cli(home);
    const first = snapshot(home);
    expect(first[".zshrc"]).toContain(">>> hi-quality-kit >>>");
    expect(first[".zshrc.hqk-backup"]).toBe("# zsh mine\n");
    expect(cli(home).out).toContain("no changes");
    expect(snapshot(home)).toEqual(first);
    cli(home, "--uninstall");
    expect(snapshot(home)[".zshrc"]).toBe("# zsh mine\n");
  });
});

describe("uninstall", () => {
  test("restores the home except the rc backup", () => {
    const home = newHome();
    const before = snapshot(home);
    cli(home);
    expect(cli(home, "--uninstall").code).toBe(0);
    const after = snapshot(home);
    expect(after[".bashrc.hqk-backup"]).toBe(before[".bashrc"]);
    delete after[".bashrc.hqk-backup"];
    expect(after).toEqual(before);
  });
});

const bin = (home: string, name: string): string => join(home, ".local", "bin", name);
const manifestOf = (home: string): string => join(home, ".local", "share", "hqk", "installed.json");
const isLinkAt = (path: string): boolean => {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
};

describe("uninstall links", () => {
  test("a link the user made survives; the kit's own is removed", () => {
    const home = newHome();
    mkdirSync(join(home, ".local", "bin"), { recursive: true });
    symlinkSync(join(stubs, "fdfind"), bin(home, "fd"));
    cli(home);
    expect(readlinkSync(bin(home, "fd"))).toBe(join(stubs, "fdfind"));
    expect(readFileSync(manifestOf(home), "utf8")).not.toContain(`"fd"`);
    expect(cli(home, "--uninstall").code).toBe(0);
    expect(readlinkSync(bin(home, "fd"))).toBe(join(stubs, "fdfind"));
    expect(existsSync(bin(home, "bat"))).toBe(false);
    expect(existsSync(bin(home, "yq"))).toBe(false);
  });

  test("a 2.7.0-style install (links, bare-list manifest) leaves no dangling link; fd stays", () => {
    const home = newHome();
    cli(home);
    const manifest = join(home, ".local", "share", "hqk", "installed.json");
    writeFileSync(manifest, "[]\n");
    expect(cli(home, "--uninstall").code).toBe(0);
    expect(readlinkSync(bin(home, "fd"))).toBe(join(stubs, "fdfind"));
    for (const name of ["ast-grep", "yq"]) {
      expect(existsSync(bin(home, name)) || isLinkAt(bin(home, name))).toBe(false);
    }
  });

  test("a uv link made before the manifest listed links is recorded by the next install; fd and bat are not", () => {
    const home = newHome();
    cli(home);
    const manifest = manifestOf(home);
    writeFileSync(manifest, "[]\n");
    cli(home);
    const text = readFileSync(manifest, "utf8");
    expect(text).toContain(`"yq"`);
    expect(text).not.toMatch(/"(fd|bat)"/u);
  });
});

describe("check", () => {
  test("passes after install, fails before", () => {
    const home = newHome();
    expect(cli(home, "--check").code).toBe(1);
    cli(home);
    const checked = cli(home, "--check");
    expect(checked.out).not.toContain("FAIL");
    expect(checked.code).toBe(0);
  });
});
