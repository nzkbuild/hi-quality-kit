import { expect, test } from "bun:test";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import nodePath from "node:path";

import { z } from "zod";

import { cleanLegacy } from "../scripts/legacy-cleanup";
import {
  KIT_ROOT,
  MANUAL_SKILLS,
  differsFromDefault,
  kitSettings,
  modelRoles,
  roleModel,
  run,
  versions,
} from "../scripts/lib";
import {
  duplicateMoves,
  loadedSkillDirs,
  skillDirs,
} from "../scripts/lib-skills";
import {
  BUDGETS,
  argValue,
  changesFor,
  ownerValues,
  probeRoles,
} from "../scripts/owner-settings";
import {
  freshCloneBuilds,
  installStackPlugins,
} from "../scripts/project-plugins";
import {
  cloneFiles,
  formatWritten,
  kitLockText,
  moveProjectRules,
  removeRetired,
  showStackSkills,
  unignoreAndBuildRouteTrees,
} from "../scripts/project-setup";
import { REVIEW_AGENT } from "../templates/.omp/scripts/gates";
import { gitRepo, gitSync, tree } from "./helpers";

test("every kit agent picks its model by role, never by provider", () => {
  const agents = nodePath.join(KIT_ROOT, "agents");
  for (const file of readdirSync(agents)) {
    expect(readFileSync(nodePath.join(agents, file), "utf-8")).toMatch(
      /^model: "(?:@[a-z]+|\*)(?::[a-z]+)?"$/mu
    );
  }
});

test("every review agent is read-only: a tools list without edit, write or ast_edit", () => {
  for (const agent of Object.values(REVIEW_AGENT)) {
    const [head] = readFileSync(
      nodePath.join(KIT_ROOT, "agents", `${agent}.md`),
      "utf-8"
    ).split("\n---\n");
    const tools = /^tools:(?<list>.*(?:\n {2}- .*)*)/mu.exec(head ?? "")
      ?.groups?.["list"];
    expect(tools).toBeDefined();
    expect(tools).not.toMatch(/\b(?:edit|write|ast_edit)\b/u);
  }
});

test("without --yes, install stops at its question instead of waiting for an answer", () => {
  const bin = tree();
  const listed = JSON.stringify({
    marketplace: [{ id: "ponytail@ponytail", entries: [] }],
  });
  writeFileSync(
    nodePath.join(bin, "omp"),
    `#!/bin/sh\ncase "$*" in\n  --version) echo omp/19.4.3 ;;\n  "plugin list --json") echo '${listed}' ;;\nesac\n`,
    { mode: 0o755 }
  );
  const proc = Bun.spawnSync(
    [process.execPath, nodePath.join(KIT_ROOT, "scripts", "install.ts")],
    {
      env: { ...Bun.env, PATH: `${bin}:${Bun.env["PATH"] ?? ""}`, HOME: bin },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      timeout: 20_000,
    }
  );
  expect(proc.exitCode).not.toBe(0);
  expect(proc.stderr.toString()).toContain(
    "stopped: nothing changed. Ask the owner"
  );
});

test("a role differs from the default only when set to another model", () => {
  expect(differsFromDefault({ task: "a/x" }, "task")).toBe(false);
  expect(differsFromDefault({ default: "a/x:high" }, "task")).toBe(false);
  expect(
    differsFromDefault({ default: "a/x:high", task: "a/x:low" }, "task")
  ).toBe(false);
  expect(differsFromDefault({ default: "a/x:high", task: "b/y" }, "task")).toBe(
    true
  );
  expect(
    differsFromDefault({ default: "or/m:exacto", task: "or/m:free" }, "task")
  ).toBe(true);
  expect(
    differsFromDefault(
      { default: "or/m:exacto:high", task: "or/m:exacto" },
      "task"
    )
  ).toBe(false);
  expect(differsFromDefault({ default: "a/x", task: "a/x:auto" }, "task")).toBe(
    false
  );
});

