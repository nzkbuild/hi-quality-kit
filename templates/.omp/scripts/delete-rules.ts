import { existsSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import nodePath from "node:path";

const RM_TARGET_FLAGS = /^-[a-zA-Z]*[rR]|^--recursive$/u;

// The kit's own folders (`.omp`, and its hooks, scripts, evidence and agents) of any repo.
const KIT_DIR = /^\.omp(?:$|\/(?:hooks|scripts|evidence|agents)(?:\/|$))/u;

const FIND_TEST = /^(?:-|\(|!)/u;

const swap = (word: string): string => {
  const home = homedir();
  return word.replace(/^~(?=\/|$)/u, home).replace(/^\$HOME\b/u, home);
};

const within = (root: string, target: string): boolean => {
  const rel = nodePath.relative(root, target);
  return !rel.startsWith("..") && !nodePath.isAbsolute(rel);
};

/** The nearest git repo root above a path under the home folder or /srv, never the home folder itself. */
const repoOf = (path: string): string | undefined => {
  const home = homedir();
  if (!within(home, path) && !within("/srv", path)) {
    return undefined;
  }
  for (
    let dir = path;
    dir !== nodePath.dirname(dir) && dir !== home;
    dir = nodePath.dirname(dir)
  ) {
    if (existsSync(nodePath.join(dir, ".git"))) {
      return dir;
    }
  }
  return undefined;
};

/** The repo a target belongs to: the session's, else the other repo it sits in, else the session's (so it is fenced off). */
const fenceOf = (target: string, session: string): string =>
  within(session, target) || target.startsWith(`${tmpdir()}/`)
    ? session
    : (repoOf(target) ?? session);

/** True for a path the delete rules fence off: outside its repo, the home folder, or one a variable may name. */
const unsafeTarget = (word: string, session: string, dir: string): boolean => {
  const swapped = swap(word);
  const target = nodePath.resolve(dir, swapped);
  const outside =
    !within(fenceOf(target, session), target) &&
    !target.startsWith(`${tmpdir()}/`);
  return /[$`]/u.test(swapped) || outside || target === homedir();
};

/** The paths a `find` starts from (the words before its first test); none means the current folder. */
const findStarts = (argv: string[]): string[] | undefined => {
  const at = argv.findIndex(
    (word) => word === "find" || word.endsWith("/find")
  );
  let rest = argv.slice(at + 1);
  // Leading options: -H -L -P -O<n> -D <debugopts>.
  while (/^-(?:[HLP]|O\d?)$/u.test(rest[0] ?? "") || rest[0] === "-D") {
    rest = rest.slice(rest[0] === "-D" ? 2 : 1);
  }
  const end = rest.findIndex((word) => FIND_TEST.test(word));
  return at === -1 ? undefined : rest.slice(0, end === -1 ? rest.length : end);
};

/** The repo root, `.git`, a bare glob, or any path `unsafeTarget` fences off. */
const badOperand = (word: string, session: string, dir: string): boolean => {
  const target = nodePath.resolve(dir, swap(word));
  const inside = nodePath.relative(fenceOf(target, session), target);
  return (
    unsafeTarget(word, session, dir) ||
    ["", ".git", "*", ".*"].includes(inside) ||
    inside.startsWith(".git/") ||
    KIT_DIR.test(inside) ||
    (fenceOf(target, session) !== session && /[*?[{]/u.test(word))
  );
};

/** The word that makes one command a destructive delete, if any. */
const doomedWord = (
  argv: string[],
  session: string,
  dir: string
): string | undefined => {
  const starts = findStarts(argv);
  const badStart = starts?.find(
    (word) =>
      unsafeTarget(word, session, dir) ||
      (fenceOf(nodePath.resolve(dir, swap(word)), session) !== session &&
        badOperand(word, session, dir))
  );
  if (badStart !== undefined && argv.includes("-delete")) {
    return badStart;
  }
  const at = argv.findIndex((word) => word === "rm" || word.endsWith("/rm"));
  const args = at === -1 ? [] : argv.slice(at + 1);
  if (!args.some((word) => RM_TARGET_FLAGS.test(word))) {
    return undefined;
  }
  const operands = args.filter((arg) => !arg.startsWith("-"));
  // `{}` or no operand at all (xargs-fed) is unresolved. Covered: a `find` whose start is outside the repo. Not covered: a start of `.git` or the repo root itself.
  if (
    (operands.length === 0 || operands.includes("{}")) &&
    (starts === undefined || badStart !== undefined)
  ) {
    return badStart ?? "{}";
  }
  return operands.find(
    (word) => word !== "{}" && badOperand(word, session, dir)
  );
};

/**
 * A recursive delete aimed at the repo root, the home folder, `.git`, anything outside the repo, or a variable it
 * cannot resolve. `dir` is where the command runs (after a leading `cd`); a path inside another git repo is judged
 * against that repo: its subfolders may go, its root and `.git` may not.
 */
export const destructiveDelete = (
  argvs: string[][],
  cwd: string,
  dir = cwd
): string | undefined => {
  const session = nodePath.resolve(cwd);
  const where = nodePath.resolve(dir);
  return argvs
    .map((argv) => doomedWord(argv, session, where))
    .find((word) => word !== undefined);
};
