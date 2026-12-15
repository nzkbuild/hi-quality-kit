import { commandIndex } from "./approve-run";

// Commands that only read their arguments as text, never run them.
const READS_TEXT = /^(?:rg|grep|egrep|fgrep|ag|ack|echo|printf)$/u;
const GIT_TEXT = /^(?:log|commit|show|grep|tag|notes)$/u;

const readsText = (argv: string[]): boolean => {
  const at = commandIndex(argv);
  const head = (argv[at] ?? "").split("/").at(-1) ?? "";
  return (
    READS_TEXT.test(head) ||
    (head === "git" && argv.slice(at + 1).some((word) => GIT_TEXT.test(word)))
  );
};

/** The argvs that really run: drops a quoted string that only a text-reading command receives (`rg "vite --host"`), which `gitRuns` also lists as a command. Any other command that takes the string (`flock f "cmd"`, `watch "cmd"`) still runs it. */
export const executed = (argvs: string[][]): string[][] => {
  const data = new Set(
    argvs.flatMap((argv) =>
      argv.length > 1 && readsText(argv) ? argv.filter((word) => word.includes(" ")) : [],
    ),
  );
  return argvs.filter((argv) => !data.has(argv.join(" ")));
};
