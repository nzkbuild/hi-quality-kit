import { homedir, tmpdir } from "node:os";
import nodePath from "node:path";

import { commandIndex } from "./approve-run";

// chrome-devtools starts a daemon that reads and writes files and drives a browser. The owner's own profile and
// browser, and files outside the project, need the owner.
const NEVER = new Set([
  "userdatadir",
  "browserurl",
  "wsendpoint",
  "autoconnect",
  "config",
]);
const SHORT_NEVER = new Set(["-u", "-w"]);
const FS_ROOTS = new Set(["workspace", "filesystemroot"]);
const OFF = new Set(["false", "0", "no"]);

// `--user-data-dir` and `--userDataDir` are the same flag.
const flagName = (word: string): string =>
  (word.split("=")[0] ?? "")
    .replace(/^--/u, "")
    .replaceAll("-", "")
    .toLowerCase();

const outside = (path: string, cwd: string): boolean => {
  const swapped = path.replace(/^~(?=\/|$)/u, homedir());
  const inside = nodePath.relative(cwd, nodePath.resolve(cwd, swapped));
  const within = !inside.startsWith("..") && !nodePath.isAbsolute(inside);
  return (
    /[$`]/u.test(swapped) ||
    !(
      within ||
      [tmpdir(), `${tmpdir()}/`].some((t) =>
        `${nodePath.resolve(cwd, swapped)}/`.startsWith(
          `${t.replace(/\/$/u, "")}/`
        )
      )
    )
  );
};

// True when one flag word, with its value, breaks the scope.
const breaks = (
  word: string,
  value: string | undefined,
  cwd: string
): boolean => {
  if (SHORT_NEVER.has(word)) {
    return true;
  }
  const name = flagName(word);
  if (!word.startsWith("--")) {
    return false;
  }
  if (name === "allowunrestrictedpaths") {
    return !OFF.has(value ?? "");
  }
  return (
    NEVER.has(name) ||
    (FS_ROOTS.has(name) && (value === undefined || outside(value, cwd)))
  );
};

const refusal = (rest: string[], cwd: string): string | undefined =>
  rest.find((word, at) => {
    const value = word.includes("=")
      ? word.slice(word.indexOf("=") + 1)
      : rest[at + 1];
    return word.startsWith("-") && breaks(word, value, cwd);
  });

const base = (word: string | undefined): string =>
  (word ?? "").split("/").at(-1) ?? "";

// The first word after `from` that is not an option or `--` (`npx -y`, `bunx --bun`, `npm exec --`).
const afterOptions = (argv: string[], from: number): number => {
  const at = argv.findIndex((word, i) => i >= from && !word.startsWith("-"));
  return at === -1 ? argv.length : at;
};

/** Index of `chrome-devtools` when the argv runs it: as the command, or right after bunx, npx, `bun x`, `pnpm dlx`, `npm exec`. */
const toolAt = (argv: string[]): number => {
  const at = commandIndex(argv);
  const head = base(argv[at]);
  const runner = ["bun", "pnpm", "npm"].includes(head);
  const from =
    head === "bunx" || head === "npx" ? at + 1 : at + 1 + Number(runner);
  const viaRunner =
    head === "bunx" ||
    head === "npx" ||
    (runner &&
      ["x", "dlx", "exec"].includes(argv[afterOptions(argv, at + 1)] ?? ""));
  if (head === "chrome-devtools") {
    return at;
  }
  const next = afterOptions(
    argv,
    runner ? afterOptions(argv, at + 1) + 1 : from
  );
  return viaRunner && base(argv[next]) === "chrome-devtools" ? next : -1;
};

/** The flag that makes a `chrome-devtools` command in the argvs leave the project folder or reach the owner's own browser, if any. */
export const browserRefusal = (
  argvs: string[][],
  cwd: string
): string | undefined => {
  for (const argv of argvs) {
    const at = toolAt(argv);
    const flag =
      at === -1
        ? undefined
        : refusal(argv.slice(at + 1), nodePath.resolve(cwd));
    if (flag !== undefined) {
      return flag;
    }
  }
  return undefined;
};
