import { runsApprove, SPAWNS } from "./approve-run";
import { commandWords } from "./git-cwd";
import { simples } from "./shell-split";
import { withoutDataHeredocs } from "./writes";

// Commands that run a string handed to them as a command; any other command only receives it as text.
const RUNS_STRINGS =
  /^(?:sh|bash|zsh|dash|eval|env|xargs|nohup|time|timeout|sudo|su|exec|command|nice|ionice|stdbuf|watch|flock|script|setsid|runuser|chroot)(?![\w-])/u;
// Commands that run the command that follows them; the guard judges that command.
const WRAPPERS = new Set([
  "builtin",
  "command",
  "setsid",
  "stdbuf",
  "nohup",
  "exec",
  "env",
  "sudo",
  "time",
  "nice",
  "ionice",
  "timeout",
  "xargs",
]);
// Wrapper options that take their value as the next word.
const VALUE_OPTIONS = {
  exec: new Set(["-a"]),
  stdbuf: new Set(["-i", "-o", "-e"]),
  sudo: new Set(["-u", "-g", "-C", "-h", "-p", "-r", "-t", "-D", "-U"]),
  nice: new Set(["-n"]),
  ionice: new Set(["-c", "-n", "-p", "-P", "-u"]),
  env: new Set(["-u", "-C"]),
  timeout: new Set(["-s", "-k"]),
  xargs: new Set(["-n", "-I", "-L", "-P", "-d", "-s", "-E"]),
} satisfies Record<string, ReadonlySet<string>>;
const SKIPPED_WORD = /^(?:[A-Za-z_]\w*=.*|\d+[smhd]?)$/u;
// A string that starts a command or substitution is never plain text.
const SUBSTITUTION = /\$\(|`/u;
const HAS_SHELL_TEXT = /[\s;&|]/u;
const FIND_EXEC = /^-(?:exec|execdir|ok|okdir)$/u;
const MAX_DEPTH = 16;

// A quoted heredoc inside a word: its body is data, as `git commit -m "$(cat <<'EOF' … EOF)"` writes.
const QUOTED_HEREDOC =
  /(?<open><<-?\s*(?<quote>['"])(?<tag>\w+)\k<quote>[^\n]*)\n[\s\S]*?\n\t*\k<tag>(?=\n|\)|$)/gu;

// A string literal of code (Python, JS, template), triple-quoted ones across lines; an escaped quote stays inside.
const LITERAL =
  /"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`]*`/gu;
const ESCAPES = /\\(?<char>[ntr"'\\])/gu;
const ESCAPED = new Map([
  ["n", "\n"],
  ["t", "\t"],
  ["r", "\r"],
]);

/** The text inside each string literal of code, its escapes (`\n`, `\t`, `\"`, `\'`, `\\`) decoded. */
export const literals = (code: string): string[] =>
  (code.match(LITERAL) ?? []).map((literal) =>
    (/^(?:"""|''')/u.test(literal)
      ? literal.slice(3, -3)
      : literal.slice(1, -1)
    ).replaceAll(ESCAPES, (_all, char: string) => ESCAPED.get(char) ?? char)
  );

/** A word as shell text that parses back to the word. */
const quoteWord = (word: string): string =>
  `'${word.replaceAll("'", String.raw`'\''`)}'`;

const base = (word: string | undefined): string =>
  (word ?? "").split("/").at(-1) ?? "";

/** Index of the command word of an argv: past keywords, assignments and wrapper commands with their options. */
const commandAt = (argv: string[]): number => {
  let at = argv.length - commandWords(argv).length;
  while (WRAPPERS.has(base(argv[at]))) {
    const wrapper = base(argv[at]);
    const values: ReadonlySet<string> =
      Object.entries(VALUE_OPTIONS).find(([name]) => name === wrapper)?.[1] ??
      new Set<string>();
    at += 1;
    while (
      at < argv.length &&
      (argv[at]?.startsWith("-") === true || SKIPPED_WORD.test(argv[at] ?? ""))
    ) {
      at += values.has(argv[at] ?? "") ? 2 : 1;
    }
  }
  return at;
};

const COMMIT_TEXT = /^(?:-[A-Za-z]*m|--message|-F|--file)$/u;
const COMMIT_JOINED = /^(?:-(?!-)[A-Za-z]*m.|--message=|--file=)/u;
const GH_TEXT = /^(?:--title|-t|--body|-b)$/u;
const GH_JOINED = /^(?:--title=|--body=)/u;

/** Indexes of the words that only carry text: a commit message, a `gh` title or body, an unpiped echo's arguments. */
const textWords = (
  argv: string[],
  at: number,
  piped: boolean,
  lenient: boolean
): Set<number> => {
  const head = base(argv[at]);
  const rest = argv.slice(at + 1);
  const out = new Set<number>();
  const flagged = (flag: RegExp, joined: RegExp): void => {
    for (const [index, word] of argv.entries()) {
      if (index > at && flag.test(word)) {
        out.add(index + 1);
      } else if (index > at && joined.test(word)) {
        out.add(index);
      }
    }
  };
  if (
    head === "git" &&
    rest.some((word) => word === "commit" || word === "tag")
  ) {
    flagged(COMMIT_TEXT, COMMIT_JOINED);
  } else if (
    head === "gh" &&
    rest.some((word) => word === "pr" || word === "issue") &&
    rest.some((word) => ["create", "comment", "edit"].includes(word))
  ) {
    flagged(GH_TEXT, GH_JOINED);
  } else if ((head === "echo" || head === "printf") && !piped) {
    for (let index = at + 1; index < argv.length; index += 1) {
      out.add(index);
    }
  } else if (lenient && argv.length > 1 && !RUNS_STRINGS.test(head)) {
    for (let index = at + 1; index < argv.length; index += 1) {
      out.add(index);
    }
  }
  return out;
};

type Mode = { lenient: boolean; depth: number };

const mayRun = (word: string): boolean =>
  HAS_SHELL_TEXT.test(word) || word.includes('"') || word.includes("'");

const runs = (text: string, mode: Mode): string[][] => {
  if (mode.depth > MAX_DEPTH) {
    return [];
  }
  const deeper = { ...mode, depth: mode.depth + 1 };
  /** The argvs a `find -exec cmd … ;` runs. */
  const findExecs = (argv: string[]): string[][] => {
    const found: string[][] = [];
    for (const [place, word] of argv.entries()) {
      if (FIND_EXEC.test(word)) {
        const rest = argv.slice(place + 1);
        const end = rest.findIndex((one) => one === ";" || one === "+");
        const command = rest.slice(0, end === -1 ? rest.length : end);
        found.push(
          ...runs(command.map((one) => quoteWord(one)).join(" "), deeper)
        );
      }
    }
    return found;
  };
  /** The argvs inside one word: its shell text, and the string literals of code it holds. */
  const insideWord = (word: string): string[][] => {
    const found = runs(word.replaceAll(QUOTED_HEREDOC, "$<open>"), deeper);
    for (const inner of literals(word)) {
      if (!HAS_SHELL_TEXT.test(inner)) {
        found.push([inner]);
      }
      found.push(...runs(inner, deeper));
    }
    return found;
  };
  const chain = simples(text);
  const out: string[][] = [];
  for (const [index, { argv }] of chain.entries()) {
    const at = commandAt(argv);
    const piped = ["|", "|&"].includes(chain[index + 1]?.joiner ?? "");
    const texts = textWords(argv, at, piped, mode.lenient);
    // echo/printf output is data: only its command word stays listed.
    const echo = ["echo", "printf"].includes(base(argv[at])) && !piped;
    out.push(echo ? [argv[at] ?? ""] : argv.slice(at));
    if (base(argv[at]) === "find") {
      out.push(...findExecs(argv));
    }
    // Any other string may run (`sh -c`, `tmux new '…'`, `trap '…'`, `ssh host '…'`, `awk 'BEGIN{system(…)}'`).
    for (const [position, word] of argv.entries()) {
      if (mayRun(word) && (!texts.has(position) || SUBSTITUTION.test(word))) {
        out.push(...insideWord(word));
      }
    }
  }
  return out;
};

/**
 * The argvs that really run, from shell text: the commands of the text and of every quoted string or substitution in
 * it (fail closed: any string may be run by the command it is handed to), except the text-only values of
 * `git commit|tag -m/-F`, `gh pr|issue create|comment|edit --title/--body`, and an unpiped `echo`/`printf`. Each argv
 * starts at its command word, past keywords and wrappers (`then`, `builtin`, `setsid`, `env -i`). `lenient` also
 * takes the strings of any plain command as text. Known limit: `echo 'cmd' > f; sh f` hides `cmd`.
 */
export const executed = (text: string, lenient = false): string[][] =>
  runs(withoutDataHeredocs(text), { lenient, depth: 0 });

/**
 * True when an eval cell starts a process and a string it holds runs `approve.ts`: as a whole argument
 * (`["bun", ".omp/scripts/approve.ts"]`) or as a shell command (`sh("bun approve.ts")`). A string that only
 * mentions the file, such as a commit message, does not.
 */
export const evalRunsApprove = (code: string): boolean =>
  SPAWNS.test(code) &&
  literals(code).some(
    (text) =>
      text.includes("approve.ts") &&
      runsApprove([...(/\s/u.test(text) ? [] : [[text]]), ...executed(text)])
  );
