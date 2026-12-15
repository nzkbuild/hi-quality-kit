import { commandIndex } from "./approve-run";

// A dev server on a VPS must listen on localhost only: the owner reaches it through an SSH tunnel.
const SAFE_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const RUNNERS = new Set(["bunx", "npx", "bun", "npm", "pnpm", "yarn"]);
const SERVES = /^(?:vite|dev|preview|start|serve)$/u;

const base = (word: string): string => word.split("/").at(-1) ?? "";

/** The value `--host` gets in the words, `""` when bare; undefined when the flag is absent. */
const hostValue = (words: string[]): string | undefined => {
  const at = words.findIndex((word) => word === "--host" || word.startsWith("--host="));
  if (at === -1) {
    return undefined;
  }
  const word = words[at] ?? "";
  if (word.includes("=")) {
    return word.slice(word.indexOf("=") + 1);
  }
  const next = words[at + 1] ?? "";
  return next.startsWith("-") ? "" : next;
};

/** True when a vite run, or a package script that starts one, binds beyond localhost (`--host` bare, 0.0.0.0, ::, an address). */
export const exposesDevServer = (argvs: string[][]): boolean =>
  argvs.some((argv) => {
    const at = commandIndex(argv);
    const head = base(argv[at] ?? "");
    const rest = argv.slice(at + 1);
    const serves =
      head === "vite" || (RUNNERS.has(head) && rest.some((word) => SERVES.test(base(word))));
    const host = serves ? hostValue(rest) : undefined;
    return host !== undefined && !SAFE_HOSTS.has(host);
  });
