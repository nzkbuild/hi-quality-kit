import { describe, expect, test } from "bun:test";
import { cpSync, rmSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import type { InstalledPluginsRegistry } from "@oh-my-pi/pi-coding-agent/extensibility/plugins/marketplace/types";

import {
  commitsBehind,
  driftedFiles,
  corePins,
  pluginGaps,
  repoVersion,
  staleKit,
} from "../extensions/kit-health";
import { KIT_ROOT } from "../scripts/lib";
import { gitIn, gitRepo, tree } from "./helpers";

/** Copies the extension and what it imports into `copy`, as the installed kit has them (no node_modules). */
const installedCopy = (copy: string): void => {
  cpSync(
    nodePath.join(KIT_ROOT, "extensions"),
    nodePath.join(copy, "extensions"),
    {
      recursive: true,
    }
  );
  cpSync(
    nodePath.join(KIT_ROOT, "versions.json"),
    nodePath.join(copy, "versions.json")
  );
  cpSync(
    nodePath.join(KIT_ROOT, ".omp-plugin"),
    nodePath.join(copy, ".omp-plugin"),
    {
      recursive: true,
    }
  );
};

test("the extension loads from an installed copy that has no node_modules", () => {
  const copy = tree();
  installedCopy(copy);
  const loaded = Bun.spawnSync(
    [
      "bun",
      "--no-install",
      "-e",
      `await import(${JSON.stringify(nodePath.join(copy, "extensions", "kit-health.ts"))})`,
    ],
    { cwd: copy }
  );
  expect(loaded.stderr.toString()).toBe("");
  expect(loaded.exitCode).toBe(0);
});

test("on drift the owner gets a status and a notice; the agent is never messaged", () => {
  // No installed_plugins.json next to this copy: every pinned plugin is missing, so the kit counts as drifted.
  const copy = nodePath.join(
    tree(),
    "plugins",
    "cache",
    "hi-quality-kit",
    "kit"
  );
  installedCopy(copy);
  const script = `
    const calls = [];
    const record = (name) => () => { calls.push(name); };
    const handlers = {};
    const mod = await import(${JSON.stringify(nodePath.join(copy, "extensions", "kit-health.ts"))});
    mod.default({ on: (_e, h) => { handlers.start = h; }, sendMessage: record("sendMessage") });
    const theme = { fg: (_c, s) => s };
    handlers.start({}, { agent: { kind: "main" }, ui: { theme, setStatus: record("setStatus"), notify: record("notify") } });
    console.log(JSON.stringify(calls));
  `;
  const run = Bun.spawnSync(["bun", "--no-install", "-e", script], {
    cwd: copy,
  });
  expect(run.stderr.toString()).toBe("");
  expect(JSON.parse(run.stdout.toString())).toEqual(["setStatus", "notify"]);
});

test("corePins leaves stack plugins to the project that uses them", () => {
  const core = Object.keys(corePins());
  expect(core).toContain("ponytail");
  for (const stack of ["expo", "stripe", "docker", "hono"]) {
    expect(core).not.toContain(stack);
  }
});

describe("driftedFiles (installed kit copy against its source checkout)", () => {
  const files = { "AGENTS.md": "rules\n", "rules/a.md": "rule a\n" };

  test("an exact copy has no drift, and untracked source files are ignored", () => {
    const source = gitRepo(files);
    writeFileSync(nodePath.join(source, "scratch.log"), "local only\n");
    expect(driftedFiles(source, tree(files))).toEqual([]);
  });

  test("a changed or missing installed file is drift", () => {
    const installed = tree({ ...files, "rules/a.md": "old rule a\n" });
    rmSync(nodePath.join(installed, "AGENTS.md"));
    expect(driftedFiles(gitRepo(files), installed)).toEqual([
      "AGENTS.md",
      "rules/a.md",
    ]);
  });

  test("a source that is not a git checkout is reported, not compared", () => {
    expect(driftedFiles(tree(files), tree(files))).toEqual([
      "(source is not a git checkout)",
    ]);
  });
});

const registry = (
  installed: Record<string, string>
): InstalledPluginsRegistry => ({
  version: 2,
  plugins: Object.fromEntries(
    Object.entries(installed).map(([id, version]) => [
      id,
      [
        {
          scope: "user",
          installPath: "",
          version,
          installedAt: "",
          lastUpdated: "",
        },
      ],
    ])
  ),
});

describe("pluginGaps (pinned plugins against installed_plugins.json)", () => {
  const pins = {
    ponytail: { version: "5.3.3" },
    emil: { version: "main.f2a50de" },
  };

  test("every pin installed at its version: no gaps", () => {
    const installed = registry({
      "ponytail@hi-quality-kit": "5.3.3",
      "emil@hi-quality-kit": "main.f2a50de",
    });
    expect(pluginGaps(pins, installed)).toEqual([]);
  });

  test("a missing plugin or another version is a gap", () => {
    expect(
      pluginGaps(pins, registry({ "ponytail@hi-quality-kit": "5.3.2" }))
    ).toEqual([
      "ponytail: installed 5.3.2, pinned 5.3.3",
      "emil: missing, pinned main.f2a50de",
    ]);
  });
});

const clones = async (): Promise<{ mine: string; theirs: string }> => {
  const root = tree();
  await gitIn(root)("init", "-q", "--bare", "-b", "main", "origin.git");
  await gitIn(root)("clone", "-q", "origin.git", "mine");
  const mine = nodePath.join(root, "mine");
  await gitIn(mine)("commit", "-q", "--allow-empty", "-m", "one");
  await gitIn(mine)("push", "-q", "-u", "origin", "HEAD:main");
  await gitIn(root)("clone", "-q", "origin.git", "theirs");
  return { mine, theirs: nodePath.join(root, "theirs") };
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

describe("staleKit (installed kit version against the checkout)", () => {
  test("same version: no warning", () => {
    expect(staleKit("1.2.3", "1.2.3", "/kit")).toEqual([]);
  });

  test("an older or missing install names the one command to run", () => {
    expect(staleKit("1.2.2", "1.2.3", "/kit")[0]).toContain(
      "run: bun /kit/scripts/install.ts"
    );
    expect(staleKit(undefined, "1.2.3", "/kit")[0]).toContain("missing");
  });

  test("repoVersion reads the checkout's plugin.json", () => {
    const root = tree({
      ".omp-plugin/plugin.json": '{"version":"9.9.9"}',
    });
    expect(repoVersion(root)).toBe("9.9.9");
    expect(repoVersion(tree())).toBeUndefined();
  });
});
