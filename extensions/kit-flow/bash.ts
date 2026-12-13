/** What a finished bash command tells the tracker: checks run, pushes, PRs and CI the agent made itself. */
import { onCi } from "./ci";
import { committed } from "./model";
import type { Last, Pr, ResultEv, Tracker } from "./tracker";

const PROVE = /\bbun (?:run check|test)\b/u;

const counted = (text: string, word: "pass" | "fail"): string => {
  const hit = new RegExp(String.raw`(\d+) ${word}\b`, "u").exec(text);
  return hit === null ? "" : ` · ${hit[1]} ${word === "pass" ? "tests" : "failing"}`;
};

/** A run before the first commit: in a kit loop a red one is the failing test written, otherwise plain red. */
const beforeCommit = (t: Tracker, at: number, label: string, failed: boolean): Last => {
  if (!failed) {
    return { tone: "ok", label: "test", text: `${label} green`, at };
  }
  if (t.gitStep === undefined) {
    return { tone: "fail", label: "test", text: `${label} red`, at };
  }
  return { tone: "expected", label: "test", text: "failing test written (expected)", at };
};

const onProve = (t: Tracker, ev: ResultEv, cmd: string, failed: boolean): Tracker => {
  const label = /bun run check/u.test(cmd) ? "bun run check" : "bun test";
  if (!committed(t.ahead)) {
    return { ...t, last: beforeCommit(t, ev.at, label, failed) };
  }
  const detail = failed
    ? `${label} red${counted(ev.text, "fail")}`
    : `${label} green${counted(ev.text, "pass")}`;
  return {
    ...t,
    prove: {
      attempts: t.prove.attempts + 1,
      status: failed ? "fail" : "pass",
      at: ev.at,
      detail,
    },
    fixing: false,
    last: { tone: failed ? "fail" : "ok", label: "prove", text: detail, at: ev.at },
  };
};

/** PR state from the agent's own `gh pr create` and `gh pr merge`; the panel makes no network call. */
const onGh = (t: Tracker, ev: ResultEv, cmd: string): Tracker => {
  let next = t;
  if (/\bgh pr create\b/u.test(cmd)) {
    const hit = /(https:\/\/\S+\/pull\/(\d+))/u.exec(ev.text);
    const text = hit === null ? "PR opened" : `PR #${hit[2]} opened`;
    next = {
      ...next,
      pr: { n: hit === null ? undefined : Number(hit[2]), url: hit?.[1], state: "open" },
      last: { tone: "ok", label: "PR", text, at: ev.at },
    };
  }
  if (/\bgh pr merge\b/u.test(cmd)) {
    const n = /gh pr merge\s+(\d+)/u.exec(cmd)?.[1];
    const pr: Pr = { ...next.pr, n: n === undefined ? next.pr?.n : Number(n), state: "merged" };
    next = { ...next, pr, last: { tone: "ok", label: "PR", text: "PR merged", at: ev.at } };
  }
  return next;
};

/**
 * Every part of a compound command line counts (`bun run check && git push && gh pr create`): each
 * matching handler reads the one result. A failed command line proves nothing about its later parts,
 * so push and PR changes need a success; a failed check run and `gh pr checks` output are read anyway.
 */
export const onBash = (t: Tracker, ev: ResultEv): Tracker => {
  const cmd = typeof ev.input["command"] === "string" ? ev.input["command"] : "";
  const failed = ev.isError || /\[exit code [1-9]/u.test(ev.text);
  let next = t;
  if (PROVE.test(cmd)) {
    next = onProve(next, ev, cmd, failed);
  }
  if (/\bgh pr checks\b/u.test(cmd)) {
    next = onCi(next, ev);
  }
  if (failed) {
    return next;
  }
  return onGh(next, ev, cmd);
};
