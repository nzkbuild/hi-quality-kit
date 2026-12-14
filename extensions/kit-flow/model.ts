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

/** Why the loop is left half done: work not on a task branch, work not committed, or a review gap. */
export type Stranded = { kind: "onBase" | "uncommitted" | "review"; text: string };

export type FlowState = {
  stage: Stage;
  /** IPD phase of the current task. */
  phase: number | undefined;
  task: { id: string; title: string } | undefined;
  /** METHOD §2 step 1-8, only while a task is being worked (setup or loop). */
  step: number | undefined;
  next: string;
  /** Things only the owner can do now, as plain action text. */
  owner: string[];
  stranded: Stranded | undefined;
  /** The base ref (`staging` or `main`) the task branch is measured against, when resolved. */
  base: string | undefined;
  /** The checked-out branch; with the task id it scopes the tracker's task state. */
  branch: string | undefined;
  /** The branch has commits ahead of base (the work is committed); false when no task is worked. */
  ahead: boolean;
};
