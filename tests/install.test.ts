import { expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { REVIEW_AGENT } from "../templates/.omp/scripts/gates";
import {
  KIT_ROOT,
  MANUAL_SKILLS,
  differsFromDefault,
  modelRoles,
  duplicateMoves,
  roleModel,
  loadedSkillDirs,
  run,
  skillDirs,
} from "../scripts/lib";
import {
  cloneFiles,
  freshCloneBuilds,
  missingRouteTrees,
  removeRetired,
  showStackSkills,
  unignoreAndBuildRouteTrees,
  unignoreRouteTrees,
} from "../scripts/project-setup";

test("every kit agent picks its model by role, never by provider", () => {
  const agents = join(KIT_ROOT, "agents");
  for (const file of readdirSync(agents)) {
    expect(readFileSync(join(agents, file), "utf8")).toMatch(
      /^model: "(?:@[a-z]+|\*)(?::[a-z]+)?"$/mu,
    );
  }
});

test("every review agent is read-only: a tools list without edit, write or ast_edit", () => {
  for (const agent of Object.values(REVIEW_AGENT)) {
    const head = readFileSync(join(KIT_ROOT, "agents", `${agent}.md`), "utf8").split("\n---\n")[0];
    const tools = /^tools:(.*(?:\n {2}- .*)*)/mu.exec(head ?? "")?.[1];
    expect(tools).toBeDefined();
    expect(tools).not.toMatch(/\b(?:edit|write|ast_edit)\b/u);
  }
});

test("without --yes, install stops at its question instead of waiting for an answer", () => {
  const bin = mkdtempSync(join(tmpdir(), "hqk-fake-omp-"));
  const listed = JSON.stringify({ marketplace: [{ id: "ponytail@ponytail", entries: [] }] });
  writeFileSync(
    join(bin, "omp"),
    `#!/bin/sh\ncase "$*" in\n  --version) echo omp/19.4.3 ;;\n  "plugin list --json") echo '${listed}' ;;\nesac\n`,
    { mode: 0o755 },
  );
  const proc = Bun.spawnSync([process.execPath, join(KIT_ROOT, "scripts", "install.ts")], {
    env: { ...Bun.env, PATH: `${bin}:${Bun.env["PATH"] ?? ""}`, HOME: bin },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    timeout: 20_000,
  });
  expect(proc.exitCode).not.toBe(0);
  expect(proc.stderr.toString()).toContain("stopped: nothing changed. Ask the owner");
});

test("a role differs from the default only when set to another model", () => {
  expect(differsFromDefault({ task: "a/x" }, "task")).toBe(false);
  expect(differsFromDefault({ default: "a/x:high" }, "task")).toBe(false);
  expect(differsFromDefault({ default: "a/x:high", task: "a/x:low" }, "task")).toBe(false);
  expect(differsFromDefault({ default: "a/x:high", task: "b/y" }, "task")).toBe(true);
  expect(differsFromDefault({ default: "or/m:exacto", task: "or/m:free" }, "task")).toBe(true);
  expect(differsFromDefault({ default: "or/m:exacto:high", task: "or/m:exacto" }, "task")).toBe(
    false,
  );
  expect(differsFromDefault({ default: "a/x", task: "a/x:auto" }, "task")).toBe(false);
});

test("init lists the skills of the stacks a project uses and keeps its other settings", () => {
  const root = mkdtempSync(join(tmpdir(), "hqk-stacks-"));
  mkdirSync(join(root, ".omp"));
  mkdirSync(join(root, "apps", "mobile"), { recursive: true });
  const config = join(root, ".omp", "config.yml");
  writeFileSync(config, "lsp:\n  diagnosticsOnEdit: true\n");
  writeFileSync(join(root, "package.json"), '{"dependencies":{"@stripe/stripe-js":"1"}}');
  writeFileSync(join(root, "apps", "mobile", "package.json"), '{"dependencies":{"expo":"1"}}');
  writeFileSync(join(root, "Dockerfile"), "FROM scratch\n");
  expect(showStackSkills(root)).toEqual(["mobile", "stripe", "docker"]);
  const written = z
    .object({
      lsp: z.object({ diagnosticsOnEdit: z.boolean() }),
      skills: z.object({ manualSkills: z.array(z.string()) }),
    })
    .parse(Bun.YAML.parse(readFileSync(config, "utf8")));
  expect(written.lsp.diagnosticsOnEdit).toBe(true);
  expect(written.skills.manualSkills).toContain("modern-python");
  expect(written.skills.manualSkills).toContain("handoff");
  for (const shown of ["expo-*", "stripe-*", "docker-docs"]) {
    expect(MANUAL_SKILLS).toContain(shown);
    expect(written.skills.manualSkills).not.toContain(shown);
  }
  writeFileSync(join(root, "package.json"), "{}");
  rmSync(join(root, "apps"), { recursive: true });
  rmSync(join(root, "Dockerfile"));
  expect(showStackSkills(root)).toEqual([]);
  expect(readFileSync(config, "utf8")).not.toContain("skills");
});

test("a role saved as an empty string reads as unset", () => {
  expect(modelRoles('{"default":"a/x","task":"","slow":""}')).toEqual({ default: "a/x" });
});

test("an unset role names the model OMP falls back to", () => {
  const roles = { default: "a/x", slow: "b/y" };
  expect(roleModel(roles, "task")).toBe("unset, uses default a/x");
  expect(roleModel(roles, "advisor")).toBe("unset, uses slow b/y");
  expect(roleModel({ default: "a/x" }, "advisor")).toBe(
    "unset, uses OMP's built-in strong-model list",
  );
  expect(roleModel({ ...roles, task: "c/z" }, "task")).toBe("c/z");
});

test("only loose copies of pinned skills move, each under its path from home", () => {
  const home = mkdtempSync(join(tmpdir(), "hqk-mv-"));
  const dir = (rel: string): string => {
    const full = join(home, rel);
    mkdirSync(full, { recursive: true });
    return full;
  };
  const dest = join(home, ".omp", "agent", "skills-moved-by-hqk", "t");
  expect(
    duplicateMoves(
      [
        [dir(".claude/skills/tdd"), "tdd"],
        [dir(".agents/skills/tdd"), "tdd"],
        [dir(".agents/skills/mine"), "mine"],
        [dir(".omp/agent/skills/vendor/taste"), "design-taste-frontend"],
      ],
      new Set(["tdd", "design-taste-frontend"]),
      home,
      dest,
    ),
  ).toEqual([
    [join(home, ".claude/skills/tdd"), join(dest, ".claude/skills/tdd")],
    [join(home, ".agents/skills/tdd"), join(dest, ".agents/skills/tdd")],
    [join(home, ".omp/agent/skills/vendor/taste"), join(dest, ".omp/agent/skills/vendor/taste")],
  ]);
});

test("a symlinked loose root lists the same folder twice but moves it once", () => {
  const home = mkdtempSync(join(tmpdir(), "hqk-mvlink-"));
  mkdirSync(join(home, "a", "tdd"), { recursive: true });
  writeFileSync(join(home, "a", "tdd", "SKILL.md"), "---\nname: tdd\n---\n");
  symlinkSync(join(home, "a"), join(home, "b"));
  const dest = join(home, "dest");
  expect(
    duplicateMoves(
      [...skillDirs(join(home, "a")), ...skillDirs(join(home, "b"))],
      new Set(["tdd"]),
      home,
      dest,
    ),
  ).toEqual([[join(home, "a", "tdd"), join(dest, "a", "tdd")]]);
});

test("loadedSkillDirs follows the manifest list, else skills/, else a root SKILL.md", () => {
  const home = mkdtempSync(join(tmpdir(), "hqk-loaded-"));
  const file = (rel: string, text: string): void => {
    const full = join(home, rel);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, text);
  };
  const root = join(home, "plugin");
  mkdirSync(join(root, ".claude-plugin"), { recursive: true });
  writeFileSync(
    join(root, ".claude-plugin", "plugin.json"),
    JSON.stringify({ skills: ["./skills/kept", "./single"] }),
  );
  file("plugin/skills/kept/SKILL.md", "---\nname: kept\n---\n");
  file("plugin/single/SKILL.md", "---\nname: single\n---\n");
  file("plugin/skills/in-progress/draft/SKILL.md", "---\nname: draft\n---\n");
  expect(
    loadedSkillDirs(root)
      .map(([, name]) => name)
      .toSorted(),
  ).toEqual(["kept", "single"]);
  file("plain/skills/a/SKILL.md", "---\nname: a\n---\n");
  file("plain/tools/b/SKILL.md", "---\nname: b\n---\n");

  expect(loadedSkillDirs(join(home, "plain")).map(([, name]) => name)).toEqual(["a"]);
  file("bare/caveman-compress/SKILL.md", "---\nname: caveman-compress\n---\n");
  expect(loadedSkillDirs(join(home, "bare")).map(([, name]) => name)).toEqual(["caveman-compress"]);
  file("one/SKILL.md", "---\nname: lone\n---\n");
  expect(loadedSkillDirs(join(home, "one")).map(([, name]) => name)).toEqual(["lone"]);
});

