import { closeSync, openSync, readSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { strings, tilde } from "./writes";
import type { ToolInput } from "./writes";

const SQLITE_MAGIC = "SQLite format 3\0";

/** First 16 bytes equal the SQLite magic; any error means not SQLite. */
const hasSqliteHeader = (file: string): boolean => {
  try {
    if (!statSync(file).isFile()) {
      return false;
    }
    const fd = openSync(file, "r");
    try {
      const buf = Buffer.alloc(16);
      return readSync(fd, buf, 0, 16, 0) === 16 && buf.toString("latin1") === SQLITE_MAGIC;
    } finally {
      closeSync(fd);
    }
  } catch {
    return false;
  }
};

/** Mirrors omp: a prefix of the path ending at `:`, `?` or the end names the file. */
const isSqliteFile = (part: string, cwd: string): boolean => {
  const ends = [...[...part.matchAll(/[:?]/gu)].map((m) => m.index), part.length];
  return ends.some((end) => {
    const name = part.slice(0, end).replace(/^file:\/\//iu, "");
    return name !== "" && hasSqliteHeader(resolve(cwd, tilde(name)));
  });
};

/** `read` runs a SQLite `?q=` selector as SQL (`VACUUM INTO 'file'` creates files), so main reads no SQLite: files by extension (.db, .db3, .sqlite, .sqlite3) or by header, as omp detects them. Web URLs other than `file://` are not files. */
export const readsSqlite = (input: ToolInput, cwd: string): boolean => {
  const [path = ""] = strings(input, ["path"]);
  return path
    .split(";")
    .some(
      (part) =>
        !/^(?!file:)[a-z][a-z0-9+.-]*:\/\//iu.test(part) &&
        (/\.(?:sqlite3?|db3?)(?=:|\?|$)/iu.test(part) || isSqliteFile(part, cwd)),
    );
};
