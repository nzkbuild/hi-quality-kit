export const STAGES = ["intake", "stack", "design", "setup", "loop", "release"] as const;
export type Stage = (typeof STAGES)[number];
/** METHOD §2 steps 1-8, in order. */
export const STEPS = [
  "read",
  "branch",
  "test-first",
  "prove",
  "review",
  "fix",
  "PR",
  "tell",
] as const;

export type FlowState = {
  stage: Stage;
  /** IPD phase of the current task. */
  phase: number | undefined;
  task: { id: string; title: string } | undefined;
  /** METHOD §2 step 1-8, only while a task is being worked (setup or loop). */
  step: number | undefined;
  next: string;
  owner: string[];
  stranded: string | undefined;
  /** The task branch has a remote-tracking ref (it was pushed). */
  pushed: boolean;
};
