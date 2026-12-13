/** CI state from the agent's own `gh pr checks` output. The panel makes no network call. */
import type { Pr, ResultEv, Tracker } from "./tracker";

const FAIL = /^(?:fail|failure|failed|error|cancel|cancelled|timed_out)$/iu;
const PENDING = /^(?:pending|in_progress|queued|waiting|requested)$/iu;
const PASS = /^(?:pass|passed|success|skipping|skipped|neutral)$/iu;

const CI_TEXT = { pass: "all checks pass", pending: "checks pending", fail: "checks failing" };

/** Any fail gives fail, else any pending gives pending, else all pass gives pass; no known status gives nothing. */
const verdict = (statuses: string[]): Pr["ci"] => {
  if (statuses.some((s) => FAIL.test(s))) {
    return "fail";
  }
  if (statuses.some((s) => PENDING.test(s))) {
    return "pending";
  }
  return statuses.length > 0 && statuses.every((s) => PASS.test(s)) ? "pass" : undefined;
};

/**
 * `gh pr checks` prints one tab-separated row per check: name, status, elapsed, link. Only the status
 * column counts, so a check named `password-reset` is not a failure. Lines without a tab, such as
 * `[exit code 8]`, are not rows.
 */
export const ciOf = (text: string): Pr["ci"] =>
  verdict(
    text
      .split("\n")
      .map((line) => line.split("\t"))
      .filter((cells) => cells.length >= 2)
      .map((cells) => cells[1] ?? ""),
  );

/**
 * Read whatever the exit code: `gh pr checks` exits 1 on a failed check and 8 on a pending one. The
 * checks may belong to a PR an earlier session opened, so an unknown PR becomes an open one.
 */
export const onCi = (t: Tracker, ev: ResultEv): Tracker => {
  const ci = ciOf(ev.text);
  if (ci === undefined) {
    return t;
  }
  return {
    ...t,
    pr: { ...t.pr, state: t.pr?.state ?? "open", ci, ciAt: ev.at },
    last: { tone: ci === "fail" ? "fail" : "ok", label: "CI", text: CI_TEXT[ci], at: ev.at },
  };
};
