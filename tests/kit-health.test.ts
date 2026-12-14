import { describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KIT_ROOT } from "../scripts/lib";
import type { InstalledPluginsRegistry } from "@oh-my-pi/pi-coding-agent/extensibility/plugins/marketplace/types";
import {
  commitsBehind,
  driftedFiles,
  graphGaps,
  missingCliTools,
  pluginGaps,
} from "../extensions/kit-health";
import { TOOLS } from "../scripts/cli-table";
import { gitIn, gitRepo, tree } from "./helpers";

test("the extension loads from an installed copy that has no node_modules", () => {
  const copy = tree();
  cpSync(join(KIT_ROOT, "extensions"), join(copy, "extensions"), { recursive: true });
  cpSync(join(KIT_ROOT, "versions.json"), join(copy, "versions.json"));
  mkdirSync(join(copy, "scripts"));
  for (const file of ["code-intel.ts", "cli-table.ts"]) {
    cpSync(join(KIT_ROOT, "scripts", file), join(copy, "scripts", file));
  }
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

test("on drift the owner gets a status and a notice; the agent is never messaged", () => {
  const root = tree();
  const copy = join(root, "plugins", "cache", "hi-quality-kit", "kit");
  mkdirSync(join(copy, "scripts"), { recursive: true });
  cpSync(join(KIT_ROOT, "extensions"), join(copy, "extensions"), { recursive: true });
  cpSync(join(KIT_ROOT, "versions.json"), join(copy, "versions.json"));
  for (const file of ["code-intel.ts", "cli-table.ts"]) {
    cpSync(join(KIT_ROOT, "scripts", file), join(copy, "scripts", file));
  }
  cpSync(join(KIT_ROOT, ".omp-plugin"), join(copy, ".omp-plugin"), { recursive: true });
  const script = `
    const calls = [];
    const record = (name) => () => { calls.push(name); };
    const handlers = {};
    const mod = await import(${JSON.stringify(join(copy, "extensions", "kit-health.ts"))});
    mod.default({ on: (_e, h) => { handlers.start = h; }, sendMessage: record("sendMessage") });
    const theme = { fg: (_c, s) => s };
    handlers.start({}, { agent: { kind: "main" }, ui: { theme, setStatus: record("setStatus"), notify: record("notify") } });
    console.log(JSON.stringify(calls));
  `;
  const run = Bun.spawnSync(["bun", "--no-install", "-e", script], { cwd: copy });
  expect(run.stderr.toString()).toBe("");
  expect(JSON.parse(run.stdout.toString())).toEqual(["setStatus", "notify"]);
});

test("missingCliTools counts tools absent from PATH; fdfind and batcat stand in for fd and bat", () => {
  const bin = tree();
  const stub = (name: string): void =>
    writeFileSync(join(bin, name), "#!/bin/sh\n", { mode: 0o755 });
  expect(missingCliTools(bin)).toHaveLength(9);
  for (const name of ["rg", "fdfind", "batcat", "jq"]) {
    stub(name);
  }
  const missing = missingCliTools(bin);
  expect(missing).toHaveLength(5);
  expect(missing).not.toContain("fd");
  expect(missing).not.toContain("bat");
  expect(missing).toContain("eza");
});

test("missingCliTools ignores optional tools: everything but sd on PATH means nothing missing", () => {
  const bin = tree();
  for (const tool of TOOLS.filter((t) => t.optional !== true)) {
    writeFileSync(join(bin, tool.bins[0] ?? tool.name), "#!/bin/sh\n", { mode: 0o755 });
  }
  expect(missingCliTools(bin)).toEqual([]);
});

test("graphGaps names a project's missing graph indexes without running any tool", () => {
  const root = gitRepo({ "a.ts": "export {};\n" });
  const gaps = graphGaps(root);
  expect(gaps).toContain("codegraph index missing");
  expect(gaps).toContain("graphify index missing");
});

test("graphGaps in a subdirectory of an indexed repo reports no missing index", () => {
  const root = gitRepo({ "sub/a.ts": "export {};\n" });
  for (const path of [".codegraph/codegraph.db", "graphify-out/graph.json"]) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), "x");
  }
  expect(graphGaps(join(root, "sub")).filter((gap) => gap.includes("index"))).toEqual([]);
});

describe("driftedFiles (installed kit copy against its source checkout)", () => {
  const files = { "AGENTS.md": "rules\n", "rules/a.md": "rule a\n" };

  test("an exact copy has no drift, and untracked source files are ignored", () => {
    const source = gitRepo(files);
    writeFileSync(join(source, "scratch.log"), "local only\n");
    expect(driftedFiles(source, tree(files))).toEqual([]);
  });

  test("a changed or missing installed file is drift", () => {
    const installed = tree({ ...files, "rules/a.md": "old rule a\n" });
    rmSync(join(installed, "AGENTS.md"));
    expect(driftedFiles(gitRepo(files), installed)).toEqual(["AGENTS.md", "rules/a.md"]);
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

const clones = async (): Promise<{ mine: string; theirs: string }> => {
  const root = tree();
  await gitIn(root)("init", "-q", "--bare", "-b", "main", "origin.git");
  await gitIn(root)("clone", "-q", "origin.git", "mine");
  const mine = join(root, "mine");
  await gitIn(mine)("commit", "-q", "--allow-empty", "-m", "one");
  await gitIn(mine)("push", "-q", "-u", "origin", "HEAD:main");
  await gitIn(root)("clone", "-q", "origin.git", "theirs");
  return { mine, theirs: join(root, "theirs") };
};

describe("commitsBehind (checkout against its upstream branch)", () => {
  test("a merge pushed elsewhere shows as behind after a fetch", async () => {
    const { mine, theirs } = await clones();
    await gitIn(theirs)("commit", "-q", "--allow-empty", "-m", "two");
    await gitIn(theirs)("push", "-q", "origin", "HEAD:main");
    expect(commitsBehind(mine)).toBe(0);
    await gitIn(mine)("fetch", "-q");
    expect(commitsBehind(mine)).toBe(1);
  });
  test("an up-to-date checkout, or one with no upstream, is not behind", async () => {
    const { mine } = await clones();
    await gitIn(mine)("fetch", "-q");
    expect(commitsBehind(mine)).toBe(0);
    await gitIn(mine)("switch", "-q", "-c", "local-only");
    expect(commitsBehind(mine)).toBe(0);
  });
});