test("init lists the skills of the stacks a project uses and keeps its other settings", () => {
  const root = tree({
    ".omp/config.yml": "lsp:\n  diagnosticsOnEdit: true\n",
    "package.json": '{"dependencies":{"@stripe/stripe-js":"1"}}',
    "apps/mobile/package.json": '{"dependencies":{"expo":"1"}}',
    Dockerfile: "FROM scratch\n",
  });
  const config = nodePath.join(root, ".omp", "config.yml");
  expect(showStackSkills(root)).toEqual(["mobile", "stripe", "docker"]);
  const written = z
    .object({
      lsp: z.object({ diagnosticsOnEdit: z.boolean() }),
      skills: z.object({ manualSkills: z.array(z.string()) }),
    })
    .parse(Bun.YAML.parse(readFileSync(config, "utf-8")));
  expect(written.lsp.diagnosticsOnEdit).toBe(true);
  expect(written.skills.manualSkills).toContain("modern-python");
  expect(written.skills.manualSkills).toContain("handoff");
  for (const shown of ["expo-*", "stripe-*", "docker-docs"]) {
    expect(MANUAL_SKILLS).toContain(shown);
    expect(written.skills.manualSkills).not.toContain(shown);
  }
  writeFileSync(nodePath.join(root, "package.json"), "{}");
  rmSync(nodePath.join(root, "apps"), { recursive: true });
  rmSync(nodePath.join(root, "Dockerfile"));
  expect(showStackSkills(root)).toEqual([]);
  expect(readFileSync(config, "utf-8")).not.toContain("skills");
});

test("init finds stacks that only need a plugin, and installs each plugin in the project scope", () => {
  const root = tree({
    ".omp/config.yml": "",
    "package.json": '{"dependencies":{"hono":"1","next":"1","expo":"1"}}',
  });
  const stacks = showStackSkills(root);
  expect(stacks).toEqual(["mobile", "hono", "react"]);
  const bin = tree();
  const log = nodePath.join(bin, "calls");
  const listed = JSON.stringify({
    marketplace: [
      { id: "expo@hi-quality-kit", scope: "project", entries: [] },
      { id: "hono@hi-quality-kit", scope: "user", entries: [] },
    ],
  });
  writeFileSync(
    nodePath.join(bin, "omp"),
    `#!/bin/sh\necho "$*" >> ${log}\ncase "$*" in\n  "plugin list --json") echo '${listed}' ;;\nesac\n`,
    { mode: 0o755 }
  );
  const path = Bun.env["PATH"];
  Bun.env["PATH"] = `${bin}:${path ?? ""}`;
  try {
    expect(installStackPlugins(root, stacks)).toEqual([
      "plugin expo@hi-quality-kit (project scope)",
      "plugin hono@hi-quality-kit (project scope)",
      "plugin vercel-agent-skills@hi-quality-kit (project scope)",
    ]);
  } finally {
    Bun.env["PATH"] = path;
  }
  expect(readFileSync(log, "utf-8").trim().split("\n")).toEqual([
    "plugin list --json",
    "plugin upgrade expo@hi-quality-kit --scope project",
    "plugin install hono@hi-quality-kit --scope project",
    "plugin install vercel-agent-skills@hi-quality-kit --scope project",
  ]);
});

test("upgrade cleanup removes what kits before 3.0.0 left, and keeps the owner's own rc text, links and agents", () => {
  const home = tree({
    ".bashrc":
      'alias a=b\n# >>> hi-quality-kit >>>\n. "$HOME/.local/share/hqk/shell.sh"\n# <<< hi-quality-kit <<<\n',
    ".zshrc": "# >>> hi-quality-kit >>>\nx\n# <<< hi-quality-kit <<<\n",
    ".local/bin/codebase-memory-mcp": "x",
    ".local/bin/eza": "x",
    ".cache/codebase-memory-mcp/db": "x",
    "agent/agents/codebase-memory.md": "x",
    "agent/agents/mine.md": "x",
  });
  mkdirSync(nodePath.join(home, ".local/share/hqk"), { recursive: true });
  writeFileSync(
    nodePath.join(home, ".local/share/hqk/installed.json"),
    JSON.stringify({
      files: [nodePath.join(home, ".local/bin/eza")],
      links: { fd: "/usr/bin/fdfind", bat: "/usr/bin/batcat" },
    })
  );
  symlinkSync("/usr/bin/fdfind", nodePath.join(home, ".local/bin/fd"));
  symlinkSync("/usr/bin/other", nodePath.join(home, ".local/bin/bat"));
  cleanLegacy(home, nodePath.join(home, "agent"));
  expect(readFileSync(nodePath.join(home, ".bashrc"), "utf-8")).toBe(
    "alias a=b\n"
  );
  for (const gone of [
    ".zshrc",
    ".local/bin/codebase-memory-mcp",
    ".local/bin/fd",
    ".local/bin/eza",
    ".local/share/hqk",
    ".cache/codebase-memory-mcp",
    "agent/agents/codebase-memory.md",
  ]) {
    expect(existsSync(nodePath.join(home, gone))).toBe(false);
  }
  expect(readlinkSync(nodePath.join(home, ".local/bin/bat"))).toBe(
    "/usr/bin/other"
  );
  expect(existsSync(nodePath.join(home, "agent/agents/mine.md"))).toBe(true);
});

