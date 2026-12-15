const SHELL_TEXT = /[\s;&|]/u;

// A word whose value only the shell knows: a variable, a home folder, a command substitution.
export const UNREADABLE = /[$`~]/u;

// One shell token: a quoted or escaped piece of a word, an operator that ends a command, a word break, a bare piece.
const SHELL_TOKEN =
  /'(?<single>[^']*)'?|"(?<double>(?:[^"\\]|\\.)*)"?|\\(?<escaped>.?)|(?<operator>[;&|()`\n])|(?<space>[\s<>])|(?<bare>[^\s'"\\;&|()`<>]+)/gsu;

/**
 * The argv lists of the simple commands in shell text. A word that still holds shell text (`sh -c '…'`, `eval "…"`)
 * is split again by `commands`.
 */
export type Simple = { argv: string[]; joiner: string };

/** The text of one shell word token: the quoted, escaped or bare piece that matched. */
const tokenText = (
  single: string | undefined,
  double: string | undefined,
  escaped: string | undefined,
  bare: string | undefined
): string =>
  single ??
  double?.replaceAll(/\\(?<char>.)/gsu, "$<char>") ??
  escaped ??
  bare ??
  "";

/**
 * The simple commands of shell text with the operators written just before each (`&&`, `;`, `|`, `(`, `` ` ``, …).
 * Parentheses, backticks, pipes, background `&`, `||` and newlines all end a command; the joiner keeps them visible.
 */
export const simples = (text: string): Simple[] => {
  const out: Simple[] = [];
  let argv: string[] = [];
  let word: string | undefined;
  let joiner = "";
  let current = "";
  for (const match of text.matchAll(SHELL_TOKEN)) {
    const { single, double, escaped, operator, space, bare } = {
      ...match.groups,
    };
    if (escaped === "\n") {
      continue;
    }
    if (operator === undefined && space === undefined) {
      if (argv.length === 0 && word === undefined) {
        current = joiner;
        joiner = "";
      }
      word = (word ?? "") + tokenText(single, double, escaped, bare);
      continue;
    }
    if (word !== undefined) {
      argv.push(word);
      word = undefined;
    }
    if (operator === undefined) {
      continue;
    }
    if (argv.length > 0) {
      out.push({ argv, joiner: current });
      argv = [];
      joiner = "";
    }
    joiner += operator;
  }
  // An unclosed quote reads to the end; that word is split again by `commands` like any shell text.
  if (word !== undefined) {
    argv.push(word);
  }
  if (argv.length > 0) {
    out.push({ argv, joiner: current });
  }
  return out;
};

export const parse = (text: string): string[][] =>
  simples(text).map(({ argv }) => argv);

export const commands = (text: string): string[][] => {
  const top = parse(text);
  return [
    ...top,
    ...top
      .flat()
      .filter((part) => SHELL_TEXT.test(part))
      .flatMap((part) => commands(part)),
  ];
};
