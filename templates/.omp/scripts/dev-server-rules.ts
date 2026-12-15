import { commandIndex } from "./approve-run";
import { executed } from "./run-argvs";

// A dev server on a VPS must listen on localhost only: the owner reaches it through an SSH tunnel.
const SAFE_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const RUNNERS = new Set(["bunx", "npx", "bun", "npm", "pnpm", "yarn", "node"]);
const SERVES = /^(?:vite|dev|preview|start|serve)$/u;

// `vite@6` is vite.
const base = (word: string): string =>
  (word.split("/").at(-1) ?? "").split("@")[0] ?? "";

/** Every value `--host` gets in the words (`""` when bare). */
const hostValues = (words: string[]): string[] =>
  words.flatMap((word, at) => {
    if (word.startsWith("--host=")) {
      return [word.slice("--host=".length)];
    }
    const next = words[at + 1] ?? "";
    return word === "--host" ? [next.startsWith("-") ? "" : next] : [];
  });

/** True when a vite run, or a package script that starts one, binds beyond localhost (`--host` bare, 0.0.0.0, ::, an address). */
export const exposesDevServer = (argvs: string[][]): boolean =>
  executed(argvs).some((argv) => {
    const at = commandIndex(argv);
    const head = base(argv[at] ?? "");
    const rest = argv.slice(at + 1);
    const serves =
      head === "vite" ||
      (RUNNERS.has(head) && rest.some((word) => SERVES.test(base(word))));
    return serves && hostValues(rest).some((host) => !SAFE_HOSTS.has(host));
  });