test("upgrade cleanup deletes no tool when the kit left no footprint", () => {
  const home = tree({
    ".local/bin/codegraph": "x",
    ".local/bin/codebase-memory-mcp": "x",
    ".cache/codebase-memory-mcp/db": "x",
    "agent/agents/codebase-memory.md": "x",
    "agent/skills/codebase-memory/SKILL.md": "x",
  });
  expect(cleanLegacy(home, nodePath.join(home, "agent"))).toEqual([]);
  for (const kept of [
    ".local/bin/codegraph",
    ".local/bin/codebase-memory-mcp",
    ".cache/codebase-memory-mcp/db",
    "agent/agents/codebase-memory.md",
    "agent/skills/codebase-memory/SKILL.md",
  ]) {
    expect(existsSync(nodePath.join(home, kept))).toBe(true);
  }
});

test("an old kit entry in mcp.json is a footprint; the codegraph install.ts just linked stays", () => {
  const home = tree({
    ".local/bin/codebase-memory-mcp": "x",
    ".local/bin/codegraph": "x",
  });
  cleanLegacy(home, nodePath.join(home, "agent"), true);
  expect(
    existsSync(nodePath.join(home, ".local/bin/codebase-memory-mcp"))
  ).toBe(false);
  expect(existsSync(nodePath.join(home, ".local/bin/codegraph"))).toBe(true);
});

test("a manifest entry outside the kit's bin and hqk folders is kept", () => {
  const home = tree({
    ".local/bin/eza": "x",
    "work/notes.txt": "x",
    "etc/passwd-copy": "x",
  });
  mkdirSync(nodePath.join(home, ".local/share/hqk"), { recursive: true });
  writeFileSync(
    nodePath.join(home, ".local/share/hqk/installed.json"),
    JSON.stringify([
      nodePath.join(home, ".local/bin/eza"),
      nodePath.join(home, "work/notes.txt"),
      nodePath.join(home, ".local/bin/../../etc/passwd-copy"),
    ])
  );
  cleanLegacy(home, nodePath.join(home, "agent"));
  expect(existsSync(nodePath.join(home, ".local/bin/eza"))).toBe(false);
  expect(existsSync(nodePath.join(home, "work/notes.txt"))).toBe(true);
  expect(existsSync(nodePath.join(home, "etc/passwd-copy"))).toBe(true);
});

test("a link into a folder that only shares the hqk prefix is kept", () => {
  const home = tree();
  mkdirSync(nodePath.join(home, ".local/bin"), { recursive: true });
  mkdirSync(nodePath.join(home, ".local/share/hqk"), { recursive: true });
  symlinkSync(
    nodePath.join(home, ".local/share/hqk-mine/yq"),
    nodePath.join(home, ".local/bin/yq")
  );
  cleanLegacy(home, nodePath.join(home, "agent"));
  expect(lstatSync(nodePath.join(home, ".local/bin/yq")).isSymbolicLink()).toBe(
    true
  );
});

test("a role saved as an empty string reads as unset", () => {
  expect(modelRoles('{"default":"a/x","task":"","slow":""}')).toEqual({
    default: "a/x",
  });
});

test("an unset role names the model OMP falls back to", () => {
  const roles = { default: "a/x", slow: "b/y" };
  expect(roleModel(roles, "task")).toBe("unset, uses default a/x");
  expect(roleModel(roles, "advisor")).toBe("unset, uses slow b/y");
  expect(roleModel({ default: "a/x" }, "advisor")).toBe(
    "unset, uses OMP's built-in strong-model list"
  );
  expect(roleModel({ ...roles, task: "c/z" }, "task")).toBe("c/z");
});

test("only loose copies of pinned skills move, each under its path from home", () => {
  const home = tree();
  const dir = (rel: string): string => {
    const full = nodePath.join(home, rel);
    mkdirSync(full, { recursive: true });
    return full;
  };
  const dest = nodePath.join(home, ".omp", "agent", "skills-moved-by-hqk", "t");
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
      dest
    )
  ).toEqual([
    [
      nodePath.join(home, ".claude/skills/tdd"),
      nodePath.join(dest, ".claude/skills/tdd"),
    ],
    [
      nodePath.join(home, ".agents/skills/tdd"),
      nodePath.join(dest, ".agents/skills/tdd"),
    ],
    [
      nodePath.join(home, ".omp/agent/skills/vendor/taste"),
      nodePath.join(dest, ".omp/agent/skills/vendor/taste"),
    ],
  ]);
});

const skill = (name: string): string => `---\nname: ${name}\n---\n`;

