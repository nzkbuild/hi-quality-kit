import { existsSync, lstatSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { CODE_FILE } from "./gates";

/**
 * The string fields of a tool call. Fields nested in arrays of objects (`edits[].diff`, `edits[].new_string`,
 * `ops[].out`) are lifted to string lists under their own name, so patch-mode and ast_edit bodies are seen.
 */
export type ToolInput = Record<string, string | string[]>;

export const EDIT_TOOLS: ReadonlySet<string> = new Set(["edit", "write", "ast_edit"]);

const REDIRECT = /(?:^|[^>=-])(?:&|\d*)>>?\|?\s*(["']?)([^\s"'`;&|<>()]+)\1/gu;
// tee and sponge, at the start of a pipe stage or a group (past a wrapper and its arguments), write every file named.
const TEE =
  /(?:^|[|(&{])\s*(?:(?:sudo|env|xargs|nice|time|timeout|nohup|command|exec|stdbuf)\b[^|;&]*?\s)?(?:tee|sponge)((?:\s+[^\s`;&|<>()]+)+)/gmu;
// A command that restores a whole tree, so a folder it writes may hold any file in it.
const TREE_RESTORE = /\bgit\s+(?:checkout|restore)\b|(?<![\w-])(?:cp|mv|rsync)\s/u;
// An interpreter running code from the command line or a heredoc, which may write any path the command names.
const INTERPRETER =
  /(?:^|[\s;&|(/])(?:python3?|node|bun|deno)\s+(?:[^\n|;&]*\s)?(?:-c|-e|--eval|-|<<-?)(?=[\s'"]|$)/mu;
// Git plumbing that writes the work tree without naming a path (`checkout-index -a`).
const TREE_WRITE = /\bgit\s+checkout-index\b/u;
const WRAPPER = "xargs|env|sudo|time|nohup|nice|timeout|exec|command";
const IN_PLACE = new RegExp(
  String.raw`\b(?:sed|perl)\s(?:[^|;&]*[\s'"])?(?:-(?![IMm])\w*i|--in-place)|\b(?:${WRAPPER})\s[^|;&]*?\b(?:sd|ed)\s|(?:^|[;&|(])\s*(?:sd|ed)\s|(?:^|[;&|(])\s*(?:sh|bash|zsh|dash)\s+-c\s*["']?\s*(?:sd|ed)\s|-exec\s+(?:sd|ed)\s`,
  "mu",
);
const LEADING_WRAPPER = new RegExp(
  String.raw`^(?:(?:${WRAPPER})(?:\s+(?:-\S+|\w+=\S*))*\s+)+`,
  "u",
);
const PKG_EDIT = /\b(npm|bun\s+pm)\s+pkg\s+(set|delete)\b/u;
const PATH_WRITE = new RegExp(
  String.raw`(?<![\w-])(mv|cp|rm|ln|truncate|dd|install|touch|mkdir|rsync)\s|\bgit\s+(checkout|restore|stash|mv|rm|update-index)\b|${PKG_EDIT.source}`,
  "u",
);
// Not after a dash: `grep -ln` names no copy tool.
const COPY = /(?<![\w-])(cp|mv|install|rsync|ln|dd)\s/u;
const EXPANDED = /[$`*?[]/u;
const FLAG_DIR = /(?:^|\s)(?:-[A-Za-z]*?t|--target-directory=)(["']?)([^\s"'-][^\s"']*)\1/gu;
const DD_KEY = /(^|\s)(?:(?:if|of)=|\w+=\S*)/gu;
const FILE_API =
  /\bwriteFile|\bappendFile|\bBun\.write\b|\.write_(?:text|bytes)\(|\bopen\([^)]*["'][wa]/u;
const REWRITE =
  /(?:^|[;&|(]\s*)patch\s|\bgit\s+apply\b|\b(?:sg|ast-grep)\b[^\n|;&]*\s(?:-r|--rewrite)\b|\bawk\s[^|;&]*-i\s*inplace\b/mu;
const WRITES = [PATH_WRITE, FILE_API, REWRITE];
const EVAL_WRITE = new RegExp(
  String.raw`${FILE_API.source}|\b(?:write|write_text|write_bytes|copyFile(?:Sync)?|cpSync|renameSync|rmSync|unlinkSync)\s*\(|\bopen\([^)]*["'][x+]|\btool\.(?:edit|write|ast_edit)\b|\bshutil\.|\bos\.(?:remove|rename|replace|unlink)\b`,
  "u",
);
const CD = /^\s*cd\s+(["']?)([^\s"';&|<>]+)\1\s*$/u;
const TOKEN_SPLIT = /[\s'"`;|&<>()=,]+/u;
const QUOTED_WORD = /(>\s*|--output[= ])?(?:'([^']*)'|"((?:[^"\\]|\\.)*)")/gu;
const SHELL_SYNTAX = /['"\\`(){}]/u;
const PIPE_STAGE = /\|&?|(?<![<>])&(?!>)/u;
const READER =
  /^(?:cd|grep|egrep|fgrep|rg|cat|head|tail|wc|ls|cut|nl|jq|git\s+(?:show|log|diff|status|blame|ls-files|rev-parse|cat-file))(?:\s|$)/u;
const READER_RUNS = /\s--pre\b/u;
const OUTPUT_FLAG = /--output[= ](["']?)([^\s"'`;&|<>()]+)\1/gu;
const HOME_WORD = /'[^']*'|"(?:[^"\\]|\\.)*"|\\.|\$\{HOME\}|\$HOME\b/gu;
const HOME_VALUE = /\\.|\$\{HOME\}|\$HOME\b/gu;
// A plain cat or tee command fed by a quoted heredoc, writing files or stdout with nothing piped after.
const DATA_HEREDOC =
  /(?:^|[;&|])\s*(?:cat|tee)\s([^|;&]*?)<<-?\s*(?:'([^']+)'|"([^"]+)"|\\(\w+))([^|;&]*)$/u;
// A command or process substitution on the opener line may run the body.
const SUBSTITUTION = /[$<>]\(/u;

/**
 * The command without the bodies of data heredocs (`cat > notes.md <<'EOF'`). The command is kept whole when a
 * heredoc never ends (a quoted or commented `<<'EOF'` starts none) or when a file it writes is named again, since
 * any later word may run it (`./p.sh`, `python3 p.py`).
 */
export const withoutDataHeredocs = (command: string): string => {
  let end: string | undefined;
  const files: string[] = [];
  const text = command
    .split("\n")
    .filter((line) => {
      if (end !== undefined) {
        end = line.replace(/^\t+/u, "") === end ? undefined : end;
        return false;
      }
      const open = SUBSTITUTION.test(line) ? null : DATA_HEREDOC.exec(line);
      end = open === null ? undefined : (open[2] ?? open[3] ?? open[4]);
      for (const word of `${open?.[1] ?? ""} ${open?.[5] ?? ""}`.split(/[\s<>]+/u)) {
        const file = basename(word.replaceAll(/["']/gu, ""));
        if (file !== "" && !word.startsWith("-")) {
          files.push(file);
        }
      }
      return true;
    })
    .join("\n");
  const reused = files.some((file) => text.split(file).length > 2);
  return end !== undefined || reused ? command : text;
};

export const toolInput = (raw: unknown): ToolInput => {
  const out = new Map<string, string | string[]>();
  const push = (key: string, value: string): void => {
    out.set(key, [...[out.get(key) ?? []].flat(), value]);
  };
  for (const [key, value] of Object.entries(typeof raw === "object" && raw !== null ? raw : {})) {
    if (typeof value === "string" || typeof value === "boolean") {
      out.set(key, String(value));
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

export const tilde = (path: string): string => path.replace(/^~(?=\/|$)/u, homedir());

/** Repo-relative `/` path, or undefined for internal URLs and paths outside the repo. */
export const repoPath = (file: string, cwd: string): string | undefined => {
  const rel = relative(cwd, resolve(cwd, tilde(file)))
    .split("\\")
    .join("/");
  return file.includes("://") || rel.startsWith("..") ? undefined : rel;
};

/** The path of an `@@:open` header: JSON-quoted or bare, without a trailing ` all`. */
const openPath = (header: string): string => {
  const raw = header.trim().replace(/\s+all$/iu, "");
  try {
    return raw.startsWith('"') ? String(JSON.parse(raw)) : raw;
  } catch {
    return raw;
  }
};

/** Every path an edit names, as written: its path keys and each patch header. */
export const editTargets = (input: ToolInput): string[] => {
  const found = new Set(strings(input, ["path", "file_path", "paths", "rename"]));
  for (const text of strings(input, ["input"])) {
    for (const match of text.matchAll(
      /^(?:\[([^\]#]+)#[0-9A-F]{4}\]|\*\*\* (?:Add|Update|Delete) File: (.+)|@@:open (.+))$/gmu,
    )) {
      found.add(match[1] ?? match[2] ?? openPath(match[3] ?? ""));
    }
  }
  found.delete("");
  return [...found];
};

/** Repo-relative paths an edit writes; internal URLs and paths outside the repo are dropped. */
export const touchedPaths = (input: ToolInput, cwd: string): string[] =>
  editTargets(input).flatMap((file) => repoPath(file, cwd) ?? []);

type Segment = { text: string; dir: string; reader: string | undefined };

const readerText = (text: string): string | undefined => {
  let expands = text.includes("$'");
  const bare = text.replaceAll(
    QUOTED_WORD,
    (_word, redirect?: string, single?: string, double?: string) => {
      expands ||= /[$`\\]/u.test(double ?? "");
      return redirect === undefined ? " Q " : `${redirect}${single ?? double ?? ""}`;
    },
  );
  const reads = bare.split(PIPE_STAGE).every((stage) => {
    const command = stage.trim().replace(LEADING_WRAPPER, "");
    const wrapped = command !== stage.trim();
    return (
      READER.test(command) &&
      !READER_RUNS.test(stage) &&
      !(wrapped && [...WRITES, IN_PLACE].some((write) => write.test(stage)))
    );
  });
  return reads && !expands && !SHELL_SYNTAX.test(bare) ? bare : undefined;
};

const segments = (command: string, cwd: string): Segment[] => {
  const expanded = withoutDataHeredocs(command).replaceAll(HOME_WORD, (word) =>
    word.startsWith("'")
      ? word
      : word.replaceAll(HOME_VALUE, (value) => (value.startsWith("\\") ? value : homedir())),
  );
  let dir = cwd;
  const parts = expanded.split(/&&|\|\||;|\n/u).map((text) => {
    const target = CD.exec(text)?.[2];
    if (target !== undefined && target !== "-") {
      dir = resolve(dir, tilde(target));
    }
    return { text, dir };
  });
  const readers = parts.map(({ text }) => (text.trim() === "" ? "" : readerText(text)));
  const allRead = readers.every((reader) => reader !== undefined);
  return parts.map(({ text, dir: at }, index) => ({
    text,
    dir: at,
    reader: allRead ? readers[index] : undefined,
  }));
};

const TEST_RUNNER =
  /^(?:(?:uv|poetry|pipenv)\s+run\s+|python3?\s+-m\s+|(?:bunx|npx|pnpx)\s+|bun\s+x\s+)?(?:pytest|vitest|jest)\b|^(?:bun|npm|pnpm|yarn)\s+(?:run\s+)?(?:test|coverage)\b/u;

const LEADING_CD = /^\s*cd\s+(["']?)[^\s"';&|<>]+\1\s*&&/u;

/** True when the command, past any leading `cd … &&`, starts a test runner, not when it only names one. */
export const runsTests = (command: string): boolean => {
  let rest = command;
  while (LEADING_CD.test(rest)) {
    rest = rest.replace(LEADING_CD, "");
  }
  return TEST_RUNNER.test(rest.trim());
};

const segmentPath = (token: string, dir: string, cwd: string): string | undefined =>
  token === "" || token.includes("://") ? undefined : repoPath(resolve(dir, tilde(token)), cwd);

/** Repo-relative paths a bash command names, each resolved against the directory its segment runs in. */
export const bashPaths = (command: string, cwd: string): string[] =>
  segments(command, cwd).flatMap(({ text, dir }) =>
    text.split(TOKEN_SPLIT).flatMap((token) => segmentPath(token, dir, cwd) ?? []),
  );

const redirectTargets = (text: string, dir: string, cwd: string): string[] =>
  [
    ...[...text.matchAll(REDIRECT), ...text.matchAll(OUTPUT_FLAG)].map((match) => match[2] ?? ""),
    ...[...text.matchAll(TEE)].flatMap((match) =>
      (match[1] ?? "")
        .split(/\s+/u)
        .filter((word) => !word.startsWith("-"))
        .map((word) => word.replaceAll(/["']/gu, "")),
    ),
  ].flatMap((token) => segmentPath(token, dir, cwd) ?? []);

const contentTargets = (text: string, dir: string, cwd: string): string[] =>
  IN_PLACE.test(text)
    ? text.split(TOKEN_SPLIT).flatMap((token) => segmentPath(token, dir, cwd) ?? [])
    : redirectTargets(text, dir, cwd);

const argumentsOf = (text: string): string[] =>
  text
    .split(TOKEN_SPLIT)
    .filter(
      (word) =>
        word !== "" && !word.startsWith("-") && !word.startsWith("/dev/") && !/^\d+$/u.test(word),
    )
    .slice(1);

const segmentWrites = ({ text, dir, reader }: Segment, cwd: string): string[] => {
  if (reader !== undefined) {
    return redirectTargets(reader, dir, cwd);
  }
  if (PKG_EDIT.test(text)) {
    return ["package.json"].flatMap((file) => segmentPath(file, dir, cwd) ?? []);
  }
  if (TREE_WRITE.test(text)) {
    return [segmentPath(".", dir, cwd) ?? []].flat();
  }
  return WRITES.some((pattern) => pattern.test(text))
    ? argumentsOf(text).flatMap((word) => segmentPath(word, dir, cwd) ?? [])
    : contentTargets(text, dir, cwd);
};

export const writtenPaths = (command: string, cwd: string): string[] =>
  segments(command, cwd).flatMap((segment) => segmentWrites(segment, cwd));

/** Paths written by commands that restore a whole tree (`git checkout <ref> -- docs`, `cp -r`, `rsync`). */
export const treeWrites = (command: string, cwd: string): string[] =>
  segments(command, cwd)
    .filter(({ text }) => TREE_RESTORE.test(text) || TREE_WRITE.test(text))
    .flatMap((segment) => segmentWrites(segment, cwd));

const checkedText = (file: string): boolean =>
  CODE_FILE.test(file) || file.endsWith("DECISIONS.md");

type CopyWord =
  | { kind: "repo"; path: string }
  | { kind: "plainOutside" }
  | { kind: "unseenOutside" }
  | { kind: "missing" };

const copyWord = (word: string, dir: string, cwd: string): CopyWord => {
  if (EXPANDED.test(word)) {
    return { kind: "unseenOutside" };
  }
  const path = segmentPath(word, dir, cwd);
  if (path !== undefined) {
    return { kind: "repo", path };
  }
  try {
    const stat = statSync(resolve(dir, tilde(word)), { throwIfNoEntry: false });
    if (stat === undefined) {
      return { kind: "missing" };
    }
    return { kind: stat.isFile() && !checkedText(word) ? "plainOutside" : "unseenOutside" };
  } catch {
    return { kind: "unseenOutside" };
  }
};

const copyIn = (text: string, dir: string, cwd: string): UnseenWrite | undefined => {
  const match = COPY.exec(text);
  if (match === null) {
    return undefined;
  }
  const copy = text.slice(match.index);
  const flagged =
    match[1] === "rsync" ? [] : [...copy.matchAll(FLAG_DIR)].flatMap((found) => found[2] ?? []);
  const operands = match[1] === "dd" ? copy.replaceAll(DD_KEY, (_, space: string) => space) : copy;
  const words = [...argumentsOf(operands), ...flagged];
  const kinds = words.map((word) => copyWord(word, dir, cwd));
  const repo = kinds.flatMap((word) => (word.kind === "repo" ? [word.path] : []));
  const outside = kinds.filter(
    (word) => word.kind === "plainOutside" || word.kind === "unseenOutside",
  );
  const namesRepo = repo.length > 0;
  const bringsUnseen =
    outside.some((word) => word.kind === "unseenOutside") ||
    (outside.length > 0 && repo.some((file) => checkedText(file)));
  return namesRepo && bringsUnseen ? { reason: "a copy in from outside the repo" } : undefined;
};

/** A write the edit tools never saw: a repo file, or a command form whose files the guard cannot name. */
export type UnseenWrite =
  | { path: string }
  | { reason: "a patch or rewrite" | "a copy in from outside the repo" };

export const unseenWrite = (command: string, cwd: string): UnseenWrite | undefined =>
  segments(command, cwd)
    .map(({ text, dir, reader }): UnseenWrite | undefined => {
      if (reader !== undefined) {
        const path = redirectTargets(reader, dir, cwd).find((file) => checkedText(file));
        return path === undefined ? undefined : { path };
      }
      if (REWRITE.test(text.trimStart())) {
        return { reason: "a patch or rewrite" };
      }
      const filled = FILE_API.test(text)
        ? text.split(TOKEN_SPLIT).flatMap((token) => segmentPath(token, dir, cwd) ?? [])
        : contentTargets(text, dir, cwd);
      const path = filled.find((file) => checkedText(file));
      return path === undefined ? copyIn(text, dir, cwd) : { path };
    })
    .find((unseen) => unseen !== undefined);

/** The text of a tool call that is not an edit (a bash command or an eval cell) and the repo paths it writes. */
export type ToolWrite = { text: string; written: string[] };

export const writtenBy = (toolName: string, input: ToolInput, cwd: string): ToolWrite => {
  if (EDIT_TOOLS.has(toolName)) {
    return { text: "", written: touchedPaths(input, cwd) };
  }
  if (toolName !== "eval" && toolName !== "bash") {
    return { text: "", written: [] };
  }
  const [text = ""] = strings(input, [toolName === "eval" ? "code" : "command"]);
  // A file API in eval or a command-line interpreter may write any path the text names, also across statements.
  const runsCode = toolName === "eval" || INTERPRETER.test(text);
  const named =
    runsCode && EVAL_WRITE.test(text) ? bashPaths(text.replaceAll(String.raw`\n`, "\n"), cwd) : [];
  return { text, written: [...new Set([...named, ...writtenPaths(text, cwd)])] };
};

export const evalUnseenWrite = (
  code: string,
  written: string[],
  cwd: string,
): UnseenWrite | undefined => {
  const unseen = unseenWrite(code, cwd);
  if (unseen !== undefined) {
    return unseen;
  }
  const path = EVAL_WRITE.test(code) ? written.find((file) => checkedText(file)) : undefined;
  return path === undefined ? undefined : { path };
};

type Section = { op: string; arg: string; body: string };

/** The sections of an `@@:open` edit (`@@:find`, `@@:rep`, …) with their bodies; undefined for other formats. */
export const colonSections = (text: string): Section[] | undefined => {
  if (!/^\s*@@:(?:open|begin)\b/u.test(text)) {
    return undefined;
  }
  const sections: Section[] = [];
  for (const line of text.split("\n")) {
    const header = /^@@:(\w+) ?(.*)$/u.exec(line);
    const last = sections.at(-1);
    if (header !== null) {
      sections.push({ op: header[1] ?? "", arg: header[2] ?? "", body: "" });
    } else if (last !== undefined) {
      // A body row equal to a header carries one extra leading backslash.
      last.body += `${last.body === "" ? "" : "\n"}${line.replace(/^\\(?=\\*@@:)/u, "")}`;
    }
  }
  return sections;
};

/** One literal replacement an edit makes in `file` (as the tool names it). */
export type Replacement = { file: string; old: string; now: string };

/** Replacements of an edit: `old_string`/`new_string`, `pat`/`out` and `@@:find` followed by `@@:rep`. */
export const replacements = (input: ToolInput): Replacement[] => {
  const [path = ""] = strings(input, ["path", "file_path", "paths"]);
  const pairs = (olds: string, news: string): Replacement[] => {
    const now = strings(input, [news]);
    return strings(input, [olds]).map((old, at) => ({ file: path, old, now: now[at] ?? "" }));
  };
  const found = [
    ...pairs("old_string", "new_string"),
    ...pairs("oldText", "newText"),
    ...pairs("pat", "out"),
  ];
  for (const sections of strings(input, ["input"]).map((text) => colonSections(text) ?? [])) {
    let file = "";
    for (const [at, section] of sections.entries()) {
      file = section.op === "open" ? openPath(section.arg) : file;
      const find = sections[at - 1];
      if (section.op.startsWith("rep") && find?.op === "find") {
        found.push({ file, old: find.body, now: section.body });
      }
    }
  }
  return found.filter((pair) => pair.old !== "");
};

/**
 * Each path as the file it reaches: through symlink aliases (`docs/notes.md` -> `DECISIONS.md`), one hop for a
 * dangling one, with folders in their on-disk case. A path that cannot be resolved stays as it is.
 */
export const realPaths = (paths: string[], cwd: string): string[] =>
  paths.map((file) => {
    try {
      const full = join(cwd, file);
      const dangling =
        !existsSync(full) && lstatSync(full, { throwIfNoEntry: false }) !== undefined;
      const target = dangling ? resolve(dirname(full), readlinkSync(full)) : full;
      const real = existsSync(target)
        ? realpathSync.native(target)
        : join(realpathSync.native(dirname(target)), basename(target));
      return relative(realpathSync.native(cwd), real).split("\\").join("/");
    } catch {
      return file;
    }
  });
