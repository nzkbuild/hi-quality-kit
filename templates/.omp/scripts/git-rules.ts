import { resolve } from "node:path";
import { withoutDataHeredocs } from "./writes";

const LEFTHOOK_OFF = /\bLEFTHOOK\w*=/u;
// A word that runs git, also with a path, a `!` magic, or a Python string prefix glued on in an eval cell.
const GIT_WORD = /^(?:.*[/![]|[bfru]{1,2})?git$/iu;
// Git global options that take the next word as their value.
const GIT_VALUE_OPTION =
  /^(?:-[Cc]|--(?:git-dir|work-tree|namespace|exec-path|config-env|super-prefix|attr-source))$/u;
// Short flags whose value may follow in the same word (`-mwip`), per subcommand.
const SHORT_VALUE = new Map(Object.entries({ commit: "mFcCt", merge: "msXF", push: "o" }));
// A `-c` key that rewrites what a later git word does: an alias, a push refspec, a rebasing pull.
const REWRITING_CONFIG = /^(?:alias\.|remote\..*\.(?:push|mirror)$|(?:pull|branch\..*)\.rebase$)/u;
const PROTECTED = new Set(["main", "staging"]);
const SHELL_TEXT = /[\s;&|]/u;
// A word whose value only the shell knows: a variable, a home folder, a command substitution.
const UNREADABLE = /[$`~]/u;
// One shell token: a quoted or escaped piece of a word, an operator that ends a command, a word break, a bare piece.
const SHELL_TOKEN =
  /'([^']*)'?|"((?:[^"\\]|\\.)*)"?|\\(.?)|([;&|()`\n])|([\s<>])|([^\s'"\\;&|()`<>]+)/gsu;

/**
 * The simple commands of shell text as unquoted argv lists. Operators, parentheses, backticks and newlines end a
 * command; `<` and `>` end a word. A word that still holds shell text (`sh -c '…'`, `eval "…"`, `sh("…")` in an
 * eval cell) is split again.
 */
const parse = (text: string): string[][] => {
  const out: string[][] = [[]];
  let word: string | undefined;
  for (const [, single, double, escaped, operator, space, bare] of text.matchAll(SHELL_TOKEN)) {
    if (escaped === "\n") {
      continue;
    }
    if (operator === undefined && space === undefined) {
      word = (word ?? "") + (single ?? double?.replaceAll(/\\(.)/gsu, "$1") ?? escaped ?? bare);
      continue;
    }
    if (word !== undefined) {
      out.at(-1)?.push(word);
    }
    word = undefined;
    if (operator !== undefined) {
      out.push([]);
    }
  }
  // An unclosed quote reads to the end; that word is split again below like any shell text.
  if (word !== undefined) {
    out.at(-1)?.push(word);
  }
  return out.filter((argv) => argv.length > 0);
};

const commands = (text: string): string[][] => {
  const top = parse(text);
  return [
    ...top,
    ...top
      .flat()
      .filter((part) => SHELL_TEXT.test(part))
      .flatMap((part) => commands(part)),
  ];
};

/** One git run: its subcommand, flags, `-c` keys, and where it runs (`-C` dirs, `--git-dir`, `--work-tree`). */
type GitCall = {
  sub: string;
  args: string[];
  config: string[];
  dirs: string[];
  gitDir: string | undefined;
  workTree: string | undefined;
  unresolved: boolean;
};

type GitOptions = {
  config: string[];
  dirs: string[];
  gitDir: string | undefined;
  workTree: string | undefined;
  at: number;
};

/** The repo or folder a global option names: `-C` dir, `--git-dir` or `--work-tree`. */
const placeOption = (
  option: string,
  value: string,
): { kind: "dir" | "gitDir" | "workTree"; path: string } | undefined => {
  const joined = /^--(git-dir|work-tree)=(.*)$/u.exec(option);
  if (option === "-C") {
    return { kind: "dir", path: value };
  }
  if (option === "--git-dir" || joined?.[1] === "git-dir") {
    return { kind: "gitDir", path: joined?.[2] ?? value };
  }
  if (option === "--work-tree" || joined?.[1] === "work-tree") {
    return { kind: "workTree", path: joined?.[2] ?? value };
  }
  return undefined;
};

/** The global options from `from` on; `at` is the index of the subcommand. */
const gitOptions = (argv: string[], from: number): GitOptions => {
  const config: string[] = [];
  const places: Array<{ kind: "dir" | "gitDir" | "workTree"; path: string }> = [];
  let at = from;
  for (; argv[at]?.startsWith("-") === true; at++) {
    const option = argv[at] ?? "";
    const attached = /^(?:-c|--config-env=)(.+)$/u.exec(option)?.[1];
    const value = attached ?? (GIT_VALUE_OPTION.test(option) ? (argv[++at] ?? "") : "");
    if (attached !== undefined || option === "-c" || option === "--config-env") {
      config.push((value.split("=")[0] ?? "").toLowerCase());
    }
    const place = placeOption(option, value);
    if (place !== undefined) {
      places.push(place);
    }
  }
  const dirs = places.flatMap((place) => (place.kind === "dir" ? [place.path] : []));
  const gitDir = places.findLast((place) => place.kind === "gitDir")?.path;
  const workTree = places.findLast((place) => place.kind === "workTree")?.path;
  return { config, dirs, gitDir, workTree, at };
};

/** The subcommand's flags, one per word; a value flag that ends its word takes the next word whole. */
const gitFlags = (sub: string, words: string[]): string[] => {
  let valueNext = false;
  return words.flatMap((arg) => {
    if (valueNext) {
      valueNext = false;
      return [arg];
    }
    if (!/^-[^-]/u.test(arg)) {
      return [arg];
    }
    const flags: string[] = [];
    for (let index = 1; index < arg.length; index++) {
      const flag = arg.charAt(index);
      flags.push(`-${flag}`);
      if (SHORT_VALUE.get(sub)?.includes(flag) === true) {
        valueNext = index === arg.length - 1;
        break;
      }
    }
    return flags;
  });
};

/** Every git run in the argv (any word named git starts one, past wrappers), its `-c` keys and its flags one per word. */
const gitCalls = (argv: string[]): GitCall[] =>
  argv.flatMap((word, start) => {
    if (!GIT_WORD.test(word)) {
      return [];
    }
    const { config, dirs, gitDir, workTree, at } = gitOptions(argv, start + 1);
    const sub = argv[at];
    if (sub === undefined) {
      return [];
    }
    // A wrapper's directory option (`env -C dir`, `sudo -D dir`, `--chdir`) or a `GIT_DIR`/`GIT_WORK_TREE` word
    // before git hides where it runs; other wrapper options do not move it.
    const unresolved = argv
      .slice(0, start)
      .some((prior) => /^(?:-[CD]|--chdir)/u.test(prior) || /^GIT_(?:DIR|WORK_TREE)=/u.test(prior));
    const args = gitFlags(sub, argv.slice(at + 1));
    return [{ sub, args, config, dirs, gitDir, workTree, unresolved }];
  });

// A long option matches any prefix of at least one letter, as git accepts unambiguous abbreviations.
const hasFlag = (args: string[], name: string): boolean =>
  args.some((arg) => {
    const given = arg.split("=")[0] ?? "";
    return name.startsWith("--") ? given.length > 2 && name.startsWith(given) : arg === name;
  });

const pushRule = (args: string[]): string | undefined => {
  const refs = args.filter((arg) => !arg.startsWith("-"));
  if (
    ["-f", "--force", "--force-with-lease", "--force-if-includes"].some((flag) =>
      hasFlag(args, flag),
    ) ||
    refs.some((ref) => ref.startsWith("+"))
  ) {
    return "force push";
  }
  // `--all` and `--mirror` push every branch, main and staging too.
  return hasFlag(args, "--all") ||
    hasFlag(args, "--mirror") ||
    refs.some((ref) => PROTECTED.has((ref.split(":").at(-1) ?? "").replace(/^refs\/heads\//u, "")))
    ? "push to main or staging"
    : undefined;
};

const gitRule = ({ sub, args, config }: GitCall): string | undefined => {
  if (config.some((key) => REWRITING_CONFIG.test(key))) {
    return "a -c key that rewrites a git command";
  }
  if (
    ["rebase", "filter-branch", "filter-repo"].includes(sub) ||
    (sub === "pull" && (hasFlag(args, "-r") || hasFlag(args, "--rebase")))
  ) {
    return "history rewrite";
  }
  if (sub === "reset" && hasFlag(args, "--hard")) {
    return "reset --hard";
  }
  if (hasFlag(args, "--no-verify") || (sub === "commit" && hasFlag(args, "-n"))) {
    return "hook bypass";
  }
  return sub === "push" ? pushRule(args) : undefined;
};

const switchesToProtected = ({ sub, args }: GitCall): boolean => {
  const target = args.find((arg) => arg === "-" || !arg.startsWith("-")) ?? "";
  return (
    (sub === "checkout" || sub === "switch") &&
    !args.includes("--") &&
    (target === "-" || target.startsWith("@{-") || PROTECTED.has(target))
  );
};

const CONFIG_READ_FLAGS = new Set(
  "--get --get-all --get-regexp --list -l --show-origin --show-scope --local --global --system --worktree".split(
    " ",
  ),
);

/** True for `git config [--get|--list…] <key>`: it names the key to read it, never to set or unset it. */
const readsConfig = (argv: string[]): boolean => {
  const calls = gitCalls(argv);
  return (
    calls.length === 1 &&
    calls.every(
      ({ sub, args, config }) =>
        sub === "config" &&
        config.length === 0 &&
        args.filter((arg) => arg.startsWith("-")).every((arg) => CONFIG_READ_FLAGS.has(arg)) &&
        args.filter((arg) => !arg.startsWith("-")).length <= 1,
    )
  );
};

export type GitRuns = { argvs: string[][]; calls: GitCall[] };

/** The commands of shell text and the git runs among them. */
export const gitRuns = (command: string): GitRuns => {
  const argvs = commands(withoutDataHeredocs(command));
  return { argvs, calls: argvs.flatMap((argv) => gitCalls(argv)) };
};

/** True when the command runs `git push` in any spelling the guard reads. */
export const pushes = (command: string): boolean =>
  gitRuns(command).calls.some((call) => call.sub === "push");

/** The git options that locate the repo a git run uses, or undefined when a word hides them. */
const locate = (base: string | undefined, call: GitCall): string[] | undefined => {
  const words = [...call.dirs, call.gitDir ?? "", call.workTree ?? ""];
  if (base === undefined || call.unresolved || words.some((word) => UNREADABLE.test(word))) {
    return undefined;
  }
  let dir = base;
  for (const next of call.dirs) {
    dir = resolve(dir, next);
  }
  return [
    "-C",
    dir,
    ...(call.gitDir === undefined ? [] : ["--git-dir", resolve(dir, call.gitDir)]),
    ...(call.workTree === undefined ? [] : ["--work-tree", resolve(dir, call.workTree)]),
  ];
};

/** The folder after a `cd`; undefined when it cannot be known (no argument, `-`, options, a variable). */
const cdTarget = (base: string | undefined, argv: string[]): string | undefined => {
  const target = argv[1] === "--" ? argv[2] : argv[1];
  if (base === undefined || target === undefined || target.startsWith("-")) {
    return undefined;
  }
  return UNREADABLE.test(target) ? undefined : resolve(base, target);
};

// Words before the command itself: keywords, grouping, builtin prefixes and `NAME=value` assignments.
// A `then` key would make a Record thenable, so these static words are a Set.
const LEADING = new Set(["then", "do", "else", "{", "}", "!", "builtin", "command"]);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/u;
const GIT_FOLDER_ASSIGNMENT = /^GIT_(?:DIR|WORK_TREE)=/u;
// These run text the guard cannot read, so the folder is unknown after them.
const HIDDEN_RUNS = new Set(["eval", "source", "."]);

const commandWords = (argv: string[]): string[] => {
  const start = argv.findIndex((word) => !LEADING.has(word) && !ASSIGNMENT.test(word));
  return start === -1 ? [] : argv.slice(start);
};

const leavesKnownFolder = (argv: string[], words: string[]): boolean =>
  HIDDEN_RUNS.has(words[0] ?? "") ||
  words[0] === "pushd" ||
  words[0] === "popd" ||
  argv.some((word) => GIT_FOLDER_ASSIGNMENT.test(word));

/**
 * Where each git push runs, in command order: the location its git options name, or undefined when unknown.
 * A `cd` moves the folder for every later command in the text, subshells included (conservative). Shell text
 * inside a word runs in the folder of its word and does not move the folder for later commands.
 */
const pushPlaces = (text: string, session: string | undefined): Array<string[] | undefined> => {
  const top = parse(text);
  const places: Array<string[] | undefined> = [];
  let base = session;
  for (const argv of top) {
    const here = base;
    const words = commandWords(argv);
    for (const part of argv.filter((word) => SHELL_TEXT.test(word))) {
      places.push(...pushPlaces(part, here));
    }
    for (const call of gitCalls(argv)) {
      if (call.sub === "push") {
        places.push(locate(here, call));
      }
    }
    if (words[0] === "cd") {
      base = cdTarget(base, words);
    } else if (leavesKnownFolder(argv, words)) {
      base = undefined;
    }
  }
  return places;
};

/** The branch checked out at a git location (`-C`, `--git-dir`), or undefined when git cannot read it. */
export const headBranch = (location: string[]): string | undefined => {
  const proc = Bun.spawnSync(["git", ...location, "rev-parse", "--abbrev-ref", "HEAD"], {
    stdout: "pipe",
    stderr: "ignore",
  });
  return proc.exitCode === 0 ? proc.stdout.toString().trim() : undefined;
};

/**
 * A blocked git command's rule. `cwd` is the session folder; `branchAt` gives the branch at a git location. Each push
 * is judged where it runs; a push whose place cannot be known is blocked.
 */
export const gitViolation = (
  command: string,
  cwd: string,
  branchAt: (location: string[]) => string | undefined,
): string | undefined => {
  const { argvs, calls } = gitRuns(command);
  if (
    argvs.some((argv) => {
      const line = argv.join(" ");
      return (
        (line.toLowerCase().includes("core.hookspath") && !readsConfig(argv)) ||
        LEFTHOOK_OFF.test(line)
      );
    })
  ) {
    return "hook bypass (core.hooksPath or LEFTHOOK)";
  }
  const rule = calls.map((call) => gitRule(call)).find((found) => found !== undefined);
  if (rule !== undefined || !calls.some((call) => call.sub === "push")) {
    return rule;
  }
  if (calls.some((call) => switchesToProtected(call))) {
    return "switch to main|staging and push in one command";
  }
  const branches = pushPlaces(withoutDataHeredocs(command), cwd).map((place) =>
    place === undefined ? undefined : branchAt(place),
  );
  if (branches.some((branch) => branch === undefined)) {
    return "push from a directory the guard cannot resolve";
  }
  const onProtected = branches.find((branch) => PROTECTED.has(branch ?? ""));
  return onProtected === undefined ? undefined : `push while on ${onProtected}`;
};