test("a symlinked loose root lists the same folder twice but moves it once", () => {
  const home = tree({ "a/tdd/SKILL.md": skill("tdd") });
  symlinkSync(nodePath.join(home, "a"), nodePath.join(home, "b"));
  const dest = nodePath.join(home, "dest");
  expect(
    duplicateMoves(
      [
        ...skillDirs(nodePath.join(home, "a")),
        ...skillDirs(nodePath.join(home, "b")),
      ],
      new Set(["tdd"]),
      home,
      dest
    )
  ).toEqual([
    [nodePath.join(home, "a", "tdd"), nodePath.join(dest, "a", "tdd")],
  ]);
});

test("loadedSkillDirs follows the manifest list, else skills/, else a root SKILL.md", () => {
  const home = tree({
    "plugin/.claude-plugin/plugin.json": JSON.stringify({
      skills: ["./skills/kept", "./single"],
    }),
    "plugin/skills/kept/SKILL.md": skill("kept"),
    "plugin/single/SKILL.md": skill("single"),
    "plugin/skills/in-progress/draft/SKILL.md": skill("draft"),
    "plain/skills/a/SKILL.md": skill("a"),
    "plain/tools/b/SKILL.md": skill("b"),
    "bare/caveman-compress/SKILL.md": skill("caveman-compress"),
    "one/SKILL.md": skill("lone"),
  });
  const names = (dir: string): string[] =>
    loadedSkillDirs(nodePath.join(home, dir))
      .map(([, name]) => name)
      .toSorted();
  expect(names("plugin")).toEqual(["kept", "single"]);
  expect(names("plain")).toEqual(["a"]);
  expect(names("bare")).toEqual(["caveman-compress"]);
  expect(names("one")).toEqual(["lone"]);
});

test("install.ts hands off to the README step after Kit install", () => {
  const next = /README\.md "Install" step (?<step>\d+)/u.exec(
    readFileSync(nodePath.join(KIT_ROOT, "scripts", "install.ts"), "utf-8")
  )?.groups?.["step"];
  const kitInstall = /^(?<step>\d+)\. \*\*Kit install\.\*\*/mu.exec(
    readFileSync(nodePath.join(KIT_ROOT, "README.md"), "utf-8")
  )?.groups?.["step"];
  expect(Number(next)).toBe(Number(kitInstall) + 1);
});

test("a fresh clone gets every tracked and new file, never an ignored env or generated file", () => {
  const root = gitRepo({
    ".gitignore": "node_modules/\n.env\napps/web/src/routeTree.gen.ts\n",
    "tracked.ts": "x\n",
  });
  writeFileSync(nodePath.join(root, "added.ts"), "x\n");
  mkdirSync(nodePath.join(root, "apps/web/src"), { recursive: true });
  writeFileSync(nodePath.join(root, "apps/web/src/routeTree.gen.ts"), "x\n");
  writeFileSync(nodePath.join(root, ".env"), "SECRET=1\n");
  mkdirSync(nodePath.join(root, "node_modules"), { recursive: true });
  writeFileSync(nodePath.join(root, "node_modules/pkg.ts"), "x\n");
  expect(cloneFiles(root).toSorted()).toEqual([
    ".gitignore",
    "added.ts",
    "tracked.ts",
  ]);
});

const envRepo = (scripts: Record<string, string>): string => {
  const root = tree({
    "package.json": `${JSON.stringify({ name: "p", scripts })}\n`,
    ".gitignore": "node_modules\n.env\n",
    ".env": "SECRET=1\n",
  });
  expect(run(["git", "-C", root, "init", "-q"]).code).toBe(0);
  expect(run(["bun", "install"], root).code).toBe(0);
  return root;
};

test("a fresh clone that needs the ignored local .env fails setup with the build output", () => {
  const clone = freshCloneBuilds(envRepo({ build: "test -f .env" }));
  expect(clone.ok).toBe(false);
  expect(clone.message).toMatch(/does not build/u);
});

test("a fresh clone that builds without local-only files passes setup, run inside a git repo", () => {
  expect(
    freshCloneBuilds(
      envRepo({ prepare: "git rev-parse --git-dir", build: "true" })
    )
  ).toEqual({ ok: true, message: "a fresh clone installs and builds" });
});

test("a project with no build script is reported as install-only, never as built", () => {
  expect(freshCloneBuilds(envRepo({}))).toEqual({
    ok: true,
    message: "a fresh clone installs; no build script to run",
  });
});

