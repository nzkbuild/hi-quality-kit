import { commandIndex } from "./approve-run";

// Words that run a string handed to them as a command.
const SHELLS =
  /^(?:sh|bash|zsh|dash|eval|env|xargs|nohup|time|timeout|sudo|exec|command|nice)(?![\w-])/u;

/** The argvs that really run: drops a quoted string another command only receives as data (`rg "vite --host"`), which `gitRuns` also lists as a command. */
export const executed = (argvs: string[][]): string[][] => {
  const data = new Set(
    argvs.flatMap((argv) => {
      const head = (argv[commandIndex(argv)] ?? "").split("/").at(-1) ?? "";
      return SHELLS.test(head) || argv.length === 1
        ? []
        : argv.filter((word) => word.includes(" "));
    }),
  );
  return argvs.filter((argv) => !data.has(argv.join(" ")));
};
