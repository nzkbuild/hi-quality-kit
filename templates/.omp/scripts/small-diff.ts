import type { Exec } from "./gates";

// A screen change this small (lines added plus removed across screen files) gets the code review only; the
// interface review is for changes a visitor would see as a new look, not a renamed class or a moved prop.
export const SMALL_UI_LINES = 20;

// NUL-separated output: git quotes a path with non-ASCII or special characters in line output, and a
// quoted path would match no file pattern.
const diffRecords = async (exec: Exec, args: string[]): Promise<string[]> => {
  const result = await exec("git", ["diff", "-z", "--no-renames", ...args]);
  if (result.code !== 0) {
    throw new Error(`git diff ${args.join(" ")} exited ${result.code}`);
  }
  return result.stdout.split("\0").filter((record) => record !== "");
};

/** The paths `range` changes under `paths`, both sides of a move. */
export const namesIn = async (
  exec: Exec,
  range: string,
  paths: string[]
): Promise<string[]> =>
  diffRecords(exec, ["--name-only", range, "--", ...paths]);

const linesOf = (row: string): number => {
  const [added = "-", removed = "-"] = row.split("\t");
  // git prints "-" for a binary file: count it as large
  return added === "-" || removed === "-"
    ? Number.POSITIVE_INFINITY
    : Number(added) + Number(removed);
};

/** A file's text at a commit, or "" when it does not exist there. */
export const showAt = async (
  exec: Exec,
  head: string,
  file: string
): Promise<string> => {
  const shown = await exec("git", ["show", `${head}:${file}`]);
  return shown.code === 0 ? shown.stdout : "";
};

/** True when the diff touches screen files by at most SMALL_UI_LINES lines (none counts as small). */
export const smallScreenChange = async (
  exec: Exec,
  range: string,
  diff: string[],
  isScreen: (file: string) => boolean
): Promise<boolean> => {
  if (!diff.some((file) => isScreen(file))) {
    return true;
  }
  // a failed diff counts as a large change: the interface review stays
  const rows = await diffRecords(exec, ["--numstat", range]).catch(
    (): string[] | undefined => undefined
  );
  return (
    rows !== undefined &&
    rows
      .filter((row) => isScreen(row.split("\t").at(-1) ?? ""))
      .reduce((sum, row) => sum + linesOf(row), 0) <= SMALL_UI_LINES
  );
};
