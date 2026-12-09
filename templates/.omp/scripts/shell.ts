import { homedir } from "node:os";
import { relative, resolve } from "node:path";
import { CODE_FILE } from "./gates";

/** Redirects (not `2>&1`, `=>`, `->`), `tee`, and in-place `sed`/`perl`: the shell forms that write content. */
const SHELL_CONTENT = /(^|[^\d&>=-])>|\btee\b|\b(sed|perl)\s[^|;&]*-\w*i\b/u;
/** Moves, copies, deletes and package edits: every path such a command names counts as written. */
const FILE_MOVE =
  /\b(mv|cp|rm|ln|truncate|dd|install|touch|mkdir|rsync)\s|\bgit\s+(checkout|restore|stash|mv|rm)\b|\b(npm|bun\s+pm)\s+pkg\s+(set|delete)\b/u;
/** File APIs: they write content the edit tools never see. */
const FILE_API = /\bwriteFile|\bappendFile|\bBun\.write\b|\bopen\([^)]*["'][wa]/u;
/** Patches name their files inside the patch, so every patch counts as a code write. */
const PATCH = /(?:^|[;&|(]\s*)patch\s|\bgit\s+apply\b/mu;
/** File writes an eval cell makes: prelude `write()`, fs and pathlib writers, `open()` for writing, shutil and os moves, editing tool calls. */
const EVAL_WRITE =
  /\b(?:write|writeFile(?:Sync)?|appendFile(?:Sync)?|write_text|write_bytes|copyFile(?:Sync)?|cpSync|renameSync|rmSync|unlinkSync)\s*\(|\bBun\.write\b|\bopen\([^)]*["'][wax+]|\btool\.(?:edit|write|ast_edit)\b|\bshutil\.|\bos\.(?:remove|rename|replace|unlink)\b/u;
/** `cd <dir>` moves the segments after it; a bare `cd` or `cd -` is not followed. */
const CD = /^\s*cd\s+(["']?)([^\s"';&|]+)\1\s*$/u;
const PKG_EDIT = /\b(npm|bun\s+pm)\s+pkg\s+(set|delete)\b/u;
const TOKEN_SPLIT = /[\s'"`;|&<>()=,]+/u;
const REDIRECT_TARGET = /(?:^|[^\d&>=-])>>?\s*(["']?)([^\s"'`;&|<>()]+)\1/gu;
const TEE_TARGET = /\btee\s+(?:-a\s+)?(["']?)([^\s"'`;&|<>()]+)\1/gu;
const IN_PLACE = /\b(?:sed|perl)\s[^|;&]*-\w*i\b/u;

/** Repo-relative `/` path, or undefined for internal URLs and paths outside the repo. */
export const repoPath = (file: string, cwd: string): string | undefined => {
  const rel = relative(cwd, resolve(cwd, file)).split("\\").join("/");
  return file.includes("://") || rel.startsWith("..") ? undefined : rel;
};

export const bashWrites = (command: string): boolean =>
  [SHELL_CONTENT, FILE_MOVE, FILE_API, PATCH].some((pattern) => pattern.test(command));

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
export const contentWrites = (command: string, cwd: string): string[] =>
  segments(command, cwd).flatMap(({ text, dir }) => {
    const targets = IN_PLACE.test(text)
      ? text.split(TOKEN_SPLIT)
      : [...text.matchAll(REDIRECT_TARGET), ...text.matchAll(TEE_TARGET)].map(
          (match) => match[2] ?? "",
        );
    return targets.flatMap((token) => segmentPath(token, dir, cwd) ?? []);
  });

/** Repo paths a bash command writes: every named path for file operations, else only content-write targets. */
export const writtenPaths = (command: string, cwd: string): string[] =>
  [FILE_MOVE, FILE_API, PATCH].some((pattern) => pattern.test(command))
    ? bashPaths(command, cwd)
    : contentWrites(command, cwd);

/** Code and Markdown: the files whose text the guard's suppression, comment and hedge rules read in an edit. */
export const checkedText = (file: string): boolean => CODE_FILE.test(file) || file.endsWith(".md");

/** The first checked-text file a command fills with text the edit tools never saw (redirects, `tee`, in-place edits, file APIs, copies from outside the repo), or `a patch`. */
export const unseenWrite = (command: string, cwd: string): string | undefined => {
  if (PATCH.test(command)) {
    return "a patch";
  }
  const unseen = FILE_API.test(command) || (FILE_MOVE.test(command) && namesOutside(command, cwd));
  return [...contentWrites(command, cwd), ...(unseen ? bashPaths(command, cwd) : [])].find((file) =>
    checkedText(file),
  );
};

/** Repo paths an eval cell writes: every path it names when it calls a file writer, plus what its shell text writes. */
export const evalPaths = (code: string, cwd: string): string[] => [
  ...(EVAL_WRITE.test(code) ? bashPaths(code, cwd) : []),
  ...writtenPaths(code, cwd),
];

/** The first checked-text file an eval cell writes outside the edit tools: its shell text, or any path a file writer call names. */
export const evalUnseenWrite = (code: string, cwd: string): string | undefined =>
  unseenWrite(code, cwd) ??
  (EVAL_WRITE.test(code) ? bashPaths(code, cwd).find((file) => checkedText(file)) : undefined);
