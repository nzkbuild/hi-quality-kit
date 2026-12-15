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

/** The argvs that really run: drops one listing per quoted string a text-reading command receives (`rg "vite --host"`), which `gitRuns` also lists as a command. A command that also runs for real stays, and so does any string another command takes (`flock f "cmd"`, `watch "cmd"`). */
export const executed = (argvs: string[][]): string[][] => {
  const data = new Map<string, number>();
  for (const argv of argvs.filter((one) => one.length > 1 && readsText(one))) {
    for (const word of argv.filter((one) => one.includes(" "))) {
      data.set(word, (data.get(word) ?? 0) + 1);
    }
  }
  return argvs.filter((argv) => {
    const key = argv.join(" ");
    const left = data.get(key) ?? 0;
    data.set(key, left - 1);
    return left <= 0;
  });
};
