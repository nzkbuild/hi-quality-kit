import nodePath from "node:path";

import { withoutDataHeredocs } from "./writes";

const LEFTHOOK_OFF = /\bLEFTHOOK\w*=/u;
// A word that runs git, also with a path, a `!` magic, or a Python string prefix glued on in an eval cell.
const GIT_WORD = /^(?:.*[/![]|[bfru]{1,2})?git$/iu;
// Git global options that take the next word as their value.
const GIT_VALUE_OPTION =
  /^(?:-[Cc]|--(?:git-dir|work-tree|namespace|exec-path|config-env|super-prefix|attr-source))$/u;
// Short flags whose value may follow in the same word (`-mwip`), per subcommand.
const SHORT_VALUE = new Map(
  Object.entries({ commit: "mFcCt", merge: "msXF", push: "o" })
);
// A `-c` key that rewrites what a later git word does: an alias, a push refspec, a rebasing pull.
const REWRITING_CONFIG =
  /^(?:alias\.|remote\..*\.(?:push|mirror)$|(?:pull|branch\..*)\.rebase$)/u;
const PROTECTED = new Set(["main", "staging"]);
const SHELL_TEXT = /[\s;&|]/u;
// A word whose value only the shell knows: a variable, a home folder, a command substitution.
const UNREADABLE = /[$`~]/u;
// One shell token: a quoted or escaped piece of a word, an operator that ends a command, a word break, a bare piece.
const SHELL_TOKEN =
  /'(?<single>[^']*)'?|"(?<double>(?:[^"\\]|\\.)*)"?|\\(?<escaped>.?)|(?<operator>[;&|()`\n])|(?<space>[\s<>])|(?<bare>[^\s'"\\;&|()`<>]+)/gsu;
/**
 * The argv lists of the simple commands in shell text. A word that still holds shell text (`sh -c '…'`, `eval "…"`)
 * is split again by `commands`.
 */
type Simple = { argv: string[]; joiner: string };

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
const simples = (text: string): Simple[] => {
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

const parse = (text: string): string[][] =>
  simples(text).map(({ argv }) => argv);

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
type Place = { kind: "dir" | "gitDir" | "workTree"; path: string };
const placeOption = (option: string, value: string): Place | undefined => {
  const joined = /^--(?<place>git-dir|work-tree)=(?<path>.*)$/u.exec(
    option
  )?.groups;
  if (option === "-C") {
    return { kind: "dir", path: value };
  }
  if (option === "--git-dir" || joined?.["place"] === "git-dir") {
    return { kind: "gitDir", path: joined?.["path"] ?? value };
  }
  if (option === "--work-tree" || joined?.["place"] === "work-tree") {
    return { kind: "workTree", path: joined?.["path"] ?? value };
  }
  return undefined;
};

/** Directory and git-dir places, last one wins for the git dir and work tree. */
const placeFields = (places: Place[]) => ({
  dirs: places.flatMap((place) => (place.kind === "dir" ? [place.path] : [])),
  gitDir: places.findLast((place) => place.kind === "gitDir")?.path,
  workTree: places.findLast((place) => place.kind === "workTree")?.path,
});

/** The global options from `from` on; `at` is the index of the subcommand. */
const gitOptions = (argv: string[], from: number): GitOptions => {
  const config: string[] = [];
  const places: Array<{ kind: "dir" | "gitDir" | "workTree"; path: string }> =
    [];
  let at = from;
  for (; argv[at]?.startsWith("-") === true; at += 1) {
    const option = argv[at] ?? "";
    const attached = /^(?:-c|--config-env=)(?<attached>.+)$/u.exec(option)
      ?.groups?.["attached"];
    const takesValue = attached === undefined && GIT_VALUE_OPTION.test(option);
    if (takesValue) {
      at += 1;
    }
    const value = attached ?? (takesValue ? (argv[at] ?? "") : "");
    if (attached !== undefined || ["-c", "--config-env"].includes(option)) {
      const [key = ""] = value.split("=");
      config.push(key.toLowerCase());
    }
    const place = placeOption(option, value);
    if (place !== undefined) {
      places.push(place);
    }
  }
  return { config, ...placeFields(places), at };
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
    for (let index = 1; index < arg.length; index += 1) {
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

// A command that runs its arguments in other folders (`xargs`, `sh -c`, `find -execdir`, `submodule foreach`) hides
// where a nested git run goes, so such a run is unresolved.
const RUNNERS = new Set([
  "xargs",
  "parallel",
  "watch",
  "sh",
  "bash",
  "zsh",
  "dash",
  "ksh",
  "eval",
]);
const EXEC_OPTION = /^-(?:exec|execdir|ok|okdir)$/u;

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
      .some(
        (prior) =>
          /^(?:-[CD]|--chdir)/u.test(prior) ||
          /^GIT_(?:DIR|WORK_TREE)=/u.test(prior) ||
          GIT_WORD.test(prior) ||
          EXEC_OPTION.test(prior) ||
          RUNNERS.has(prior)
      );
    const args = gitFlags(sub, argv.slice(at + 1));
    return [{ sub, args, config, dirs, gitDir, workTree, unresolved }];
  });

// A long option matches any prefix of at least one letter, as git accepts unambiguous abbreviations.
const hasFlag = (args: string[], name: string): boolean =>
  args.some((arg) => {
    const given = arg.split("=")[0] ?? "";
    return name.startsWith("--")
      ? given.length > 2 && name.startsWith(given)
      : arg === name;
  });

const pushRule = (args: string[]): string | undefined => {
  const refs = args.filter((arg) => !arg.startsWith("-"));
  if (
    ["-f", "--force", "--force-with-lease", "--force-if-includes"].some(
      (flag) => hasFlag(args, flag)
    ) ||
    refs.some((ref) => ref.startsWith("+"))
  ) {
    return "force push";
  }
  // `--all` and `--mirror` push every branch, main and staging too.
  return hasFlag(args, "--all") ||
    hasFlag(args, "--mirror") ||
    refs.some((ref) =>
      PROTECTED.has(
        (ref.split(":").at(-1) ?? "").replace(/^refs\/heads\//u, "")
      )
    )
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
  if (
    hasFlag(args, "--no-verify") ||
    (sub === "commit" && hasFlag(args, "-n"))
  ) {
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
    " "
  )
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
        args
          .filter((arg) => arg.startsWith("-"))
          .every((arg) => CONFIG_READ_FLAGS.has(arg)) &&
        args.filter((arg) => !arg.startsWith("-")).length <= 1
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
const locate = (
  base: string | undefined,
  call: GitCall
): string[] | undefined => {
  const words = [...call.dirs, call.gitDir ?? "", call.workTree ?? ""];
  if (
    base === undefined ||
    call.unresolved ||
    words.some((word) => UNREADABLE.test(word))
  ) {
    return undefined;
  }
  let dir = base;
  for (const next of call.dirs) {
    dir = nodePath.resolve(dir, next);
  }
  return [
    "-C",
    dir,
    ...(call.gitDir === undefined
      ? []
      : ["--git-dir", nodePath.resolve(dir, call.gitDir)]),
    ...(call.workTree === undefined
      ? []
      : ["--work-tree", nodePath.resolve(dir, call.workTree)]),
  ];
};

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
const GIT_FOLDER_ASSIGNMENT = /^GIT_(?:DIR|WORK_TREE)=/u;
// Heads that change the folder or run text the guard cannot read.
const MOVERS = new Set(["cd", "pushd", "popd", "eval", "source", "."]);
// A directory option of a wrapper command that is not git (`env -C dir`, `--chdir=dir`).
const WRAPPER_DIR = /^(?:-[CD]|--chdir)/u;

const commandWords = (argv: string[]): string[] => {
  const start = argv.findIndex(
    (word) => !LEADING.has(word) && !ASSIGNMENT.test(word)
  );
  return start === -1 ? [] : argv.slice(start);
};

/** A command joined to the one before only by `&&` or `;`, and not led by a keyword or an assignment. */
const isPlain = ({ argv, joiner }: Simple): boolean => {
  const head = argv[0] ?? "";
  return (
    (joiner === "" || joiner === ";" || joiner === "&&") &&
    !KEYWORDS.has(head) &&
    !ASSIGNMENT.test(head)
  );
};

/** Whether a simple command can move the folder, or run shell text that can. */
const movesFolder = (argv: string[]): boolean => {
  const head = commandWords(argv)[0] ?? "";
  return (
    MOVERS.has(head) ||
    UNREADABLE.test(head) ||
    argv.some((word) => GIT_FOLDER_ASSIGNMENT.test(word)) ||
    (gitCalls(argv).length === 0 && argv.some((word) => WRAPPER_DIR.test(word)))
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
const cdFolder = (chain: Simple[], index: number): string | undefined => {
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
 * Where each git push runs, in command order. A push has a known place only when it sits in a plain top-level chain
 * and every folder move in the text is a literal `cd` in that chain; any other push is undefined (unknown, blocked).
 */
const pushPlaces = (
  text: string,
  session: string | undefined
): Array<string[] | undefined> => {
  const chain = simples(text);
  const all = commands(text);
  const unknown =
    all.filter((argv) => movesFolder(argv)).length !==
    chain.filter((_simple, index) => cdFolder(chain, index) !== undefined)
      .length;
  const total = all
    .flatMap((argv) => gitCalls(argv))
    .filter((call) => call.sub === "push").length;
  const places: Array<string[] | undefined> = [];
  let base = session;
  for (const [index, simple] of chain.entries()) {
    const folder = cdFolder(chain, index);
    if (folder !== undefined && !unknown) {
      base = base === undefined ? undefined : nodePath.resolve(base, folder);
      continue;
    }
    const known = !unknown && isPlain(simple);
    for (const call of gitCalls(simple.argv)) {
      if (call.sub === "push") {
        places.push(known ? locate(base, call) : undefined);
      }
    }
  }
  while (places.length < total) {
    places.push(undefined);
  }
  return places;
};

/** The branch checked out at a git location (`-C`, `--git-dir`), or undefined when git cannot read it. */
export const headBranch = (location: string[]): string | undefined => {
  const proc = Bun.spawnSync(
    ["git", ...location, "rev-parse", "--abbrev-ref", "HEAD"],
    {
      stdout: "pipe",
      stderr: "ignore",
    }
  );
  return proc.exitCode === 0 ? proc.stdout.toString().trim() : undefined;
};

/**
 * A blocked git command's rule. `cwd` is the session folder; `branchAt` gives the branch at a git location. Each push
 * is judged where it runs; a push whose place cannot be known is blocked.
 */
export const gitViolation = (
  command: string,
  cwd: string,
  branchAt: (location: string[]) => string | undefined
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
  const rule = calls
    .map((call) => gitRule(call))
    .find((found) => found !== undefined);
  if (rule !== undefined || !calls.some((call) => call.sub === "push")) {
    return rule;
  }
  if (calls.some((call) => switchesToProtected(call))) {
    return "switch to main|staging and push in one command";
  }
  // The session checkout check origin/main has: a session on a protected branch blocks every push, wherever it runs.
  const session = branchAt(["-C", cwd]);
  if (PROTECTED.has(session ?? "")) {
    return `push while on ${session}`;
  }
  const branches = pushPlaces(withoutDataHeredocs(command), cwd).map((place) =>
    place === undefined ? undefined : branchAt(place)
  );
  if (branches.some((branch) => branch === undefined)) {
    return "push from a directory the guard cannot resolve";
  }
  const onProtected = branches.find((branch) => PROTECTED.has(branch ?? ""));
  return onProtected === undefined ? undefined : `push while on ${onProtected}`;
};