test("install.ts hands off to the README step after Kit install", () => {
  const next = /README\.md "Install" step (\d+)/u.exec(
    readFileSync(join(KIT_ROOT, "scripts", "install.ts"), "utf8"),
  )?.[1];
  const kitInstall = /^(\d+)\. \*\*Kit install\.\*\*/mu.exec(
    readFileSync(join(KIT_ROOT, "README.md"), "utf8"),
  )?.[1];
  expect(Number(next)).toBe(Number(kitInstall) + 1);
});

test("a scaffold's routeTree.gen.ts ignore lines are removed, its other ignores kept", () => {
  expect(
    unignoreRouteTrees(
      "# Generated files\napps/web/src/routeTree.gen.ts\n**/routeTree.gen.ts\n!apps/web/src/routeTree.gen.ts\n.env\n",
    ),
  ).toBe("# Generated files\n.env\n");
});

test("a workspace with routes but no generated tree needs one; a present tree does not", () => {
  const root = mkdtempSync(join(tmpdir(), "hqk-routes-"));
  const file = (rel: string): void => {
    mkdirSync(join(root, rel, ".."), { recursive: true });
    writeFileSync(join(root, rel), "x\n");
  };
  file("apps/web/package.json");
  file("apps/web/src/routes/__root.tsx");
  file("apps/admin/package.json");
  file("apps/admin/src/routes/__root.tsx");
  file("apps/admin/src/routeTree.gen.ts");
  file("packages/ui/package.json");
  expect(missingRouteTrees(root)).toEqual(["apps/web"]);
});

