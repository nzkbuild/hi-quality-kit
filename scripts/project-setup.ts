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
import { mustRun, run } from "./lib";

/** The scaffold's `.gitignore` without its routeTree.gen.ts lines: a fresh clone needs the tree committed. */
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

/** Workspaces that have routes but no generated tree yet (knip names it as an entry). */
export const missingRouteTrees = (root: string): string[] =>
  workspaces(root).filter(
    (workspace) =>
      existsSync(join(root, workspace, "src", "routes")) &&
      !existsSync(join(root, workspace, "src", "routeTree.gen.ts")),
  );

export const cloneFiles = (root: string): string[] =>
  mustRun(["git", "-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"])
    .split("\0")
    .filter((file) => file !== "");

/** Removes routeTree.gen.ts from every `.gitignore`, then builds it where a workspace has routes but no tree. */
export const unignoreAndBuildRouteTrees = (root: string): void => {
  for (const file of [
    join(root, ".gitignore"),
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
 * Copies the files a commit would hold into an empty dir, then installs with the frozen lockfile and runs the
 * project's build there. Ignored files (a filled .env, an ignored generated tree) stay behind, so a fresh clone
 * that needs them fails at setup, not in CI.
 */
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
