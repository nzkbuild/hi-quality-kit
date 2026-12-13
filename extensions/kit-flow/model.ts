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

/** METHOD §2 step numbers by name. */
export const STEP = {
  read: 1,
  branch: 2,
  testFirst: 3,
  prove: 4,
  review: 5,
  fix: 6,
  pr: 7,
  tell: 8,
} as const;

/** The loop node that shows step `cur`: a fix hangs under review. */
export const nodeOf = (cur: number): number => (cur === STEP.fix ? STEP.review : cur);

/** Something only the owner can do, and the stage it is due in (due now when that is the current stage). */
export type OwnerItem = { text: string; at: Stage };

export type FlowState = {
  stage: Stage;
  /** IPD phase of the current task. */
  phase: number | undefined;
  task: { id: string; title: string } | undefined;
  /** METHOD §2 step 1-8, only while a task is being worked (setup or loop). */
  step: number | undefined;
  next: string;
  owner: OwnerItem[];
  stranded: string | undefined;
  /** The task branch has a remote-tracking ref (it was pushed). */
  pushed: boolean;
  /** The base ref (`staging` or `main`) the task branch is measured against, when resolved. */
  base?: string | undefined;
};