// Each row: the files before init, then each path's text after (undefined: absent).
const BUILD = `${JSON.stringify({ scripts: { build: "echo tree > src/routeTree.gen.ts" } })}\n`;
test.each<[string, Record<string, string>, Record<string, string | undefined>]>(
  [
    [
      "workspaces: every ignore line goes, other ignores stay; a tree builds where routes have none",
      {
        ".gitignore":
          "# Generated files\napps/web/src/routeTree.gen.ts\n**/routeTree.gen.ts\n!apps/web/src/routeTree.gen.ts\n.env\n",
        "apps/.gitignore": "*/src/routeTree.gen.ts\n",
        "apps/web/.gitignore": "src/routeTree.gen.ts\n",
        "apps/web/package.json": BUILD,
        "apps/web/src/routes/__root.tsx": "x\n",
        "apps/admin/package.json": BUILD,
        "apps/admin/src/routes/__root.tsx": "x\n",
        "apps/admin/src/routeTree.gen.ts": "kept\n",
        "packages/ui/package.json": BUILD,
      },
      {
        ".gitignore": "# Generated files\n.env\n",
        "apps/.gitignore": "",
        "apps/web/.gitignore": "",
        "apps/web/src/routeTree.gen.ts": "tree\n",
        "apps/admin/src/routeTree.gen.ts": "kept\n",
        "packages/ui/src/routeTree.gen.ts": undefined,
      },
    ],
    [
      "a single app with routes at the repo root",
      { "package.json": BUILD, "src/routes/__root.tsx": "x\n" },
      { "src/routeTree.gen.ts": "tree\n" },
    ],
  ]
)("init un-ignores and builds route trees: %s", (_name, files, after) => {
  const root = tree(files);
  unignoreAndBuildRouteTrees(root);
  const text = (path: string): string | undefined =>
    existsSync(nodePath.join(root, path))
      ? readFileSync(nodePath.join(root, path), "utf-8")
      : undefined;
  expect(
    Object.fromEntries(Object.keys(after).map((path) => [path, text(path)]))
  ).toStrictEqual(after);
});

test("a workspace whose build leaves no route tree fails init with the build output", () => {
  const build = `${JSON.stringify({ scripts: { build: "echo no tree here" } })}\n`;
  const root = tree({
    "apps/web/package.json": build,
    "apps/web/src/routes/__root.tsx": "x\n",
  });
  expect(() => unignoreAndBuildRouteTrees(root)).toThrow(
    /still missing[\s\S]*no tree here/u
  );
});

const upgradeProject = (): string =>
  tree({
    ".omp/scripts/baseline.ts": "x\n",
    ".omp/scripts/pre-push.ts": "x\n",
    ".omp/hooks/pre/foo.ts": "x\n",
    "docs/RISKS.md": "# Risks\n",
    "docs/MIGRATION.md": "# Our real cut-over\n",
  });

test("an upgrade removes retired kit scripts and unedited retired docs; edited docs stay", () => {
  const kit = gitRepo({
    "templates/.omp/scripts/baseline.ts": "x\n",
    "templates/docs/RISKS.md": "# Risks\n",
  });
  const git = gitSync(kit);
  expect(git(["rm", "-q", "templates/docs/RISKS.md"])).toBe("");
  expect(git(["commit", "-qm", "retire"])).toBe("");

  const docs = [
    "KEEP docs/MIGRATION.md (edited): delete it by hand (and drop links to it from CLAUDE.md) unless it holds a real migration",
    "gone docs/RISKS.md (unchanged kit template)",
  ];

  const locked = upgradeProject();
  const files = {
    ".omp/scripts/baseline.ts": "a",
    ".omp/scripts/pre-push.ts": "b",
    "../x": "c",
  };
  writeFileSync(
    nodePath.join(locked, ".omp", "kit-lock.json"),
    JSON.stringify({ kit: "k", files })
  );
  expect(removeRetired(locked, kit)).toEqual([
    "gone .omp/scripts/pre-push.ts (no longer in the kit)",
    ...docs,
  ]);
  expect(readdirSync(nodePath.join(locked, ".omp", "scripts"))).toEqual([
    "baseline.ts",
  ]);
  expect(readdirSync(nodePath.join(locked, ".omp", "hooks", "pre"))).toEqual([
    "foo.ts",
  ]);
  expect(readdirSync(nodePath.join(locked, "docs"))).toEqual(["MIGRATION.md"]);

  const unlocked = upgradeProject();
  expect(removeRetired(unlocked, kit)).toEqual(docs);
  expect(
    readdirSync(nodePath.join(unlocked, ".omp", "scripts")).toSorted()
  ).toEqual(["baseline.ts", "pre-push.ts"]);
});

test("listing a fresh clone's files fails loudly outside a git repo instead of listing nothing", () => {
  expect(() => cloneFiles(tree())).toThrow(/ls-files/u);
});