test("a fresh clone gets every tracked and new file, never an ignored env or generated file", () => {
  const root = mkdtempSync(join(tmpdir(), "hqk-clone-files-"));
  const git = (...args: string[]): void => {
    const result = run(["git", "-C", root, ...args]);
    expect(result.code).toBe(0);
  };
  git("init", "-q", "-b", "main");
  writeFileSync(join(root, ".gitignore"), "node_modules/\n.env\napps/web/src/routeTree.gen.ts\n");
  writeFileSync(join(root, "tracked.ts"), "x\n");
  git("-c", "user.name=t", "-c", "user.email=t@t", "add", ".");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base");
  writeFileSync(join(root, "added.ts"), "x\n");
  mkdirSync(join(root, "apps/web/src"), { recursive: true });
  writeFileSync(join(root, "apps/web/src/routeTree.gen.ts"), "x\n");
  writeFileSync(join(root, ".env"), "SECRET=1\n");
  mkdirSync(join(root, "node_modules"), { recursive: true });
  writeFileSync(join(root, "node_modules/pkg.ts"), "x\n");
  expect(cloneFiles(root).toSorted()).toEqual([".gitignore", "added.ts", "tracked.ts"]);
});

const envRepo = (scripts: Record<string, string>): string => {
  const root = mkdtempSync(join(tmpdir(), "hqk-fresh-"));
  writeFileSync(join(root, "package.json"), `${JSON.stringify({ name: "p", scripts })}\n`);
  writeFileSync(join(root, ".gitignore"), "node_modules\n.env\n");
  writeFileSync(join(root, ".env"), "SECRET=1\n");
  expect(run(["git", "-C", root, "init", "-q"]).code).toBe(0);
  expect(run(["bun", "install"], root).code).toBe(0);
  return root;
};

test("a fresh clone that needs the ignored local .env fails setup with the build output", () => {
  expect(() => freshCloneBuilds(envRepo({ build: "test -f .env" }))).toThrow(/does not build/u);
});

test("a fresh clone that builds without local-only files passes setup, run inside a git repo", () => {
  expect(freshCloneBuilds(envRepo({ prepare: "git rev-parse --git-dir", build: "true" }))).toBe(
    "a fresh clone installs and builds",
  );
});

test("a project with no build script is reported as install-only, never as built", () => {
  expect(freshCloneBuilds(envRepo({}))).toBe("a fresh clone installs; no build script to run");
});

const routeTreeRepo = (build: string): string => {
  const root = mkdtempSync(join(tmpdir(), "hqk-route-tree-"));
  mkdirSync(join(root, "apps", "web", "src", "routes"), { recursive: true });
  writeFileSync(
    join(root, "apps", "web", "package.json"),
    `${JSON.stringify({ name: "web", scripts: { build } })}\n`,
  );
  return root;
};

test("init un-ignores the route tree and builds it in each workspace that has routes but no tree", () => {
  const root = routeTreeRepo("echo tree > src/routeTree.gen.ts");
  writeFileSync(join(root, ".gitignore"), "node_modules\n**/routeTree.gen.ts\n");
  unignoreAndBuildRouteTrees(root);
  expect(readFileSync(join(root, ".gitignore"), "utf8")).toBe("node_modules\n");
  expect(readFileSync(join(root, "apps", "web", "src", "routeTree.gen.ts"), "utf8")).toBe("tree\n");
});

