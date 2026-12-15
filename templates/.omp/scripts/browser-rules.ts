import { homedir, tmpdir } from "node:os";
import { isAbsolute, relative, resolve } from "node:path";

// chrome-devtools starts a daemon that reads and writes files and drives a browser. The owner's own profile and
// browser, and files outside the project, need the owner.
const NEVER = new Set(["userdatadir", "browserurl", "wsendpoint", "autoconnect", "config"]);
const SHORT_NEVER = new Set(["-u", "-w"]);
const FS_ROOTS = new Set(["workspace", "filesystemroot"]);
const OFF = new Set(["false", "0", "no"]);

// `--user-data-dir` and `--userDataDir` are the same flag.
const flagName = (word: string): string =>
  (word.split("=")[0] ?? "").replace(/^--/u, "").replaceAll("-", "").toLowerCase();

const outside = (path: string, cwd: string): boolean => {
  const swapped = path.replace(/^~(?=\/|$)/u, homedir());
  const inside = relative(cwd, resolve(cwd, swapped));
  const within = !inside.startsWith("..") && !isAbsolute(inside);
  return /[$`]/u.test(swapped) || !(within || resolve(cwd, swapped).startsWith(`${tmpdir()}/`));
};

// True when one flag word, with its value, breaks the scope.
const breaks = (word: string, value: string | undefined, cwd: string): boolean => {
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
  return NEVER.has(name) || (FS_ROOTS.has(name) && (value === undefined || outside(value, cwd)));
};

const refusal = (rest: string[], cwd: string): string | undefined =>
  rest.find((word, at) => {
    const value = word.includes("=") ? word.slice(word.indexOf("=") + 1) : rest[at + 1];
    return word.startsWith("-") && breaks(word, value, cwd);
  });

/** The flag that makes a `chrome-devtools` command in the argvs leave the project folder or reach the owner's own browser, if any. */
export const browserRefusal = (argvs: string[][], cwd: string): string | undefined => {
  for (const argv of argvs) {
    const at = argv.findIndex((word) => word.split("/").at(-1) === "chrome-devtools");
    const flag = at === -1 ? undefined : refusal(argv.slice(at + 1), resolve(cwd));
    if (flag !== undefined) {
      return flag;
    }
  }
  return undefined;
};
