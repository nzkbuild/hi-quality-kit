const APPROVE = /(?:^|\/)approve\.ts$/u;
// Words that run a script handed to them.
const RUNNER =
  /^(?:bun|bunx|node|deno|tsx|npx|sh|bash|zsh|dash|env|sudo|exec|nohup|time|nice|timeout|command|xargs)$/u;
// Env options whose next word is a value, not the command.
const VALUE_OPTION = /^(?:-u|-C|-S|--unset|--chdir|-n|-s|-t)$/u;
// Code in an eval cell that starts a process.
export const SPAWNS =
  /\b(?:spawn|exec|execSync|system|popen|Popen|run|call|check_output|check_call)\b|\$`|\bsh\(/u;

/** Index of the command word in argv before `end`: past env/sudo/timeout-style wrappers, `N=` words, options (and their values) and durations. */
export const commandIndex = (argv: string[], end = argv.length): number => {
  let first = 0;
  while (first < end) {
    const word = argv[first] ?? "";
    if (
      /^\w+=/u.test(word) ||
      word.startsWith("-") ||
      /^\d+[smhd]?$/u.test(word)
    ) {
      first += VALUE_OPTION.test(word) ? 2 : 1;
    } else if (
      /^(?:env|sudo|command|nice|timeout|nohup|time|exec|xargs)$/u.test(word)
    ) {
      first += 1;
    } else {
      break;
    }
  }
  return first;
};

/** True when a command in the argv lists runs `approve.ts` (the owner-only approval script), in any wrapper or shell. */
export const runsApprove = (argvs: string[][]): boolean =>
  argvs.some((argv) => {
    const at = argv.findIndex((word) => APPROVE.test(word));
    if (at === -1) {
      return false;
    }
    const first = commandIndex(argv, at);
    const head = (argv[first] ?? "").split("/").at(-1) ?? "";
    return first >= at || RUNNER.test(head);
  });

/** True when an eval cell names `approve.ts` and starts a process. */
export const evalRunsApprove = (code: string): boolean =>
  /approve\.ts/u.test(code) && SPAWNS.test(code);
