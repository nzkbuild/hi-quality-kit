import { homedir, tmpdir } from "node:os";
import nodePath from "node:path";

const RM_TARGET_FLAGS = /^-[a-zA-Z]*[rR]|^--recursive$/u;

const FIND_TEST = /^(?:-|\(|!)/u;

/** True for a path the delete rules fence off: outside the repo, the home folder, or one a variable may name. */
const unsafeTarget = (word: string, root: string): boolean => {
  const home = homedir();
  const swapped = word.replace(/^~(?=\/|$)/u, home).replace(/^\$HOME\b/u, home);
  const target = nodePath.resolve(root, swapped);
  const inside = nodePath.relative(root, target);
  const outside =
    (inside.startsWith("..") || nodePath.isAbsolute(inside)) &&
    !target.startsWith(`${tmpdir()}/`);
  return /[$`]/u.test(swapped) || outside || target === home;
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
const badOperand = (word: string, root: string): boolean => {
  const home = homedir();
  const inside = nodePath.relative(
    root,
    nodePath.resolve(
      root,
      word.replace(/^~(?=\/|$)/u, home).replace(/^\$HOME\b/u, home)
    )
  );
  return (
    unsafeTarget(word, root) ||
    ["", ".git", "*", ".*"].includes(inside) ||
    inside.startsWith(".git/")
  );
};

/** The word that makes one command a destructive delete, if any. */
const doomedWord = (argv: string[], root: string): string | undefined => {
  const starts = findStarts(argv);
  const badStart = starts?.find((word) => unsafeTarget(word, root));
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
  return operands.find((word) => word !== "{}" && badOperand(word, root));
};

/** A recursive `rm` aimed at the repo root, the home folder, `.git`, anything outside the repo, or a variable it cannot resolve. */
export const destructiveDelete = (
  argvs: string[][],
  cwd: string
): string | undefined => {
  const root = nodePath.resolve(cwd);
  return argvs
    .map((argv) => doomedWord(argv, root))
    .find((word) => word !== undefined);
};