test("a route-tree ignore line in apps/.gitignore is removed too", () => {
  const root = routeTreeRepo("echo tree > src/routeTree.gen.ts");
  writeFileSync(join(root, "apps", ".gitignore"), "*/src/routeTree.gen.ts\n");
  unignoreAndBuildRouteTrees(root);
  expect(readFileSync(join(root, "apps", ".gitignore"), "utf8")).toBe("");
});

test("a workspace whose build leaves no route tree fails init with the build output", () => {
  expect(() => unignoreAndBuildRouteTrees(routeTreeRepo("echo no tree here"))).toThrow(
    /still missing[\s\S]*no tree here/u,
  );
});

test("a single app with routes at the repo root gets its route tree built too", () => {
  const root = mkdtempSync(join(tmpdir(), "hqk-route-tree-root-"));
  mkdirSync(join(root, "src", "routes"), { recursive: true });
  writeFileSync(
    join(root, "package.json"),
    `${JSON.stringify({ name: "app", scripts: { build: "echo tree > src/routeTree.gen.ts" } })}\n`,
  );
  unignoreAndBuildRouteTrees(root);
  expect(readFileSync(join(root, "src", "routeTree.gen.ts"), "utf8")).toBe("tree\n");
});

const upgradeProject = (): string => {
  const root = mkdtempSync(join(tmpdir(), "hqk-upgrade-"));
  mkdirSync(join(root, ".omp", "scripts"), { recursive: true });
  mkdirSync(join(root, ".omp", "hooks", "pre"), { recursive: true });
  mkdirSync(join(root, "docs"), { recursive: true });
  writeFileSync(join(root, ".omp", "scripts", "baseline.ts"), "x\n");
  writeFileSync(join(root, ".omp", "scripts", "pre-push.ts"), "x\n");
  writeFileSync(join(root, ".omp", "hooks", "pre", "foo.ts"), "x\n");
  writeFileSync(join(root, "docs", "RISKS.md"), "# Risks\n");
  writeFileSync(join(root, "docs", "MIGRATION.md"), "# Our real cut-over\n");
  return root;
};

test("an upgrade removes retired kit scripts and unedited retired docs; edited docs stay", () => {
  const kit = mkdtempSync(join(tmpdir(), "hqk-kit-"));
  const git = (...args: string[]): void => {
    expect(run(["git", "-C", kit, "-c", "user.name=t", "-c", "user.email=t@t", ...args]).code).toBe(
      0,
    );
  };
  mkdirSync(join(kit, "templates", "docs"), { recursive: true });
  mkdirSync(join(kit, "templates", ".omp", "scripts"), { recursive: true });
  writeFileSync(join(kit, "templates", ".omp", "scripts", "baseline.ts"), "x\n");
  writeFileSync(join(kit, "templates", "docs", "RISKS.md"), "# Risks\n");
  git("init", "-q");
  git("add", ".");
  git("commit", "-qm", "old");
  git("rm", "-q", "templates/docs/RISKS.md");
  git("commit", "-qm", "retire");

  const docs = [
    "KEEP docs/MIGRATION.md (edited): delete it by hand unless it holds a real migration",
    "gone docs/RISKS.md (unchanged kit template)",
  ];

  const locked = upgradeProject();
  const files = { ".omp/scripts/baseline.ts": "a", ".omp/scripts/pre-push.ts": "b", "../x": "c" };
  writeFileSync(join(locked, ".omp", "kit-lock.json"), JSON.stringify({ kit: "k", files }));
  expect(removeRetired(locked, kit)).toEqual([
    "gone .omp/scripts/pre-push.ts (no longer in the kit)",
    ...docs,
  ]);
  expect(readdirSync(join(locked, ".omp", "scripts"))).toEqual(["baseline.ts"]);
  expect(readdirSync(join(locked, ".omp", "hooks", "pre"))).toEqual(["foo.ts"]);
  expect(readdirSync(join(locked, "docs"))).toEqual(["MIGRATION.md"]);

  const unlocked = upgradeProject();
  expect(removeRetired(unlocked, kit)).toEqual(docs);
  expect(readdirSync(join(unlocked, ".omp", "scripts")).toSorted()).toEqual([
    "baseline.ts",
    "pre-push.ts",
  ]);
});

test("listing a fresh clone's files fails loudly outside a git repo instead of listing nothing", () => {
  expect(() => cloneFiles(mkdtempSync(join(tmpdir(), "hqk-no-git-")))).toThrow(/ls-files/u);
});
