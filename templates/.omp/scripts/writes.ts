import { statSync } from "node:fs";
import { homedir } from "node:os";
import { relative, resolve } from "node:path";
import { CODE_FILE } from "./gates";

/**
 * The string fields of a tool call. Fields nested in arrays of objects (`edits[].diff`, `edits[].new_string`,
 * `ops[].out`) are lifted to string lists under their own name, so patch-mode and ast_edit bodies are seen.
 */
export type ToolInput = Record<string, string | string[]>;

/** Tools that write files through their input (the guard reads their paths and added text). */
export const EDIT_TOOLS: ReadonlySet<string> = new Set(["edit", "write", "ast_edit"]);

const REDIRECT = /(?:^|[^\d&>=-])>>?\s*(["']?)([^\s"'`;&|<>()]+)\1/gu;
const TEE = /\btee\s+(?:-a\s+)?(["']?)([^\s"'`;&|<>()]+)\1/gu;
const IN_PLACE = /\b(?:sed|perl)\s[^|;&]*-\w*i\b/u;
const PKG_EDIT = /\b(npm|bun\s+pm)\s+pkg\s+(set|delete)\b/u;
/** Moves, copies, deletes and package edits: every path such a command names counts as written. */
const FILE_MOVE = new RegExp(
  String.raw`\b(mv|cp|rm|ln|truncate|dd|install|touch|mkdir|rsync)\s|\bgit\s+(checkout|restore|stash|mv|rm)\b|${PKG_EDIT.source}`,
  "u",
);
/** Commands that copy or move sources into a destination (see `copyOf`); group 1 is the command. */
const COPY = /\b(cp|mv|install|rsync|ln|dd)\s/u;
/** `-t DIR`, `-tDIR` and bundles such as `-rt DIR` (getopt: the rest of the bundle after `t` is the value), or `--target-directory`. */
const TARGET_DIR =
  /(?:^|\s)(?:-[A-Za-z]*t(?:(?<inline>[^\s"']+)|\s+(["']?)(?<next>[^\s"'-][^\s"']*)\2)|--target-directory[=\s]+(["']?)(?<long>[^\s"']+)\4)/u;
/** File APIs: they write content the edit tools never see. */
const FILE_API = /\bwriteFile|\bappendFile|\bBun\.write\b|\bopen\([^)]*["'][wa]/u;
/** Patches and AST rewrites carry their text outside the command's paths, so each counts as an unseen write. */
const REWRITE =
  /(?:^|[;&|(]\s*)patch\s|\bgit\s+apply\b|\b(?:sg|ast-grep)\b[^\n|;&]*\s(?:-r|--rewrite)\b|\bawk\s[^|;&]*-i\s*inplace\b/mu;
/** File writes an eval cell makes beyond `FILE_API`: prelude `write()`, pathlib, shutil and os moves, editing tool calls. */
const EVAL_WRITE = new RegExp(
  String.raw`${FILE_API.source}|\b(?:write|write_text|write_bytes|copyFile(?:Sync)?|cpSync|renameSync|rmSync|unlinkSync)\s*\(|\bopen\([^)]*["'][x+]|\btool\.(?:edit|write|ast_edit)\b|\bshutil\.|\bos\.(?:remove|rename|replace|unlink)\b`,
  "u",
);
/** `cd <dir>` moves the segments after it; a bare `cd` or `cd -` is not followed. */
const CD = /^\s*cd\s+(["']?)([^\s"';&|]+)\1\s*$/u;
const TOKEN_SPLIT = /[\s'"`;|&<>()=,]+/u;

export const toolInput = (raw: unknown): ToolInput => {
  const out = new Map<string, string | string[]>();
  const push = (key: string, value: string): void => {
    out.set(key, [...[out.get(key) ?? []].flat(), value]);
  };
  for (const [key, value] of Object.entries(typeof raw === "object" && raw !== null ? raw : {})) {
    if (typeof value === "string") {
      out.set(key, value);
    }
    for (const item of Array.isArray(value) ? (value as unknown[]) : []) {
      if (typeof item === "string") {
        push(key, item);
      }
      for (const [field, text] of Object.entries(
        typeof item === "object" && item !== null ? item : {},
      )) {
        if (typeof text === "string") {
          push(field, text);
        }
      }
    }
  }
  return Object.fromEntries(out);
};

export const strings = (input: ToolInput, keys: string[]): string[] =>
  keys.flatMap((key) => [input[key] ?? []].flat());

/** Repo-relative `/` path, or undefined for internal URLs and paths outside the repo. */
export const repoPath = (file: string, cwd: string): string | undefined => {
  const rel = relative(cwd, resolve(cwd, file)).split("\\").join("/");
  return file.includes("://") || rel.startsWith("..") ? undefined : rel;
};

/** Repo-relative paths an edit writes; internal URLs and paths outside the repo are another repo's gates. */
export const touchedPaths = (input: ToolInput, cwd: string): string[] => {
  const found = new Set(strings(input, ["path", "file_path", "paths", "rename"]));
  for (const text of strings(input, ["input"])) {
    for (const match of text.matchAll(
      /^(?:\[([^\]#]+)#[0-9A-F]{4}\]|\*\*\* (?:Add|Update|Delete) File: (.+))$/gmu,
    )) {
      found.add(match[1] ?? match[2] ?? "");
    }
  }
  found.delete("");
  return [...found].flatMap((file) => repoPath(file, cwd) ?? []);
};

const home = (token: string): string => token.replace(/^~(?=\/|$)/u, homedir());

/** Each `&&`, `||`, `;` or newline segment of a command with the directory it runs in. */
const segments = (command: string, cwd: string): Array<{ text: string; dir: string }> => {
  let dir = cwd;
  return command.split(/&&|\|\||;|\n/u).map((text) => {
    const target = CD.exec(text)?.[2];
    if (target !== undefined && target !== "-") {
      dir = resolve(dir, home(target));
    }
    return { text, dir };
  });
};

/** A token of a segment run in `dir` as a repo-relative path; URLs and paths outside the repo are undefined. */
const segmentPath = (token: string, dir: string, cwd: string): string | undefined =>
  token === "" || token.includes("://") ? undefined : repoPath(resolve(dir, home(token)), cwd);

/** Repo-relative paths a bash command names, each resolved against the directory its segment runs in. */
export const bashPaths = (command: string, cwd: string): string[] =>
  segments(command, cwd).flatMap(({ text, dir }) =>
    text.split(TOKEN_SPLIT).flatMap((token) => segmentPath(token, dir, cwd) ?? []),
  );

/** Repo paths one segment fills by content: redirect and `tee` targets, every path of an in-place edit. */
const contentTargets = (text: string, dir: string, cwd: string): string[] =>
  (IN_PLACE.test(text)
    ? text.split(TOKEN_SPLIT)
    : [...text.matchAll(REDIRECT), ...text.matchAll(TEE)].map((match) => match[2] ?? "")
  ).flatMap((token) => segmentPath(token, dir, cwd) ?? []);

/** A segment's arguments: its words after the command, without flags, file descriptors or devices. */
const argumentsOf = (text: string): string[] =>
  text
    .split(TOKEN_SPLIT)
    .filter(
      (word) =>
        word !== "" && !word.startsWith("-") && !word.startsWith("/dev/") && !/^\d+$/u.test(word),
    )
    .slice(1);

/** Repo paths one segment names: `package.json` for a package edit, every argument of a file operation, else its content targets. */
const segmentWrites = (text: string, dir: string, cwd: string): string[] => {
  if (PKG_EDIT.test(text)) {
    return ["package.json"];
  }
  return [FILE_MOVE, FILE_API, REWRITE].some((pattern) => pattern.test(text))
    ? argumentsOf(text).flatMap((word) => segmentPath(word, dir, cwd) ?? [])
    : contentTargets(text, dir, cwd);
};

/** Repo paths a bash command writes, segment by segment. */
export const writtenPaths = (command: string, cwd: string): string[] =>
  segments(command, cwd).flatMap(({ text, dir }) => segmentWrites(text, dir, cwd));

/** Code and Markdown: the files whose text the guard's suppression, comment and hedge rules read in an edit. */
const checkedText = (file: string): boolean => CODE_FILE.test(file) || file.endsWith(".md");

/** A source that brings in only text no guard rule reads: an existing regular file that is not code or Markdown. */
const plainFile = (word: string, dir: string): boolean => {
  if (checkedText(word)) {
    return false;
  }
  try {
    return statSync(resolve(dir, home(word)), { throwIfNoEntry: false })?.isFile() === true;
  } catch {
    return false;
  }
};

/** A copy's destination and sources as its command states them. */
type Copy = { destination: string; sources: string[] };

/** `dd` names its ends `if=`/`of=`; `cp`, `mv`, `ln` and `install` take `-t` (also bundled) or `--target-directory`; otherwise, and always for `rsync` (whose `-t` keeps times), the last argument. */
const copyOf = (command: string, text: string): Copy => {
  if (command === "dd") {
    const words = text.split(TOKEN_SPLIT);
    const after = (key: string): string | undefined => {
      const at = words.indexOf(key);
      return at === -1 ? undefined : words[at + 1];
    };
    return { destination: after("of") ?? "", sources: [after("if") ?? "/dev/stdin"] };
  }
  const words = argumentsOf(text);
  const found = command === "rsync" ? undefined : TARGET_DIR.exec(text)?.groups;
  const target = found?.["inline"] ?? found?.["next"] ?? found?.["long"];
  const destination = target ?? words.at(-1) ?? "";
  return { destination, sources: words.filter((word) => word !== destination) };
};

/** The repo destination of a copy or move with a source outside the repo, unless every such source is a plain file going to a plain file. */
const copyIn = (text: string, dir: string, cwd: string): string | undefined => {
  const command = COPY.exec(text)?.[1];
  if (command === undefined) {
    return undefined;
  }
  const { destination: word, sources } = copyOf(command, text);
  const destination = segmentPath(word, dir, cwd);
  const outside = sources.filter(
    (source) => source.includes("$") || segmentPath(source, dir, cwd) === undefined,
  );
  const plain =
    !checkedText(destination ?? "") && outside.every((source) => plainFile(source, dir));
  return destination === undefined || outside.length === 0 || plain ? undefined : destination;
};

/** The first file a command fills with text the edit tools never saw (redirects, `tee`, in-place edits, file APIs, copies in from outside the repo), or `a patch or rewrite`. */
export const unseenWrite = (command: string, cwd: string): string | undefined => {
  if (REWRITE.test(command)) {
    return "a patch or rewrite";
  }
  return segments(command, cwd)
    .map(({ text, dir }) => {
      const filled = FILE_API.test(text)
        ? text.split(TOKEN_SPLIT).flatMap((token) => segmentPath(token, dir, cwd) ?? [])
        : contentTargets(text, dir, cwd);
      return filled.find((file) => checkedText(file)) ?? copyIn(text, dir, cwd);
    })
    .find((file) => file !== undefined);
};

/** The text of a tool call that is not an edit (a bash command or an eval cell) and the repo paths it writes. */
export type ToolWrite = { text: string; written: string[] };

/** What a tool call writes: edit tools by their input, bash segment by segment, eval by every path a file writer call names. */
export const writtenBy = (toolName: string, input: ToolInput, cwd: string): ToolWrite => {
  if (EDIT_TOOLS.has(toolName)) {
    return { text: "", written: touchedPaths(input, cwd) };
  }
  const [text = ""] = strings(input, [toolName === "eval" ? "code" : "command"]);
  if (toolName === "eval") {
    const shell = writtenPaths(text, cwd);
    const written = EVAL_WRITE.test(text) ? [...bashPaths(text, cwd), ...shell] : shell;
    return { text, written: [...new Set(written)] };
  }
  return { text, written: toolName === "bash" ? writtenPaths(text, cwd) : [] };
};

/** The first checked-text file an eval cell writes outside the edit tools: its shell text, or any path (from `written`) a file writer call names. */
export const evalUnseenWrite = (code: string, written: string[], cwd: string): string | undefined =>
  unseenWrite(code, cwd) ??
  (EVAL_WRITE.test(code) ? written.find((file) => checkedText(file)) : undefined);
