import { realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { editTargets, strings, tilde, writtenBy } from "../../scripts/writes";
import type { ToolInput } from "../../scripts/writes";

export type Block = { block: true; reason: string };

export const block = (reason: string): Block => ({
  block: true,
  reason: `hi-quality-kit: ${reason}`,
});

const MARKDOWN = /\.mdx?$/u;
// Report and media types: gate scans read json and html.
const EVIDENCE = /^evidence(?:\/.+\.(?:md|txt|json|html|png|jpe?g|webm|mp4))?$/u;
const UNKNOWN = /[$`*?[]/u;
const WRAPPER = new Set([
  "sudo",
  "env",
  "nice",
  "time",
  "timeout",
  "nohup",
  "command",
  "exec",
  "xargs",
]);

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
      redirecting = !value.endsWith("&");
    } else {
      (redirecting ? current.redirects : current.words).push(value);
      redirecting = false;
    }
  }
  end();
  return out;
};

// Index of the word a flag at `flag` takes as its value; -1 when there is no such flag.
const valueAt = (flag: number): number => (flag === -1 ? -1 : flag + 1);
const isFlag = (word: string): boolean => word.startsWith("-");
const inPlace = (rest: string[]): boolean =>
  rest.some((word) => word === "--in-place" || /^-[a-zA-Z]*i/u.test(word));

/** Operands an in-place editor writes: every file word but its script (`sd` takes two). */
const editedFiles = (name: string, rest: string[]): string[] => {
  const scriptFlag = rest.findIndex((word) => /^-[a-zA-Z]*[ef]$/u.test(word));
  const plain = rest.filter((word, i) => !isFlag(word) && i !== valueAt(scriptFlag));
  return scriptFlag === -1 ? plain.slice(name === "sd" ? 2 : 1) : plain;
};

/** Where `cp`, `mv`, `install` and `rsync` put each source: a folder gets the source's name inside it. */
const copied = (rest: string[], dir: string): string[] => {
  const flagged = rest.findIndex((word) => /^(?:-t|--target-directory)$/u.test(word));
  const inline = rest.find((word) => word.startsWith("--target-directory="));
  const plain = rest.filter((word, i) => !isFlag(word) && i !== valueAt(flagged));
  const to = inline?.slice(19) ?? (flagged === -1 ? plain.pop() : rest[flagged + 1]);
  if (to === undefined) {
    return [];
  }
  const folder =
    to.endsWith("/") ||
    to === "evidence" ||
    statSync(resolve(dir, tilde(to)), { throwIfNoEntry: false })?.isDirectory() === true;
  return folder ? plain.map((source) => join(to, basename(source))) : [to];
};

/** Files a command writes: its redirects and, by command, its exact write operands. */
const shellTargets = ({ dir, words, redirects }: Command): string[] => {
  const args = [...words];
  while (args[0] !== undefined && (WRAPPER.has(args[0]) || /^\w+=/u.test(args[0]))) {
    args.shift();
  }
  const [name = "", ...rest] = args;
  const out = redirects.filter((file) => !/^(?:\d+|-|\/dev\/.*)$/u.test(file));
  if (name === "tee" || name === "sponge") {
    out.push(...rest.filter((word) => !isFlag(word)));
  } else if (name === "dd") {
    out.push(...rest.filter((word) => word.startsWith("of=")).map((word) => word.slice(3)));
  } else if (name === "sd" || ((name === "sed" || name === "perl") && inPlace(rest))) {
    out.push(...editedFiles(name, rest));
  } else if (["cp", "mv", "install", "rsync"].includes(name)) {
    out.push(...copied(rest, dir));
  }
  return out.map((file) => resolve(dir, tilde(file)));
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
  const shell = toolName === "bash" || toolName === "eval";
  const targets = shell
    ? [
        ...commands(text, cwd).flatMap((command) => shellTargets(command)),
        // an eval cell may write through a file API, which names its paths in code
        ...(toolName === "eval"
          ? writtenBy(toolName, input, cwd).written.map((file) => resolve(cwd, file))
          : []),
      ]
    : editPaths(input, cwd);
  return targets.some((file) => UNKNOWN.test(file) || !mayWrite(file, cwd))
    ? block("main session plans and delegates; spawn a task agent to edit.")
    : undefined;
};
