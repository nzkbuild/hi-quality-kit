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
