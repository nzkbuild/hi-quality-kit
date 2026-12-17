import { commandIndex, runsApprove, SPAWNS } from "./approve-run";
import { gitRuns } from "./git-rules";

// Commands that run a string handed to them as a command; any other command only receives it as text.
const RUNS_STRINGS =
  /^(?:sh|bash|zsh|dash|eval|env|xargs|nohup|time|timeout|sudo|su|exec|command|nice|ionice|stdbuf|watch|flock|script|setsid|runuser|chroot)(?![\w-])/u;

const handsText = (argv: string[]): boolean => {
  const head = (argv[commandIndex(argv)] ?? "").split("/").at(-1) ?? "";
  return argv.length > 1 && !RUNS_STRINGS.test(head);
};

/** The argvs that really run: drops one listing per quoted string a plain command receives as text (`git commit -m "vite --host"`, `gh pr create --body …`), which `gitRuns` also lists as a command. A command that also runs for real stays, and so does a string a shell or wrapper runs (`sh -c "cmd"`, `watch "cmd"`). Known limit: `echo 'cmd' | sh` hides `cmd`. */
export const executed = (argvs: string[][]): string[][] => {
  const data = new Map<string, number>();
  for (const argv of argvs.filter((one) => handsText(one))) {
    // `gitRuns` lists every command it finds inside the string ("a && vite --host"), not only the whole string.
    for (const word of argv.filter((one) => one.includes(" "))) {
      for (const inner of gitRuns(word).argvs) {
        const key = inner.join(" ");
        data.set(key, (data.get(key) ?? 0) + 1);
      }
    }
  }
  return argvs.filter((argv) => {
    const key = argv.join(" ");
    const left = data.get(key) ?? 0;
    data.set(key, left - 1);
    return left <= 0;
  });
};

// A string literal of eval code (Python, JS, template); an escaped quote stays inside it.
const LITERAL = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`]*`/gu;

/**
 * True when an eval cell starts a process and a string it holds runs `approve.ts`: as a whole argument
 * (`["bun", ".omp/scripts/approve.ts"]`) or as a shell command (`sh("bun approve.ts")`). A string that only
 * mentions the file, such as a commit message, does not.
 */
export const evalRunsApprove = (code: string): boolean =>
  SPAWNS.test(code) &&
  (code.match(LITERAL) ?? []).some((literal) => {
    const text = literal.slice(1, -1);
    return (
      text.includes("approve.ts") &&
      (runsApprove([[text]]) || runsApprove(executed(gitRuns(text).argvs)))
    );
  });
