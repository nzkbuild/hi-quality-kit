import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, relative } from "node:path";

import { z } from "zod";

import {
  KIT_ROOT,
  MARKETPLACE,
  pluginsDir,
  readJsonFile,
  versions,
} from "./lib";

type SkillDir = [dir: string, name: string];

/** A skill's frontmatter name, which can differ from its folder (taste-skill). */
const declaredName = (skill: string, folder: string): string =>
  /^name:\s*["']?([^"'\n]+?)["']?\s*$/mu.exec(
    readFileSync(skill, "utf-8")
  )?.[1] ?? folder;

/** Skills under `root`; a folder without SKILL.md is searched for nested skills. */
export const skillDirs = (root: string): SkillDir[] => {
  if (!existsSync(root)) {
    return [];
  }
  return readdirSync(root)
    .filter((name) => !name.startsWith(".") && name !== "node_modules")
    .flatMap((name): SkillDir[] => {
      const path = join(root, name);
      if (!existsSync(path) || !statSync(path).isDirectory()) {
        return [];
      }
      const skill = join(path, "SKILL.md");
      if (!existsSync(skill)) {
        return skillDirs(path);
      }
      return [[path, declaredName(skill, name)]];
    });
};

const manifestSkillDirs = (root: string): string[] | undefined => {
  for (const file of [
    join(root, ".claude-plugin", "plugin.json"),
    join(root, "plugin.json"),
  ]) {
    if (!existsSync(file)) {
      continue;
    }
    const declared = readJsonFile(
      file,
      z.looseObject({
        skills: z.union([z.string(), z.array(z.string())]).optional(),
      })
    ).skills;
    const entries = declared === undefined ? [] : [declared].flat();
    if (entries.length > 0) {
      return entries.map((entry) => join(root, entry));
    }
    return undefined;
  }
  return undefined;
};

/**
 * The skills OMP loads from an installed plugin: the root itself when it is one skill (a git-subdir pin),
 * else the manifest's `skills` entries when it declares them (mattpocock lists each skill, so its
 * `in-progress/` drafts never count), else its `skills/` folder, else the root itself (a bare skills container).
 */
export const loadedSkillDirs = (root: string): SkillDir[] => {
  const single = join(root, "SKILL.md");
  if (existsSync(single)) {
    return [[root, declaredName(single, root.split("/").at(-1) ?? root)]];
  }
  const fromManifest = manifestSkillDirs(root);
  if (fromManifest !== undefined) {
    return fromManifest.flatMap((dir) =>
      existsSync(join(dir, "SKILL.md"))
        ? [
            [
              dir,
              declaredName(join(dir, "SKILL.md"), dir.split("/").at(-1) ?? dir),
            ],
          ]
        : skillDirs(dir)
    );
  }
  return skillDirs(
    existsSync(join(root, "skills")) ? join(root, "skills") : root
  );
};

/** Folders holding the pinned skills: the installed copy of each pinned plugin. */
export const pinnedSkillRoots = (): string[] => {
  const kitVersion = readJsonFile(
    join(KIT_ROOT, ".omp-plugin", "plugin.json"),
    z.looseObject({ version: z.string().optional() })
  ).version;
  const expected = new Set([
    ...Object.entries(versions.plugins).map(
      ([name, pin]) => `${MARKETPLACE}___${name}___${pin.version}`
    ),
    `${MARKETPLACE}___hi-quality-kit___${kitVersion ?? ""}`,
  ]);
  const cache = join(pluginsDir, "cache", "plugins");
  return existsSync(cache)
    ? readdirSync(cache)
        .filter((name) => expected.has(name))
        .map((name) => join(cache, name))
    : [];
};

/** Folders OMP also loads skills from, outside the pinned plugins. */
export const looseSkillRoots = (agent: string): string[] => [
  join(homedir(), ".agents", "skills"),
  join(homedir(), ".claude", "skills"),
  join(agent, "skills"),
  join(agent, "managed-skills"),
];

/**
 * Where each loose copy of a pinned skill moves: `dest` plus its path under `home`, so same-named folders from
 * two roots never collide and each shows where it came from.
 */
export const duplicateMoves = (
  loose: SkillDir[],
  pinnedNames: ReadonlySet<string>,
  home: string,
  dest: string
): Array<[from: string, to: string]> => {
  const seen = new Set<string>();
  return loose
    .filter(([, name]) => pinnedNames.has(name))
    .flatMap(([dir]): Array<[from: string, to: string]> => {
      const real = realpathSync(dir);
      if (seen.has(real)) {
        return [];
      }
      seen.add(real);
      return [[dir, join(dest, relative(home, dir))]];
    });
};
