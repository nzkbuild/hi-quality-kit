import { homedir } from "node:os";
import nodePath from "node:path";

import { UNREADABLE, simples } from "./shell-split";
import type { Simple } from "./shell-split";

// Words that start no command of their own: grouping, builtin prefixes and `then`-style keywords.
// A `then` key would make a Record thenable, so these static words are a Set.
const LEADING = new Set([
  "then",
  "do",
  "else",
  "{",
  "}",
  "!",
  "builtin",
  "command",
]);

// Words that open or close a compound command: a command after one is not in a plain chain.
const KEYWORDS = new Set([
  ...LEADING,
  "if",
  "elif",
  "fi",
  "while",
  "until",
  "for",
  "case",
  "esac",
  "select",
  "function",
  "done",
]);

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/u;

export const commandWords = (argv: string[]): string[] => {
  const start = argv.findIndex(
    (word) => !LEADING.has(word) && !ASSIGNMENT.test(word)
  );
  return start === -1 ? [] : argv.slice(start);
};

/** A command joined to the one before only by `&&` or `;`, and not led by a keyword or an assignment. */
export const isPlain = ({ argv, joiner }: Simple): boolean => {
  const head = argv[0] ?? "";
  return (
    (joiner === "" || joiner === ";" || joiner === "&&") &&
    !KEYWORDS.has(head) &&
    !ASSIGNMENT.test(head)
  );
};

/** The path of a plain `cd <literal path>` (exactly two words), or undefined for any other command. */
const plainCd = (simple: Simple): string | undefined => {
  const [, target] = simple.argv;
  return isPlain(simple) &&
    simple.argv.length === 2 &&
    simple.argv[0] === "cd" &&
    target !== undefined &&
    !target.startsWith("-") &&
    !UNREADABLE.test(target)
    ? target
    : undefined;
};

/**
 * The folder a plain literal `cd` moves to when it always runs and the command after it keeps the chain (`&&` or
 * `;`). A cd after `&&` may be skipped, and one before `|`, `&` or `||` runs elsewhere, so neither is a known move.
 */
export const cdFolder = (
  chain: Simple[],
  index: number
): string | undefined => {
  const simple = chain[index];
  const next = chain[index + 1];
  if (simple === undefined || (simple.joiner !== "" && simple.joiner !== ";")) {
    return undefined;
  }
  if (next !== undefined && next.joiner !== "&&" && next.joiner !== ";") {
    return undefined;
  }
  return plainCd(simple);
};

/**
 * The folder a command's leading chain of literal `cd`s moves to (`cd ~/kit && gh pr create`), `~` expanded as the
 * shell does; the session folder when it has none or a move the guard cannot read.
 */
export const leadingFolder = (text: string, session: string): string => {
  const chain = simples(text);
  let base = session;
  for (const [index, simple] of chain.entries()) {
    const [head, target = ""] = simple.argv;
    const home = /^~(?:\/|$)/u.test(target)
      ? homedir() + target.slice(1)
      : target;
    const next = chain[index + 1];
    if (head !== "cd") {
      return base;
    }
    // Only `&&` stops the next command when the cd fails; `cd -`, `cd "$X"` and the like are unknown moves.
    if (
      !isPlain(simple) ||
      simple.argv.length !== 2 ||
      home.startsWith("-") ||
      UNREADABLE.test(home) ||
      (next !== undefined && next.joiner !== "&&")
    ) {
      return session;
    }
    base = nodePath.resolve(base, home);
  }
  return base;
};
