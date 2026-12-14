import { withoutDataHeredocs } from "../../scripts/writes";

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
// One shell token: a quoted or escaped piece of a word, an operator that ends a command, a word break, a bare piece.
const SHELL_TOKEN =
  /'([^']*)'?|"((?:[^"\\]|\\.)*)"?|\\(.?)|([;&|()`\n])|([\s<>])|([^\s'"\\;&|()`<>]+)/gsu;

/**
 * The simple commands of shell text as unquoted argv lists. Operators, parentheses, backticks and newlines end a
 * command; `<` and `>` end a word. A word that still holds shell text (`sh -c '…'`, `eval "…"`, `sh("…")` in an
 * eval cell) is split again.
 */
const commands = (text: string): string[][] => {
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
  const argvs = out.filter((argv) => argv.length > 0);
  const nested = argvs.flat().filter((part) => SHELL_TEXT.test(part));
  return [...argvs, ...nested.flatMap((part) => commands(part))];
};

type GitCall = { sub: string; args: string[]; config: string[] };

/** Every git run in the argv (any word named git starts one, past wrappers), its `-c` keys and its flags one per word. */
const gitCalls = (argv: string[]): GitCall[] =>
  argv.flatMap((word, start) => {
    if (!GIT_WORD.test(word)) {
      return [];
    }
    const config: string[] = [];
    let at = start + 1;
    for (; argv[at]?.startsWith("-") === true; at++) {
      const option = argv[at] ?? "";
      const attached = /^(?:-c|--config-env=)(.+)$/u.exec(option)?.[1];
      const value = attached ?? (GIT_VALUE_OPTION.test(option) ? (argv[++at] ?? "") : "");
      if (attached !== undefined || option === "-c" || option === "--config-env") {
        config.push((value.split("=")[0] ?? "").toLowerCase());
      }
    }
    const sub = argv[at];
    // A value flag that ends its word (`-m`) takes the next word whole: message text is not flags.
    let valueNext = false;
    const args = argv.slice(at + 1).flatMap((arg) => {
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
        if (SHORT_VALUE.get(sub ?? "")?.includes(flag) === true) {
          valueNext = index === arg.length - 1;
          break;
        }
      }
      return flags;
    });
    return sub === undefined ? [] : [{ sub, args, config }];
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

/** A blocked git command's rule; `branch` is the checked-out branch (a push from `main` or `staging` too). */
export const gitViolation = (command: string, branch = ""): string | undefined => {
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
  return PROTECTED.has(branch) ? `push while on ${branch}` : undefined;
};