const cruiser = (rules: string): string =>
  `export default { forbidden: [{ name: "no-circular", from: {}, to: { circular: true } }${rules}], options: {} };\n`;
const UI_RULE = `, { name: "ui-not-to-db", severity: "error", from: { path: "^src/ui" }, to: { path: "^src/db" } }`;

test("an upgrade moves the project's own cruiser rules into its project file, merged by name", async () => {
  const root = tree({
    ".dependency-cruiser.mjs": cruiser(UI_RULE),
    "kit.mjs": cruiser(""),
    ".dependency-cruiser.project.mjs": `export default [{ name: "old", from: {}, to: {} }];\n`,
  });
  const [old, kit, project] = [
    ".dependency-cruiser.mjs",
    "kit.mjs",
    ".dependency-cruiser.project.mjs",
  ].map((name) => nodePath.join(root, name));
  expect(await moveProjectRules(old ?? "", kit ?? "", project ?? "")).toEqual([
    "moved rule ui-not-to-db to .dependency-cruiser.project.mjs",
  ]);
  const text = readFileSync(project ?? "", "utf-8");
  expect(text.indexOf('"old"')).toBeLessThan(text.indexOf('"ui-not-to-db"'));
  expect(text).toContain("export default rules");
  expect(await moveProjectRules(old ?? "", kit ?? "", project ?? "")).toEqual(
    []
  );
});

test("the kit's cruiser template takes project rules from a project-owned file; configs ignore the generated route tree", () => {
  const templates = nodePath.join(KIT_ROOT, "templates");
  const read = (name: string): string =>
    readFileSync(nodePath.join(templates, name), "utf-8");
  expect(read(".dependency-cruiser.mjs")).toContain(
    'import projectRules from "./.dependency-cruiser.project.mjs"'
  );
  expect(read(".dependency-cruiser.project.mjs")).toContain("const rules = []");
  for (const name of ["oxlint.config.ts", "oxfmt.config.ts"]) {
    expect(read(name)).toContain('"**/routeTree.gen.ts"');
  }
});

test("everything init writes is in the pinned oxfmt's form", () => {
  const root = tree({
    "package.json": JSON.stringify({ dependencies: { stripe: "1" } }),
    ".omp/config.yml": "task:\n  enableLsp: true\n",
  });
  showStackSkills(root);
  const oxfmt = [nodePath.join(KIT_ROOT, "node_modules", ".bin", "oxfmt")];
  expect(run([...oxfmt, "--check", ".omp/config.yml"], root).code).not.toBe(0);
  formatWritten(root, oxfmt);
  expect(run([...oxfmt, "--check", ".omp/config.yml"], root).code).toBe(0);
});

test("an upgrade removes untracked retired comments evidence, never tracked or verify evidence", () => {
  const evidence = nodePath.join(".omp", "evidence");
  const root = gitRepo({
    [nodePath.join(evidence, "verify-kept", "a.txt")]: "x\n",
    [nodePath.join(evidence, "review-abc", "a.txt")]: "x\n",
  });
  for (const path of [
    "verify-old.json",
    "comments-123",
    nodePath.join("verify-nbdy-hub", "a.txt"),
  ]) {
    mkdirSync(nodePath.join(root, evidence, path, ".."), { recursive: true });
    writeFileSync(nodePath.join(root, evidence, path), "x\n");
  }
  expect(removeRetired(root, tree()).toSorted()).toEqual([
    "gone .omp/evidence/comments-123 (retired evidence, untracked)",
  ]);
  expect(readdirSync(nodePath.join(root, evidence)).toSorted()).toEqual([
    "review-abc",
    "verify-kept",
    "verify-nbdy-hub",
    "verify-old.json",
  ]);
});

test("an upgrade keeps verify-<sha> evidence, untracked or for an unknown sha", () => {
  const evidence = nodePath.join(".omp", "evidence");
  const root = gitRepo({ "a.txt": "x\n" });
  const head = run(["git", "rev-parse", "HEAD"], root).stdout.trim();
  mkdirSync(nodePath.join(root, evidence), { recursive: true });
  const names = [`verify-${head}`, `verify-${"0".repeat(40)}`];
  for (const name of names) {
    writeFileSync(nodePath.join(root, evidence, name), "");
  }
  expect(removeRetired(root, tree())).toEqual([]);
  expect(readdirSync(nodePath.join(root, evidence)).toSorted()).toEqual(
    names.toSorted()
  );
});

