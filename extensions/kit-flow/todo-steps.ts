import type { TodoPhase } from "@oh-my-pi/pi-coding-agent/tools/details/todo";

/** METHOD §2 steps a todo list should name; `fix` is conditional, so it is not required. */
const STEP_WORDS: Array<[string, RegExp]> = [
  ["read", /\bread\b/iu],
  ["branch", /\bbranch\b/iu],
  ["test-first", /test[- ]first|failing test/iu],
  ["prove", /\bprove\b|bun run check/iu],
  ["review", /\breview\b/iu],
  ["PR", /\bPR\b|pull request/iu],
  ["tell", /\btell\b/iu],
];

/** Steps of METHOD §2 that no todo phase or item names. */
export const missingSteps = (phases: TodoPhase[]): string[] => {
  const text = phases.flatMap((p) => [p.name, ...p.tasks.map((k) => k.content)]).join("\n");
  return STEP_WORDS.filter(([, re]) => !re.test(text)).map(([name]) => name);
};

export const todoReminder = (missing: string[]): string =>
  `This todo list does not name METHOD §2 steps: ${missing.join(", ")}. Rewrite it as the task-loop steps (read, branch, test-first, prove, review, fix, PR, tell) so the owner can follow the work.`;
