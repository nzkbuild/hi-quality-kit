import { commandIndex, runsApprove, SPAWNS } from "./approve-run";
import { parse } from "./shell-split";
import { withoutDataHeredocs } from "./writes";

// Commands that run a string handed to them as a command; any other command only receives it as text.
const RUNS_STRINGS =
  /^(?:sh|bash|zsh|dash|eval|env|xargs|nohup|time|timeout|sudo|su|exec|command|nice|ionice|stdbuf|watch|flock|script|setsid|runuser|chroot)(?![\w-])/u;
// Interpreters whose -c/-e/--eval string is code that can start any process.
const INTERPRETER = /^(?:python[\d.]*|node|bun|deno|perl|ruby)$/u;
const CODE_FLAG = /^(?:-[A-Za-z]*[ce]|--eval)$/u;
const FIND_EXEC = /^-(?:exec|execdir|ok|okdir)$/u;
// A word that starts a command or substitution is never plain text.
const SUBSTITUTION = /\$\(|`/u;
const HAS_SHELL_TEXT = /[\s;&|]/u;

// A string literal of code (Python, JS, template), triple-quoted ones across lines; an escaped quote stays inside.
const LITERAL =
  /"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`]*`/gu;

/** The text inside each string literal of code. */
const literals = (code: string): string[] =>
  (code.match(LITERAL) ?? []).map((literal) =>
    /^(?:"""|''')/u.test(literal) ? literal.slice(3, -3) : literal.slice(1, -1)
  );

// A quoted heredoc inside a word: its body is data, as `git commit -m "$(cat <<'EOF' … EOF)"` writes.
const QUOTED_HEREDOC =
  /(?<open><<-?\s*(?<quote>['"])(?<tag>\w+)\k<quote>[^\n]*)\n[\s\S]*?\n\t*\k<tag>(?=\n|\)|$)/gu;

const headOf = (argv: string[]): string =>
  (argv[commandIndex(argv)] ?? "").split("/").at(-1) ?? "";

/** The argvs a `find` starts with -exec/-execdir/-ok/-okdir, each up to its `;` or `+`. */
const findCommands = (argv: string[]): string[][] => {
  const out: string[][] = [];
  for (const [at, word] of argv.entries()) {
    if (FIND_EXEC.test(word)) {
      const rest = argv.slice(at + 1);
      const end = rest.findIndex((one) => one === ";" || one === "+");
      out.push(end === -1 ? rest : rest.slice(0, end));
    }
  }
  return out;
};

const runs = (text: string): string[][] => {
  const out: string[][] = [];
  for (const argv of parse(text)) {
    out.push(argv);
    const head = headOf(argv);
    const flag = INTERPRETER.test(head)
      ? argv.findIndex((word) => CODE_FLAG.test(word))
      : -1;
    const code = flag === -1 ? undefined : argv[flag + 1];
    const finds = head === "find" ? findCommands(argv) : [];
    out.push(...finds);
    // A plain command receives its quoted strings as text; a shell, wrapper, interpreter or find runs them.
    const plain =
      argv.length > 1 && !RUNS_STRINGS.test(head) && finds.length === 0;
    for (const word of argv.filter((one) => HAS_SHELL_TEXT.test(one))) {
      if (plain && word !== code && !SUBSTITUTION.test(word)) {
        continue;
      }
      out.push(...runs(word.replaceAll(QUOTED_HEREDOC, "$<open>")));
      if (word === code) {
        for (const inner of literals(word)) {
          out.push([inner], ...runs(inner));
        }
      }
    }
  }
  return out;
};

/**
 * The argvs that really run, from shell text: the commands of the text and of the strings a shell, wrapper,
 * interpreter (`python3 -c`) or `find -exec` runs, and of any `$(…)` or backtick substitution. A quoted string a
 * plain command receives as text (`git commit -m "vite --host"`, `gh pr create --body …`) lists nothing, and a
 * command that also runs for real stays. Known limit: `echo 'cmd' | sh` hides `cmd`.
 */
export const executed = (text: string): string[][] =>
  runs(withoutDataHeredocs(text));

/**
 * True when an eval cell starts a process and a string it holds runs `approve.ts`: as a whole argument
 * (`["bun", ".omp/scripts/approve.ts"]`) or as a shell command (`sh("bun approve.ts")`). A string that only
 * mentions the file, such as a commit message, does not.
 */
export const evalRunsApprove = (code: string): boolean =>
  SPAWNS.test(code) &&
  literals(code).some(
    (text) =>
      text.includes("approve.ts") && runsApprove([[text], ...executed(text)])
  );