test("an upgrade keeps retired comments evidence for HEAD or its ancestors, removes other shas'", () => {
  const evidence = nodePath.join(".omp", "evidence");
  const root = gitRepo({ "a.txt": "x\n" });
  const head = run(["git", "rev-parse", "HEAD"], root).stdout.trim();
  mkdirSync(nodePath.join(root, evidence), { recursive: true });
  for (const name of [
    `comments-${head}`,
    `comments-${"0".repeat(40)}`,
    `verify-${"0".repeat(40)}`,
  ]) {
    writeFileSync(nodePath.join(root, evidence, name), "");
  }
  expect(removeRetired(root, tree())).toEqual([
    `gone .omp/evidence/comments-${"0".repeat(40)} (retired evidence, untracked)`,
  ]);
  expect(readdirSync(nodePath.join(root, evidence)).toSorted()).toEqual([
    `comments-${head}`,
    `verify-${"0".repeat(40)}`,
  ]);
});

test("the kit lock records the files init created, by hash, apart from the kit-managed ones", () => {
  const lock = z
    .looseObject({
      files: z.record(z.string(), z.string()),
      added: z.record(z.string(), z.string()),
    })
    .parse(
      JSON.parse(kitLockText("abc", { "a.ts": "h" }, { ".jscpd.json": "s" }))
    );
  expect(lock.files).toEqual({ "a.ts": "h" });
  expect(lock.added).toEqual({ ".jscpd.json": "s" });
});

test("the kit lock carries the kit's dev tool pins for the ratchet", () => {
  const lock = z
    .looseObject({
      kit: z.string(),
      devDependencies: z.record(z.string(), z.string()),
    })
    .parse(JSON.parse(kitLockText("abc", { "a.ts": "h" }, {})));
  expect(lock.kit).toBe("abc");
  expect(lock.devDependencies).toEqual(versions.devDependencies);
});

test("plain install writes no owner-only key: models, cost warn, claudeResets, tier, retry", () => {
  const keys = Object.keys(kitSettings(4));
  for (const key of keys) {
    expect(key).not.toMatch(
      /^(?:modelRoles|session\.|claudeResets|tier\.|retry\.)/u
    );
  }
  expect(kitSettings(4)["update.auto"]).toBe("false");
  expect(kitSettings(4)["task.isolation.enabled"]).toBe("true");
});

test("install hides rare skills, keeps the caveman voice off and job splitting off", () => {
  const settings = kitSettings(4);
  const globs = z
    .array(z.string())
    .parse(JSON.parse(settings["skills.manualSkills"] ?? "[]"));
  const hidden = [
    "better-layout",
    "caveman",
    "wizard",
    "design-taste-frontend",
    "fix-layout-shift",
    "ponytail",
  ].filter((name) => globs.some((glob) => new Bun.Glob(glob).match(name)));
  expect(hidden).toEqual(["better-layout", "caveman", "wizard"]);
  expect(JSON.parse(settings["disabledExtensions"] ?? "[]")).toContain(
    "extension-module:caveman-voice"
  );
  expect(settings["task.autoParallel"]).toBe("off");
});

test("a setting already at its wanted value is no change, so a re-run writes nothing", () => {
  const wanted = kitSettings(4);
  const current = new Map(Object.entries(wanted));
  expect(changesFor(wanted, current)).toEqual([]);
  current.set("advisor.enabled", "true");
  expect(changesFor(wanted, current)).toEqual([
    { key: "advisor.enabled", from: "true", to: "false" },
  ]);
});

test("a flag with no value is an error, not an absent flag", () => {
  const saved = process.argv;
  process.argv = ["bun", "install.ts", "--budget"];
  try {
    expect(() => argValue("--budget")).toThrow("--budget needs a value");
  } finally {
    process.argv = saved;
  }
});

test("a budget changes its roles, keeps the other roles, and names each role that moves", () => {
  const current = new Map([
    [
      "modelRoles",
      JSON.stringify({
        advisor: "a/x",
        judge: "typesafe/jev-1",
        default: "anthropic/claude-sonnet-5-5:low",
      }),
    ],
  ]);
  const wanted = ownerValues("small", 8, current);
  const roles = z
    .record(z.string(), z.string())
    .parse(JSON.parse(wanted["modelRoles"] ?? "{}"));
  expect(roles).toMatchObject({
    advisor: "a/x",
    judge: "typesafe/jev-1",
    default: BUDGETS.small.default,
  });
  const keys = changesFor(wanted, current).map((change) => change.key);
  for (const key of [
    "modelRoles.default",
    "modelRoles.task",
    "session.warnCost",
  ]) {
    expect(keys).toContain(key);
  }
});

