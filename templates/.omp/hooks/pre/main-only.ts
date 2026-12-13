import { realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { editTargets, strings, tilde } from "../../scripts/writes";
import type { ToolInput } from "../../scripts/writes";

export type Block = { block: true; reason: string };

export const block = (reason: string): Block => ({
  block: true,
  reason: `hi-quality-kit: ${reason}`,
});

const MARKDOWN = /\.mdx?$/u;
// Report and media types: gate scans read json and html.
const EVIDENCE =
  /^evidence(?:\/.+\.(?:md|txt|json|html|png|jpe?g|webm|mp4|zip|log|svg|csv|webp))?$/u;
const UNKNOWN = /[$`*?[]/u;
const WRAPPER = new Set(["env", "sudo", "command", "nice", "timeout"]);

const realPath = (path: string): string => {
  try {
    return realpathSync.native(path);
  } catch {
    const up = dirname(path);
    return up === path ? path : join(realPath(up), basename(path));
  }
};

/** True when the main session may write this absolute path (symlinks resolved). */
const mayWrite = (abs: string, cwd: string): boolean => {
  const real = realPath(abs);
  const rel = relative(realPath(cwd), real);
  if (!rel.startsWith("..") && !isAbsolute(rel)) {
    return MARKDOWN.test(rel) || EVIDENCE.test(rel);
  }
  return MARKDOWN.test(real) || real.startsWith(`${realPath("/tmp")}/`);
};

type Token = { kind: "word" | "redirect" | "end"; value: string };
type Command = { dir: string; words: string[]; redirects: string[] };

const OPERATOR = /^&?>[>|&]?/u;
const HEREDOC = /^<<-?\s*(?:'([^']+)'|"([^"]+)"|\\?(\w+))/u;

/** Index of the end of the heredoc bodies that follow the newline at `at`. */
const skipHeredocs = (text: string, at: number, delimiters: string[]): number => {
  let i = at;
  for (const delimiter of delimiters) {
    const line = delimiter.replaceAll(/\W/gu, String.raw`\$&`);
    const match = new RegExp(String.raw`^[ \t]*${line}[ \t]*$`, "mu").exec(text.slice(i + 1));
    i = match === null ? text.length : i + 1 + match.index + match[0].length;
  }
  return i;
};

/** Quote-aware tokens of a shell text; quoted text and heredoc bodies are data. */
const lex = (text: string): Token[] => {
  const tokens: Token[] = [];
  let word: string | undefined;
  let heredocs: string[] = [];
  const flush = (kind: Token["kind"] = "word", value = word ?? ""): void => {
    if (word !== undefined && kind === "word") {
      tokens.push({ kind, value });
    } else if (kind !== "word") {
      tokens.push({ kind, value });
    }
    word = undefined;
  };
  const add = (piece: string): void => {
    word = (word ?? "") + piece;
  };
  // Each reader returns the index of the last character it used, or undefined when it does not apply.
  const quoted = (i: number, ch: string): number | undefined => {
    if (ch === "\\") {
      add(text[i + 1] ?? "");
      return i + 1;
    }
    if (ch !== "'" && ch !== '"') {
      return undefined;
    }
    const end = text.indexOf(ch, i + 1);
    add(text.slice(i + 1, end === -1 ? undefined : end));
    return end === -1 ? text.length : end;
  };
  const special = (i: number, ch: string): number | undefined => {
    const rest = text.slice(i);
    const op = OPERATOR.exec(rest)?.[0];
    const doc = ch === "<" && !rest.startsWith("<<<") ? HEREDOC.exec(rest) : null;
    if (op !== undefined) {
      word = /^\d+$/u.test(word ?? "x") ? undefined : word;
      flush();
      flush("redirect", op);
      return i + op.length - 1;
    }
    if (doc === null) {
      return undefined;
    }
    flush();
    heredocs.push(doc[1] ?? doc[2] ?? doc[3] ?? "");
    return i + doc[0].length - 1;
  };
  const separator = (i: number, ch: string): number | undefined => {
    if (!/\s/u.test(ch) && !";&|".includes(ch)) {
      return undefined;
    }
    flush();
    if (ch !== " " && ch !== "\t") {
      flush("end", ch);
    }
    if (ch !== "\n") {
      return i;
    }
    const bodies = heredocs;
    heredocs = [];
    return skipHeredocs(text, i, bodies);
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? "";
    const used = quoted(i, ch) ?? special(i, ch) ?? separator(i, ch);
    if (used === undefined) {
      add(ch);
    } else {
      i = used;
    }
  }
  flush();
  return tokens;
};

/** Simple commands with the directory each runs in (`cd` carries forward) and their redirect targets. */
const commands = (text: string, cwd: string): Command[] => {
  const out: Command[] = [];
  let dir = cwd;
  let current: Command = { dir, words: [], redirects: [] };
  let redirecting = false;
  const end = (): void => {
    if (current.words[0] === "cd" && current.words[1] !== undefined) {
      dir = resolve(dir, tilde(current.words[1]));
    }
    out.push(current);
    current = { dir, words: [], redirects: [] };
  };
  for (const { kind, value } of lex(text)) {
    if (kind === "end") {
      end();
    } else if (kind === "redirect") {
      redirecting = true;
    } else {
      (redirecting ? current.redirects : current.words).push(value);
      redirecting = false;
    }
  }
  end();
  return out;
};

const isFlag = (word: string): boolean => word.startsWith("-");

/** Where `cp` and `mv` put each source: a folder gets the source's name inside it. */
const copied = (rest: string[], dir: string): string[] => {
  const plain = rest.filter((word) => !isFlag(word));
  const to = plain.pop();
  if (to === undefined) {
    return [];
  }
  const folder =
    to.endsWith("/") ||
    to === "evidence" ||
    statSync(resolve(dir, tilde(to)), { throwIfNoEntry: false })?.isDirectory() === true;
  return folder ? plain.map((source) => join(to, basename(source))) : [to];
};

// A target no one can read from the command: judged as outside the allowlist.
const UNVERIFIABLE = "*";
// Commands the main session may run; each writes only what its redirects and operands name (judged below).
const READ_ONLY = new Set(
  "gh cat ls grep rg head tail wc find diff jq sort uniq cut tr sed cd pwd echo printf sleep wait true test [ mkdir pidwait which date stat file du tree".split(
    " ",
  ),
);
const SHELL = /^(?:ba|z|da)?sh$/u;
const SHELL_FLAG = /^-[a-z]*c$/u;
const FIND_WRITES = /^-(?:exec|execdir|ok|okdir|delete|fprint0?|fprintf|fls)$/u;
const SED_IN_PLACE = /^(?:-[A-Za-z]*i|--in-place)/u;
// A sed script command that writes or runs: `w file`, `e`, or the `w`/`e` flag of `s///`.
const SED_WRITES = /(?:^|[;{}\n])\s*[we](?:\s|$)|\/[gpIiMm0-9]*[we](?:\s|$|;)/u;
const VERSION_COMMAND = /^(?:bun|node|omp)$/u;
const BUN_SCRIPT = /^(?:\.\/)?(?:\.omp\/)?scripts\/.*\.ts$/u;

/** `/usr/bin/python3.12` reads as `python`. */
const commandName = (word: string): string =>
  basename(word).replace(/[\d.]+$/u, "") || basename(word);

/** Paths a `git` subcommand writes into the work tree: restores, checkouts, stash pops and patch commands. */
const gitTargets = (words: string[]): string[] => {
  // `git -C dir` and `-c k=v` take a value that is not the subcommand
  const rest = words.filter(
    (word, i) => !/^-[Cc]$/u.test(word) && !/^-[Cc]$/u.test(words[i - 1] ?? ""),
  );
  const sub = rest.find((word) => !isFlag(word)) ?? "";
  const after = rest.slice(rest.indexOf(sub) + 1);
  const paths = after.filter((word) => !isFlag(word));
  const dash = after.indexOf("--");
  if (/^(?:apply|am|cherry-pick|checkout-index)$/u.test(sub)) {
    return [UNVERIFIABLE];
  }
  if (sub === "stash") {
    return /^(?:pop|apply|drop)$/u.test(paths[0] ?? "") ? [UNVERIFIABLE] : [];
  }
  if (sub === "merge") {
    return after.includes("--no-commit") ? [UNVERIFIABLE] : [];
  }
  if (sub === "checkout" && !after.some((word) => /^-[bB]$/u.test(word))) {
    return dash === -1 ? paths : after.slice(dash + 1);
  }
  const staged = after.some((word) => /^(?:--staged|-S)$/u.test(word));
  return sub === "restore" && !staged ? paths : [];
};

// Per read command: true when its flags or operands make it write or run code.
const WRITES_OR_RUNS = new Map<string, (rest: string[]) => boolean>([
  ["find", (rest) => rest.some((word) => FIND_WRITES.test(word))],
  ["sed", (rest) => rest.some((word) => SED_IN_PLACE.test(word) || SED_WRITES.test(word))],
  ["rg", (rest) => rest.includes("--pre")],
  ["sort", (rest) => rest.some((word) => /^(?:-[A-Za-z]*o|--output)/u.test(word))],
  ["uniq", (rest) => rest.filter((word) => !isFlag(word)).length > 1],
]);

const bunRunsScript = (plain: string[]): boolean =>
  /^[\w:.-]+$/u.test(plain[0] ?? "") && !/\.[cm]?[jt]sx?$/u.test(plain[0] ?? "");

/** Targets of the `bun` forms main may run: a package script, `test`, a bare `install`, `x oxlint`, a kit script. */
const bunTargets = (rest: string[]): string[] => {
  const [sub = "", second = ""] = rest;
  const args = rest.slice(1);
  const plain = args.filter((word) => !isFlag(word));
  const allowed =
    BUN_SCRIPT.test(sub) ||
    (sub === "run" && bunRunsScript(plain)) ||
    (sub === "test" && !args.some((word) => /^(?:-u|--update-snapshots)$/u.test(word))) ||
    (sub === "install" && plain.length === 0) ||
    (sub === "x" && second === "oxlint" && !args.some((word) => word.startsWith("--fix")));
  return allowed ? [] : [UNVERIFIABLE];
};

/** Files a command writes, or UNVERIFIABLE when main may not run it at all. */
const operandTargets = (name: string, rest: string[], dir: string): string[] => {
  if (name === "") {
    return [];
  }
  if (
    VERSION_COMMAND.test(name) &&
    rest.length === 1 &&
    /^(?:--version|-v)$/u.test(rest[0] ?? "")
  ) {
    return [];
  }
  if (name === "git") {
    return gitTargets(rest);
  }
  if (name === "bun") {
    return bunTargets(rest);
  }
  if (name === "tee" || name === "rm") {
    return rest.filter((word) => !isFlag(word));
  }
  if (name === "cp" || name === "mv") {
    return copied(rest, dir);
  }
  return READ_ONLY.has(name) && WRITES_OR_RUNS.get(name)?.(rest) !== true ? [] : [UNVERIFIABLE];
};

/** Files a command writes: its redirects and operands; an unlisted command is unverifiable; `sh -c` is lexed. */
const shellTargets = ({ dir, words, redirects }: Command): string[] => {
  const args = [...words];
  if (args[0] === "command" && /^-[vV]$/u.test(args[1] ?? "")) {
    return [];
  }
  while (
    args[0] !== undefined &&
    (WRAPPER.has(commandName(args[0])) ||
      /^\w+=/u.test(args[0]) ||
      isFlag(args[0]) ||
      /^\d+[smhd]?$/u.test(args[0]))
  ) {
    args.shift();
  }
  const [first = "", ...rest] = args;
  const name = commandName(first);
  const inner = SHELL.test(name)
    ? (rest[rest.findIndex((word) => SHELL_FLAG.test(word)) + 1] ?? "")
    : "";
  const own =
    SHELL.test(name) && inner !== ""
      ? commands(inner, dir).flatMap((command) => shellTargets(command))
      : operandTargets(name, rest, dir);
  return [...redirects.filter((file) => !/^(?:\d+|-|\/dev\/.*)$/u.test(file)), ...own].map((file) =>
    resolve(dir, tilde(file)),
  );
};

/** Shell text main may run: no command or process substitution, every command allowlisted. */
const shellTargetsOf = (text: string, cwd: string): string[] =>
  /\$\(|`|[<>]\(/u.test(text.replaceAll(/'[^']*'/gu, ""))
    ? [UNVERIFIABLE]
    : commands(text, cwd).flatMap((command) => shellTargets(command));

const READ_TOOLS = new Set(["read", "grep", "find", "glob", "web_search", "lsp", "task", "agent"]);
const SAFE_CALLS = new Set(
  "print read log phase output len str int float list dict set sorted range enumerate min max sum zip bool abs round tuple split join strip lower upper items keys values get append startswith endswith format splitlines count slice map filter push includes stringify parse indexOf".split(
    " ",
  ),
);
const EVAL_ESCAPE =
  /\b(?:import|require|__import__|exec|eval|subprocess|os|Deno|process|Bun|globalThis|getattr)\b/u;
const SH_CALL = /\bsh\s*\(\s*(["'`])((?:\\.|(?!\1)[^\\$])*)\1\s*\)/gu;
const EVAL_CALL_FORMS = /__builtins__|__dict__|\]\s*\(|\)\s*\(|\bsh\b/u;

/** Eval cells main may run: read tools, `task`/`agent`, `sh` with allowlisted commands, and plain data code. */
const evalTargets = (code: string, cwd: string): string[] => {
  const shells = [...code.matchAll(SH_CALL)].map((match) => match[2] ?? "");
  const bare = code.replaceAll(SH_CALL, "").replaceAll(/(["'`])(?:\\.|(?!\1)[^\\])*\1/gu, '""');
  const calls = [...bare.matchAll(/([A-Za-z_][\w.$]*)\s*\(/gu)].map((match) => match[1] ?? "");
  const safe = calls.every((call) => {
    const last = call.split(".").pop() ?? "";
    return call.startsWith("tool.")
      ? READ_TOOLS.has(last)
      : SAFE_CALLS.has(last) || READ_TOOLS.has(call);
  });
  return !safe || EVAL_ESCAPE.test(bare) || EVAL_CALL_FORMS.test(bare)
    ? [UNVERIFIABLE]
    : shells.flatMap((text) => shellTargetsOf(text, cwd));
};

const editPaths = (input: ToolInput, cwd: string): string[] =>
  editTargets(input)
    .filter((file) => !file.includes("://"))
    .map((file) => resolve(cwd, tilde(file)));

/** The main session plans: it writes Markdown, `evidence/` and /tmp; a subagent edits the rest. */
export const mainWriteBlock = (
  toolName: string,
  input: ToolInput,
  cwd: string,
): Block | undefined => {
  const [text = ""] = strings(input, [toolName === "eval" ? "code" : "command"]);
  let targets: string[];
  if (toolName === "bash") {
    targets = shellTargetsOf(text, cwd);
  } else if (toolName === "eval") {
    targets = evalTargets(text, cwd);
  } else {
    targets = editPaths(input, cwd);
  }
  if (!targets.some((file) => UNKNOWN.test(file) || !mayWrite(file, cwd))) {
    return undefined;
  }
  const git = /\bgit\b[^;&|]*\b(?:checkout|stash|restore)\b/u.test(text)
    ? " Use `git switch <branch>` to change branch; a subagent runs checkout of paths, stash pop or restore."
    : "";
  return block(`main session plans and delegates; spawn a task agent to edit.${git}`);
};
