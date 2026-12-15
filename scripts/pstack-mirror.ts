// A pinned git checkout of a skill repo, kept outside any OMP plugin. OMP reads its `skills/` folder through `skills.customDirectories`.
import { existsSync, mkdirSync, mkdtempSync, renameSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { mustRun, run } from "./lib";

export type Mirror = { repo: string; sha: string };

/** One folder per pin: the first 7 characters of the commit, so a pin change makes a new folder beside the old one. */
export const mirrorDir = (root: string, name: string, sha: string): string =>
  join(root, `${name}-${sha.slice(0, 7)}`);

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
export const ensureMirror = (root: string, name: string, pin: Mirror, remote: string): string => {
  const dir = mirrorDir(root, name, pin.sha);
  if (mirrorHead(dir) === pin.sha) {
    return dir;
  }
  mkdirSync(root, { recursive: true });
  const staging = mkdtempSync(join(root, `.${name}-clone-`));
  mustRun(["git", "clone", "--quiet", remote, staging]);
  mustRun(["git", "checkout", "--quiet", pin.sha], staging);
  if (existsSync(dir)) {
    renameSync(dir, `${dir}.replaced-${Date.now()}`);
  }
  renameSync(staging, dir);
  return dir;
};

/** The skills folder of a pin, the entry `skills.customDirectories` needs. */
export const mirrorSkills = (root: string, name: string, sha: string): string =>
  join(mirrorDir(root, name, sha), "skills");

const DirList = z.array(z.string());

/** The entries of a `skills.customDirectories` value as `omp config list` prints it (JSON text, or empty). */
export const customDirsOf = (current: string): string[] =>
  DirList.parse(current === "" ? [] : JSON.parse(current));

/**
 * The new `skills.customDirectories` value: the owner's entries kept, older pins of this mirror removed,
 * this pin's skills folder added.
 */
export const withMirror = (current: string, root: string, name: string, sha: string): string => {
  const stale = join(root, `${name}-`);
  const owner = customDirsOf(current).filter((entry) => !entry.startsWith(stale));
  return JSON.stringify([...new Set([...owner, mirrorSkills(root, name, sha)])]);
};
