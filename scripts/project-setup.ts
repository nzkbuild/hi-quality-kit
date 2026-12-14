import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { z } from "zod";
import { INDEX_BUILDS, indexCommand } from "./code-intel";
import { KIT_ROOT, MANUAL_SKILLS, STACK_SKILLS, mustRun, readJsonFile, run } from "./lib";
import type { Stack } from "./lib";

const unignoreRouteTrees = (text: string): string =>
  text
    .split("\n")
    .filter((line) => !/(?:^|\/)routeTree[.]gen[.]ts$/u.test(line.trim().replace(/^!/u, "")))
    .join("\n");

export const workspaces = (root: string): string[] =>
  ["apps", "packages"].flatMap((dir) =>
    existsSync(join(root, dir))
      ? readdirSync(join(root, dir))
          .filter((name) => existsSync(join(root, dir, name, "package.json")))
          .map((name) => join(dir, name))
      : [],
  );

/** The root app and workspaces that have routes but no generated tree yet (knip names it as an entry). */
const missingRouteTrees = (root: string): string[] =>
  [".", ...workspaces(root)].filter(
    (workspace) =>
      existsSync(join(root, workspace, "src", "routes")) &&
      !existsSync(join(root, workspace, "src", "routeTree.gen.ts")),
  );

const Deps = z.looseObject({
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
});
const STACK_DEP: Array<[Stack, RegExp]> = [
  ["mobile", /^(?:expo|react-native)$/u],
  ["stripe", /^(?:stripe|@stripe\/.+)$/u],
  ["otel", /^@opentelemetry\//u],
];
const STACK_FILE: Array<[Stack, string[]]> = [
  ["docker", ["Dockerfile", "compose.yaml", "compose.yml", "docker-compose.yml"]],
  ["python", ["pyproject.toml"]],
];

/** The stacks a project uses: dependencies of the root app and every workspace, and root marker files. */
const projectStacks = (root: string): Stack[] => {
  const deps = [".", ...workspaces(root)].flatMap((workspace) => {
    const file = join(root, workspace, "package.json");
    if (!existsSync(file)) {
      return [];
    }
    const pkg = Deps.parse(JSON.parse(readFileSync(file, "utf8")));
    return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  });
  return [
    ...STACK_DEP.filter(([, dep]) => deps.some((name) => dep.test(name))),
    ...STACK_FILE.filter(([, files]) => files.some((name) => existsSync(join(root, name)))),
  ].map(([stack]) => stack);
};

/**
 * Lists the skills of the project's stacks: its `.omp/config.yml` `skills.manualSkills` replaces the global
 * list. With no stack the key goes, so the global list applies. Returns the stacks found.
 */
export const showStackSkills = (root: string): Stack[] => {
  const stacks = projectStacks(root);
  const file = join(root, ".omp", "config.yml");
  const config = z
    .record(z.string(), z.unknown())
    .parse((existsSync(file) ? Bun.YAML.parse(readFileSync(file, "utf8")) : undefined) ?? {});
  const kept = Object.entries(
    z.record(z.string(), z.unknown()).parse(config["skills"] ?? {}),
  ).filter(([key]) => key !== "manualSkills");
  const shown = new Set<string>(stacks.flatMap((stack) => STACK_SKILLS[stack]));
  const skills =
    stacks.length === 0
      ? kept
      : [...kept, ["manualSkills", MANUAL_SKILLS.filter((skill) => !shown.has(skill))]];
  const others = Object.entries(config).filter(([key]) => key !== "skills");
  const next = skills.length === 0 ? others : [...others, ["skills", Object.fromEntries(skills)]];
  const text = Bun.YAML.stringify(Object.fromEntries(next), null, 2);
  if (!existsSync(file) || readFileSync(file, "utf8") !== text) {
    writeFileSync(file, text);
  }
  return stacks;
};

const KitLock = z.looseObject({ files: z.record(z.string(), z.string()) });
// Only kit-managed paths (init-project.ts KIT_MANAGED), never a path that climbs out: the lock is project-editable.
const KIT_PATH = /^(?:\.omp\/(?:hooks|scripts)|\.agents\/rules)\/(?!.*\.\.)/u;

// A regular file reached through no symlinked folder: a linked folder in the project must not lead a delete outside it.
// existsSync first: lstat throws ENOTDIR when a folder on the path is a file.
const ownFile = (root: string, rel: string): boolean => {
  const target = join(root, rel);
  return (
    existsSync(target) &&
    lstatSync(target).isFile() &&
    realpathSync(dirname(target)) === join(realpathSync(root), dirname(rel))
  );
};

// Doc templates the kit no longer ships, with what to do when the project's copy holds its own content.
const RETIRED_DOCS: Record<string, string> = {
  "docs/LINT.md": "delete it by hand; the kit's LINT.md replaces it",
  "docs/MIGRATION.md": "delete it by hand unless it holds a real migration",
  "docs/RISKS.md": "move its content into PRD §9, then delete it by hand",
};

/**
 * Removes what a kit upgrade retired: files the project's previous `.omp/kit-lock.json` pinned that
 * `<kit>/templates/` no longer has, and retired doc templates still byte-equal to a version the kit's git
 * history shipped. Call it before the new lock is written. Returns one line per file touched or left for the owner.
 */
export const removeRetired = (root: string, kit: string): string[] => {
  const lockFile = join(root, ".omp", "kit-lock.json");
  const locked = existsSync(lockFile) ? Object.keys(readJsonFile(lockFile, KitLock).files) : [];
  const scripts = locked
    .filter(
      (rel) => KIT_PATH.test(rel) && ownFile(root, rel) && !existsSync(join(kit, "templates", rel)),
    )
    .map((rel) => {
      rmSync(join(root, rel));
      return `gone ${rel} (no longer in the kit)`;
    });
  const docs = Object.entries(RETIRED_DOCS)
    .filter(([rel]) => existsSync(join(root, rel)))
    .map(([rel, manual]) => {
      const blob = run(["git", "hash-object", join(root, rel)]).stdout.trim();
      const shipped = run(
        ["git", "log", "--all", "--format=", "--raw", "--no-abbrev", "--", `templates/${rel}`],
        kit,
      ).stdout;
      if (blob !== "" && shipped.includes(blob)) {
        rmSync(join(root, rel));
        return `gone ${rel} (unchanged kit template)`;
      }
      return `KEEP ${rel} (edited): ${manual}`;
    });
  return [...scripts, ...docs];
};

export const cloneFiles = (root: string): string[] =>
  mustRun(["git", "-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"])
    .split("\0")
    .filter((file) => file !== "");

export const unignoreAndBuildRouteTrees = (root: string): void => {
  for (const file of [
    join(root, ".gitignore"),
    ...new Set(workspaces(root).map((workspace) => join(root, dirname(workspace), ".gitignore"))),
    ...workspaces(root).map((workspace) => join(root, workspace, ".gitignore")),
  ].filter((path) => existsSync(path))) {
    const text = readFileSync(file, "utf8");
    const next = unignoreRouteTrees(text);
    if (next !== text) {
      writeFileSync(file, next);
      console.log(`edit ${relative(root, file)} (routeTree.gen.ts no longer ignored)`);
    }
  }
  for (const workspace of missingRouteTrees(root)) {
    const tree = join(workspace, "src", "routeTree.gen.ts");
    console.log(`gen  ${tree}`);
    const built = run(["bun", "run", "build"], join(root, workspace));
    if (!existsSync(join(root, tree))) {
      throw new Error(
        `gen  ${tree} still missing after \`bun run build\`:\n${`${built.stdout}${built.stderr}`.trim()}`,
      );
    }
  }
};

/**
 * Builds the project's code-graph indexes with the local tools: codegraph (`init`, a re-run is a no-op) and
 * graphify (`update`, AST only, no LLM). A missing or failing tool is reported with its fix, never fatal.
 * codebase-memory-mcp has no step here: an OMP session indexes and then watches the project (auto_index, auto_watch);
 * a CLI-indexed repo is not watched.
 */
export const buildIndexes = (
  root: string,
  base: Record<string, string | undefined> = process.env,
): string[] => {
  const lines = INDEX_BUILDS.map((build) => {
    const { tool, args } = build;
    const env: Record<string, string | undefined> = { ...base, ...build.env };
    const path = Bun.which(tool, { PATH: env["PATH"] ?? "" });
    if (path === null) {
      return `skip ${tool} index (not installed); fix: bun ${join(KIT_ROOT, "scripts", "install.ts")}`;
    }
    const built = Bun.spawnSync([path, ...args], { cwd: root, env });
    if (built.exitCode === 0) {
      return `index ${tool}`;
    }
    const why = built.stderr.toString().trim().split("\n").at(-1) ?? "";
    return `FAILED ${tool} index: ${why}; fix: cd ${root} && ${indexCommand(build)}`;
  });
  return [
    ...lines,
    "codebase-memory-mcp: indexes and watches the project in its first OMP session (a CLI index is not watched)",
  ];
};

export const freshCloneBuilds = (root: string): string => {
  const clone = mkdtempSync(join(tmpdir(), "hqk-clone-"));
  try {
    for (const file of cloneFiles(root).filter((path) => existsSync(join(root, path)))) {
      mkdirSync(dirname(join(clone, file)), { recursive: true });
      cpSync(join(root, file), join(clone, file));
    }
    mustRun(["git", "init", "-q"], clone);
    mustRun(["bun", "install", "--frozen-lockfile"], clone);
    const scripts = z
      .looseObject({ scripts: z.record(z.string(), z.string()).optional() })
      .parse(JSON.parse(readFileSync(join(clone, "package.json"), "utf8"))).scripts;
    if (scripts?.["build"] === undefined) {
      return "a fresh clone installs; no build script to run";
    }
    const built = run(["bun", "run", "build"], clone);
    if (built.code !== 0) {
      throw new Error(
        `a fresh clone does not build (a required env var with no default, or a generated file git ignores):\n${`${built.stdout}${built.stderr}`.trim()}`,
      );
    }
    return "a fresh clone installs and builds";
  } finally {
    rmSync(clone, { recursive: true, force: true });
  }
};