test("install --budget reports a leftover session.maxCost as unset, and writes nothing without --apply", () => {
  const bin = tree();
  const log = nodePath.join(bin, "calls.log");
  writeFileSync(
    nodePath.join(bin, "omp"),
    `#!/bin/sh\necho "$*" >> ${log}\ncase "$*" in\n  "config list --json") echo '{"session.maxCost":{"value":25}}' ;;\nesac\n`,
    { mode: 0o755 }
  );
  const proc = Bun.spawnSync(
    [
      process.execPath,
      nodePath.join(KIT_ROOT, "scripts", "install.ts"),
      "--budget",
      "medium",
    ],
    {
      env: { ...Bun.env, PATH: `${bin}:${Bun.env["PATH"] ?? ""}`, HOME: bin },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      timeout: 20_000,
    }
  );
  expect(proc.exitCode).toBe(0);
  expect(proc.stdout.toString()).toContain("session.maxCost: 25 -> (unset)");
  expect(proc.stdout.toString()).toContain("dry run: nothing written");
  expect(readFileSync(log, "utf-8")).not.toContain("config reset");
});

test("install --apply unsets a leftover session.maxCost", () => {
  const bin = tree();
  const log = nodePath.join(bin, "calls.log");
  writeFileSync(
    nodePath.join(bin, "omp"),
    `#!/bin/sh\necho "$*" >> ${log}\ncase "$*" in\n  "config list --json") echo '{"session.maxCost":{"value":25}}' ;;\nesac\n`,
    { mode: 0o755 }
  );
  const proc = Bun.spawnSync(
    [
      process.execPath,
      nodePath.join(KIT_ROOT, "scripts", "install.ts"),
      "--budget",
      "medium",
      "--apply",
    ],
    {
      env: { ...Bun.env, PATH: `${bin}:${Bun.env["PATH"] ?? ""}`, HOME: bin },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      timeout: 60_000,
    }
  );
  expect(proc.exitCode).toBe(0);
  expect(readFileSync(log, "utf-8")).toContain("config reset session.maxCost");
});

test("doctor fails and names session.maxCost when a cap is set", () => {
  const bin = tree();
  writeFileSync(
    nodePath.join(bin, "omp"),
    `#!/bin/sh\ncase "$*" in\n  "config list --json") echo '{"session.maxCost":{"value":25}}' ;;\nesac\n`,
    { mode: 0o755 }
  );
  const proc = Bun.spawnSync(
    [process.execPath, nodePath.join(KIT_ROOT, "scripts", "doctor.ts")],
    {
      env: { ...Bun.env, PATH: `${bin}:${Bun.env["PATH"] ?? ""}`, HOME: bin },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      timeout: 60_000,
    }
  );
  expect(proc.exitCode).toBe(1);
  expect(proc.stdout.toString()).toContain(
    "FAIL session.maxCost: 25 (must be unset)"
  );
});

test("probe makes one call per role, keeps role order, and reports ok and failures", async () => {
  const calls: string[] = [];
  const rows = await probeRoles(
    { default: "a/x:high", judge: "typesafe/jev-1" },
    async (model) => {
      calls.push(model);
      await Promise.resolve();
      return model.startsWith("typesafe") ? "unreachable" : undefined;
    }
  );
  expect(calls.toSorted()).toEqual(["a/x:high", "typesafe/jev-1"]);
  expect(rows.map((row) => [row.role, row.ok, row.detail])).toEqual([
    ["default", true, "ok"],
    ["judge", false, "unreachable"],
  ]);
});

test("install --budget without --apply prints the diff and writes nothing", () => {
  const bin = tree();
  const log = nodePath.join(bin, "calls.log");
  writeFileSync(
    nodePath.join(bin, "omp"),
    `#!/bin/sh\necho "$*" >> ${log}\ncase "$*" in\n  "config list --json") echo '{"modelRoles":{"value":"{\\"advisor\\":\\"a/x\\"}"},"session.warnCost":{"value":3}}' ;;\nesac\n`,
    { mode: 0o755 }
  );
  const proc = Bun.spawnSync(
    [
      process.execPath,
      nodePath.join(KIT_ROOT, "scripts", "install.ts"),
      "--budget",
      "medium",
    ],
    {
      env: { ...Bun.env, PATH: `${bin}:${Bun.env["PATH"] ?? ""}`, HOME: bin },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      timeout: 20_000,
    }
  );
  expect(proc.exitCode).toBe(0);
  expect(proc.stdout.toString()).toContain("session.warnCost: 3 -> 8");
  expect(proc.stdout.toString()).toContain("dry run: nothing written");
  expect(readFileSync(log, "utf-8")).not.toContain("config set");
});
