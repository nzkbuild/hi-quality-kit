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

/** True when a command names a file outside the repo (devices aside): a copy from there brings in unseen text. */
const namesOutside = (command: string, cwd: string): boolean =>
  segments(command, cwd).some(({ text, dir }) =>
    text
      .split(TOKEN_SPLIT)
      .some(
        (token) =>
          /[/~]/u.test(token) &&
          !token.startsWith("/dev/") &&
          !token.includes("://") &&
          segmentPath(token, dir, cwd) === undefined,
      ),
  );

/** Repo-relative paths a bash command names, each resolved against the directory its segment runs in. */
export const bashPaths = (command: string, cwd: string): string[] => [
  ...(PKG_EDIT.test(command) ? ["package.json"] : []),
  ...segments(command, cwd).flatMap(({ text, dir }) =>
    text.split(TOKEN_SPLIT).flatMap((token) => segmentPath(token, dir, cwd) ?? []),
  ),
];

/** Repo paths whose content a shell command writes (redirect, `tee`, `sed -i`, `perl -i`). */
const contentWrites = (command: string, cwd: string): string[] =>
  segments(command, cwd).flatMap(({ text, dir }) => {
    const targets = IN_PLACE.test(text)
      ? text.split(TOKEN_SPLIT)
      : [...text.matchAll(REDIRECT), ...text.matchAll(TEE)].map((match) => match[2] ?? "");
    return targets.flatMap((token) => segmentPath(token, dir, cwd) ?? []);
  });

/** Repo paths a bash command writes: every named path for file operations, else only content-write targets. */
export const writtenPaths = (command: string, cwd: string): string[] =>
  [FILE_MOVE, FILE_API, REWRITE].some((pattern) => pattern.test(command))
    ? bashPaths(command, cwd)
    : contentWrites(command, cwd);

/** Code and Markdown: the files whose text the guard's suppression, comment and hedge rules read in an edit. */
export const checkedText = (file: string): boolean => CODE_FILE.test(file) || file.endsWith(".md");

/** The first checked-text file a command fills with text the edit tools never saw (redirects, `tee`, in-place edits, file APIs, copies from outside the repo), or `a patch or rewrite`. */
export const unseenWrite = (command: string, cwd: string): string | undefined => {
  if (REWRITE.test(command)) {
    return "a patch or rewrite";
  }
  const unseen = FILE_API.test(command) || (FILE_MOVE.test(command) && namesOutside(command, cwd));
  return [...contentWrites(command, cwd), ...(unseen ? bashPaths(command, cwd) : [])].find((file) =>
    checkedText(file),
  );
};

/** Repo paths an eval cell writes: every path it names when it calls a file writer, plus what its shell text writes. */
const evalPaths = (code: string, cwd: string): string[] => [
  ...(EVAL_WRITE.test(code) ? bashPaths(code, cwd) : []),
  ...writtenPaths(code, cwd),
];

/** The first checked-text file an eval cell writes outside the edit tools: its shell text, or any path a file writer call names. */
export const evalUnseenWrite = (code: string, cwd: string): string | undefined =>
  unseenWrite(code, cwd) ??
  (EVAL_WRITE.test(code) ? bashPaths(code, cwd).find((file) => checkedText(file)) : undefined);

/** Repo paths a tool call writes: edit tools by their input, bash by its command, eval by its cell. */
export const writtenBy = (toolName: string, input: ToolInput, cwd: string): string[] => {
  if (EDIT_TOOLS.has(toolName)) {
    return touchedPaths(input, cwd);
  }
  const [text = ""] = strings(input, [toolName === "eval" ? "code" : "command"]);
  if (toolName === "bash") {
    return writtenPaths(text, cwd);
  }
  return toolName === "eval" ? evalPaths(text, cwd) : [];
};
