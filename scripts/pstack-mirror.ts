// A pinned git checkout of a skill repo, kept outside any OMP plugin. OMP reads its `skills/` folder through `skills.customDirectories`.
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import nodePath from "node:path";

import { z } from "zod";

import { mustRun, run, versions } from "./lib";
import { loadedSkillDirs, pinnedSkillRoots } from "./lib-skills";

export type Mirror = { repo: string; sha: string };

/** One folder per pin: the first 7 characters of the commit, so a pin change makes a new folder beside the old one. */
export const mirrorDir = (root: string, name: string, sha: string): string =>
  nodePath.join(root, `${name}-${sha.slice(0, 7)}`);

/** HEAD of the checkout at `dir`, or undefined when there is none. */
export const mirrorHead = (dir: string): string | undefined => {
  if (!existsSync(dir)) {
    return undefined;
  }
  const probe = run(["git", "rev-parse", "HEAD"], dir);
  return probe.code === 0 ? probe.stdout.trim() : undefined;
};

/**
 * Clones the pinned commit into its own folder. A checkout already at the pin is kept as is (no network).
 * A folder at the wrong commit is renamed aside, never deleted: a running session may still read it.
 */
export const ensureMirror = (
  root: string,
  name: string,
  pin: Mirror,
  remote: string
): string => {
  const dir = mirrorDir(root, name, pin.sha);
  if (mirrorHead(dir) === pin.sha) {
    return dir;
  }
  mkdirSync(root, { recursive: true });
  const staging = mkdtempSync(nodePath.join(root, `.${name}-clone-`));
  try {
    mustRun(["git", "clone", "--quiet", remote, staging]);
    mustRun(["git", "checkout", "--quiet", pin.sha], staging);
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    throw error;
  }
  if (existsSync(dir)) {
    renameSync(dir, `${dir}.replaced-${Date.now()}`);
  }
  renameSync(staging, dir);
  return dir;
};

/** Skill names the kit owns (`tdd`, `teach` are the mattpocock copies); left out of a mirror copy so they cannot shadow them. */
const KIT_OWNED_SKILLS = new Set(["tdd", "teach"]);

/** The folder `skills.customDirectories` reads for a pin, built by `buildMirrorSkills`. */
export const mirrorSkills = (root: string, name: string, sha: string): string =>
  nodePath.join(root, `${name}-${sha.slice(0, 7)}-skills`);

/** Copies a pin's `skills/` without the kit-owned names: customDirectories load over plugins, so a shadowing name would replace the owner's copy. */
export const buildMirrorSkills = (
  root: string,
  name: string,
  sha: string
): string => {
  const dst = mirrorSkills(root, name, sha);
  if (existsSync(dst)) {
    return dst;
  }
  const src = nodePath.join(mirrorDir(root, name, sha), "skills");
  const staging = `${dst}.building`;
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    if (entry.isDirectory() && !KIT_OWNED_SKILLS.has(entry.name)) {
      cpSync(
        nodePath.join(src, entry.name),
        nodePath.join(staging, entry.name),
        {
          recursive: true,
        }
      );
    }
  }
  renameSync(staging, dst);
  return dst;
};

/** Why a mirror check failed, or what it confirmed, in words the owner can act on. */
export const mirrorDetail = (s: {
  path: string;
  head: string | undefined;
  sha: string;
  skills: string;
  built: boolean;
  listed: boolean;
}): string => {
  if (s.head === undefined) {
    return `${s.path} missing`;
  }
  if (s.head !== s.sha) {
    return `${s.path} at ${s.head.slice(0, 7)} (want ${s.sha.slice(0, 7)})`;
  }
  if (!s.built) {
    return `${s.skills} missing`;
  }
  if (!s.listed) {
    return `skills.customDirectories does not list ${s.skills}`;
  }
  return `${s.path} at ${s.sha.slice(0, 7)}, listed`;
};
/** Names of the pinned skills: the plugin copies plus each mirror's skills folder. */
export const pinnedSkillNames = (root: string): Set<string> =>
  new Set(
    [
      ...pinnedSkillRoots(),
      ...Object.entries(versions.mirrors).map(([name, pin]) =>
        mirrorSkills(root, name, pin.sha)
      ),
    ].flatMap((dir) => loadedSkillDirs(dir).map(([, name]) => name))
  );

const DirList = z.array(z.string());

/** The entries of a `skills.customDirectories` value as `omp config list` prints it (JSON text, or empty). */
export const customDirsOf = (current: string): string[] =>
  DirList.parse(current === "" ? [] : JSON.parse(current));

/**
 * The new `skills.customDirectories` value: the owner's entries kept, older pins of this mirror removed,
 * this pin's skills folder added.
 */
export const withMirror = (
  current: string,
  root: string,
  name: string,
  sha: string
): string => {
  const kitBuilt = new RegExp(`^${name}-[0-9a-f]{7}-skills$`, "u");
  const owner = customDirsOf(current).filter(
    (entry) =>
      !(
        nodePath.dirname(entry) === root &&
        kitBuilt.test(nodePath.basename(entry))
      )
  );
  return JSON.stringify([
    ...new Set([...owner, mirrorSkills(root, name, sha)]),
  ]);
};
