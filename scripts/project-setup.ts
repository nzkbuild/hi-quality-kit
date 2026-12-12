import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { z } from "zod";
import { MANUAL_SKILLS, STACK_SKILLS, mustRun, run } from "./lib";
import type { Stack } from "./lib";

export const unignoreRouteTrees = (text: string): string =>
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
export const missingRouteTrees = (root: string): string[] =>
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
export const projectStacks = (root: string): Stack[] => {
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
