import { describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KIT_ROOT } from "../scripts/lib";
import type { InstalledPluginsRegistry } from "@oh-my-pi/pi-coding-agent/extensibility/plugins/marketplace/types";
import { commitsBehind, driftedFiles, pluginGaps } from "../extensions/kit-health";

const tree = (files: Record<string, string>): string => {
  const root = mkdtempSync(join(tmpdir(), "hqk-health-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
};

const gitTree = (files: Record<string, string>): string => {
  const root = tree(files);
  Bun.spawnSync(["git", "init", "-q"], { cwd: root });
  Bun.spawnSync(["git", "add", "-A"], { cwd: root });
  return root;
};

test("the extension loads from an installed copy that has no node_modules", () => {
  const copy = tree({});
  cpSync(join(KIT_ROOT, "extensions"), join(copy, "extensions"), { recursive: true });
  cpSync(join(KIT_ROOT, "versions.json"), join(copy, "versions.json"));
  cpSync(join(KIT_ROOT, ".omp-plugin"), join(copy, ".omp-plugin"), { recursive: true });
  const loaded = Bun.spawnSync(
    [
      "bun",
      "--no-install",
      "-e",
      `await import(${JSON.stringify(join(copy, "extensions", "kit-health.ts"))})`,
    ],
    { cwd: copy },
  );
  expect(loaded.stderr.toString()).toBe("");
  expect(loaded.exitCode).toBe(0);
});

describe("driftedFiles (installed kit copy against its source checkout)", () => {
  const files = { "AGENTS.md": "rules\n", "rules/a.md": "rule a\n" };

  test("an exact copy has no drift, and untracked source files are ignored", () => {
    const source = gitTree(files);
    writeFileSync(join(source, "scratch.log"), "local only\n");
    expect(driftedFiles(source, tree(files))).toEqual([]);
  });

  test("a changed or missing installed file is drift", () => {
    const installed = tree({ ...files, "rules/a.md": "old rule a\n" });
    rmSync(join(installed, "AGENTS.md"));
    expect(driftedFiles(gitTree(files), installed)).toEqual(["AGENTS.md", "rules/a.md"]);
  });

  test("a source that is not a git checkout is reported, not compared", () => {
    expect(driftedFiles(tree(files), tree(files))).toEqual(["(source is not a git checkout)"]);
  });
});

const registry = (installed: Record<string, string>): InstalledPluginsRegistry => ({
  version: 2,
  plugins: Object.fromEntries(
    Object.entries(installed).map(([id, version]) => [
      id,
      [{ scope: "user", installPath: "", version, installedAt: "", lastUpdated: "" }],
    ]),
  ),
});

describe("pluginGaps (pinned plugins against installed_plugins.json)", () => {
  const pins = { ponytail: { version: "5.3.3" }, emil: { version: "main.f2a50de" } };

  test("every pin installed at its version: no gaps", () => {
    const installed = registry({
      "ponytail@hi-quality-kit": "5.3.3",
      "emil@hi-quality-kit": "main.f2a50de",
    });
    expect(pluginGaps(pins, installed)).toEqual([]);
  });

  test("a missing plugin or another version is a gap", () => {
    expect(pluginGaps(pins, registry({ "ponytail@hi-quality-kit": "5.3.2" }))).toEqual([
      "ponytail: installed 5.3.2, pinned 5.3.3",
      "emil: missing, pinned main.f2a50de",
    ]);
  });
});

const git = async (cwd: string, ...args: string[]): Promise<void> => {
  const run = Bun.spawn(["git", "-c", "user.email=t@t", "-c", "user.name=t", ...args], {
    cwd,
    stdout: "ignore",
    stderr: "ignore",
  });
  expect(await run.exited).toBe(0);
};

const clones = async (): Promise<{ mine: string; theirs: string }> => {
  const root = tree({});
  await git(root, "init", "-q", "--bare", "-b", "main", "origin.git");
  await git(root, "clone", "-q", "origin.git", "mine");
  const mine = join(root, "mine");
  await git(mine, "commit", "-q", "--allow-empty", "-m", "one");
  await git(mine, "push", "-q", "-u", "origin", "HEAD:main");
  await git(root, "clone", "-q", "origin.git", "theirs");
  return { mine, theirs: join(root, "theirs") };
};

describe("commitsBehind (checkout against its upstream branch)", () => {
  test("a merge pushed elsewhere shows as behind after a fetch", async () => {
    const { mine, theirs } = await clones();
    await git(theirs, "commit", "-q", "--allow-empty", "-m", "two");
    await git(theirs, "push", "-q", "origin", "HEAD:main");
    expect(commitsBehind(mine)).toBe(0);
    await git(mine, "fetch", "-q");
    expect(commitsBehind(mine)).toBe(1);
  });
  test("an up-to-date checkout, or one with no upstream, is not behind", async () => {
    const { mine } = await clones();
    await git(mine, "fetch", "-q");
    expect(commitsBehind(mine)).toBe(0);
    await git(mine, "switch", "-q", "-c", "local-only");
    expect(commitsBehind(mine)).toBe(0);
  });
});
