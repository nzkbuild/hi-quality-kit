/** Kit-project rows: the IPD stage chain, the task-loop chain, owner branch, back-edge, expect. */
import { STAGES, STEP, STEPS, nodeOf } from "./model";
import type { FlowState } from "./model";
import { CHAIN, chainIdx, stepAfter } from "./progress";
import {
  chain,
  clock,
  expectRow,
  fitChain,
  hang,
  liveGlyph,
  markMs,
  pad,
  row,
  shorten,
  width,
} from "./draw";
import type { Color, Ctx, Node, NodeState, Row, Seg } from "./draw";
import type { Red, Tracker } from "./tracker";

const EXPECT: Record<number, string> = {
  [STEP.branch]: "write the failing test first",
  [STEP.testFirst]: "bun run check and tests green",
  [STEP.prove]: "review the committed HEAD",
  [STEP.review]: "clean → PR, CI runs",
  [STEP.fix]: "re-run check, then re-review",
  [STEP.pr]: "CI green, then tell the owner",
  [STEP.tell]: "Now / Next / Needs you",
};
const expectFor = (cur: number, base: string | undefined): string =>
  cur === STEP.read ? `branch feat/<task> from ${base ?? "the base branch"}` : (EXPECT[cur] ?? "");
const FIX_CHECK = "fix the errors, re-run bun run check, then review";
const FIX_CI = "fix the failing checks, push, re-run gh pr checks";
const WIDE = 100;
const LOOP_PREFIX = 8;

/**
 * A footer lead: `pre` is the glyph, `flex` the id, step, label or detail (the only part that
 * shrinks), `post` the timer, `attempt` the retry count (dropped last of all).
 */
export type Lead = { pre: string; flex: string; post: string; attempt?: string };

/** Why the flow needs attention. `tag` is the short title-bar text, `foot` the footer lead. */
export type Reason = {
  color: Color;
  text: string;
  tag: string | undefined;
  foot: Lead | undefined;
  /** What happens next, for a red step. */
  expect?: string;
};

/** When the red step turned red: the CI read at the PR step, else the failed check. */
const redSince = (t: Tracker, red: Red, now: number): number =>
  red === "ci" ? (t.pr?.ciAt ?? now) : t.prove.at;

/** The red step, if any: a failed check, or failed CI at the PR step. */
const problemOf = ({ inp, o }: Ctx): Reason | undefined => {
  const { t, flow } = inp;
  const { curStep: cur, red } = t;
  if (flow?.step === undefined || cur === undefined || red === undefined) {
    return undefined;
  }
  const ci = red === "ci";
  const since = redSince(t, red, o.now);
  const detail = ci ? "checks failing" : t.prove.detail;
  const attempt = !ci && t.prove.attempts >= 2 ? ` · attempt ${t.prove.attempts}` : "";
  const step = STEPS[cur - 1] ?? "";
  const id = flow.task?.id ?? flow.stage;
  const age = clock(o.now - since);
  return {
    color: "error",
    text: detail,
    tag: `⚠ blocked ${age}`,
    foot: { pre: "⚠ ", flex: `${id} ${step} blocked · ${detail}`, post: ` ${age}`, attempt },
    expect: ci ? FIX_CI : FIX_CHECK,
  };
};

/** Why the flow needs attention, most urgent first: an open ask, a guard block, a red step, a strand. */
export const reasonOf = (ctx: Ctx): Reason | undefined => {
  const { inp, o } = ctx;
  const { t, flow } = inp;
  if (t.ask !== undefined) {
    const tag = `◇ needs you ${clock(o.now - t.ask.since)}`;
    const foot = {
      pre: "◇ ",
      flex: `needs you · ${t.ask.text}`,
      post: ` ${clock(o.now - t.ask.since)}`,
    };
    return { color: "warning", text: `${tag}: ${t.ask.text}`, tag, foot };
  }
  if (t.activeBlock !== undefined) {
    const n = t.blocks.get(t.activeBlock) ?? 1;
    const text = `⚠ blocked ${n}x: ${t.activeBlock}`;
    const foot = { pre: "⚠ ", flex: `blocked ${n}x: ${t.activeBlock}`, post: "" };
    return { color: "error", text, tag: `⚠ blocked ${n}x`, foot };
  }
  const red = problemOf(ctx);
  if (red !== undefined) {
    return red;
  }
  if (flow?.stranded === undefined) {
    return undefined;
  }
  return { color: "warning", text: `⚠ ${flow.stranded.text}`, tag: undefined, foot: undefined };
};

const stepLabel = ({ inp }: Ctx, s: number): string => {
  const { t } = inp;
  if (s === STEP.review && t.rounds > 0) {
    const round = t.rounds + 1;
    return round > 2 ? `review round ${round}, limit 2` : `review ${round}/2`;
  }
  if (s === STEP.pr && t.pr !== undefined) {
    const n = t.pr.n === undefined ? "" : ` #${t.pr.n}`;
    return `PR${n}${t.pr.ci === undefined ? "" : ` ci ${t.pr.ci}`}`;
  }
  return STEPS[s - 1] ?? "";
};

/** While a step is red nothing is "next": what follows waits for the fix. */
const stepState = (s: number, cur: number, red: Red | undefined): NodeState => {
  if (s === stepAfter(cur) && red === undefined) {
    return "next";
  }
  if (s < nodeOf(cur)) {
    return "done";
  }
  if (s === cur) {
    return red === undefined ? "run" : "problem";
  }
  return "pending";
};

const loopNodes = (ctx: Ctx, cur: number): { nodes: Node[]; red?: Reason } => {
  const { t } = ctx.inp;
  const kind = t.red;
  const red = problemOf(ctx);
  const nodes = CHAIN.map((s): Node => {
    const key = `step:${s}`;
    const state = stepState(s, cur, kind);
    const n: Node = { label: stepLabel(ctx, s), state, key, ms: markMs(t, key, ctx.o.now) };
    if (state === "problem" && kind !== undefined) {
      n.ms = ctx.o.now - redSince(t, kind, ctx.o.now);
    }
    if (s === STEP.review && t.rounds >= 2 && state !== "done") {
      n.color = "warning";
    }
    return n;
  });
  return red === undefined ? { nodes } : { nodes, red };
};

const stageNodes = (flow: FlowState): Node[] => {
  const at = STAGES.indexOf(flow.stage);
  const task = flow.step !== undefined && flow.task !== undefined ? ` ${flow.task.id}` : "";
  return STAGES.map((s, i): Node => {
    if (i === at) {
      return { label: `${s.toUpperCase()}${task}`, state: "run", glyph: "▶" };
    }
    return { label: s, state: i < at ? "done" : "pending" };
  });
};

/** The owner item, hung under the current stage as `owner now:`. Two rows when wide, one when compact. */
const ownerRows = (flow: FlowState, stageCols: number[], ctx: Ctx): Row[] => {
  const item = flow.owner[0];
  if (item === undefined) {
    return [];
  }
  const label = "◇ owner now:";
  const tail = shorten(item, ctx.o.width - 8 - label.length);
  const line = `${label} ${tail}`;
  if (ctx.o.width < WIDE) {
    return [row("owner", ["warning", label], [undefined, ` ${tail}`])];
  }
  const col = hang(stageCols[STAGES.indexOf(flow.stage)] ?? 0, `╰┄▶ ${line}`, ctx);
  return [
    row("owner", pad(col), ["muted", "┆"]),
    row("owner", pad(col), ["muted", "╰┄▶ "], ["warning", label], [undefined, ` ${tail}`]),
  ];
};

const backEdge = (cur: number, col: number, ctx: Ctx): Row[] => {
  const fixing = cur === STEP.fix;
  const c: Color = fixing ? "accent" : "muted";
  return [
    row("back", pad(col), [c, "│"], pad(8), [c, "▲ findings → fix, re-review"]),
    row(
      "back",
      pad(col),
      [c, "╰▶ "],
      fixing ? ["accent", `${liveGlyph(ctx)} fix`] : ["muted", "○ fix"],
      [c, " ╯"],
    ),
  ];
};

/** While a fix runs the compact chain shows it as the current node, with review as the next one. */
const withFix = (nodes: Node[], cur: number, ctx: Ctx): Node[] => {
  if (cur !== STEP.fix) {
    return nodes;
  }
  const fix: Node = {
    label: "fix",
    state: "run",
    key: `step:${STEP.fix}`,
    ms: markMs(ctx.inp.t, `step:${STEP.fix}`, ctx.o.now),
  };
  return nodes.flatMap((n) =>
    n.key === `step:${STEP.review}` ? [fix, { ...n, state: "next" as const }] : [n],
  );
};

/** 80 columns: the stages fold to one node, then the loop; done and pending nodes fold to fit. */
const compactRows = (flow: FlowState, ctx: Ctx, cur: number, reason: Reason | undefined): Row[] => {
  const { nodes, red } = loopNodes(ctx, cur);
  const at = STAGES.indexOf(flow.stage);
  const stage = stageNodes(flow).filter((_, i) => i === at);
  const sep: Seg = ["muted", " › "];
  const shown = withFix(nodes, cur, ctx);
  const inner = ctx.o.width - 4 - width([sep]);
  // The `✓ stages` fold goes before the current or next node would be cut.
  const must = width(
    chain(
      shown.filter((n) => n.state !== "done" && n.state !== "pending"),
      true,
      ctx,
    ).segs,
  );
  const full = chain([{ label: "stages", state: "done" }, ...stage], false, ctx);
  const head = must > inner - width(full.segs) ? chain(stage, false, ctx) : full;
  const tail = fitChain(shown, inner - width(head.segs), true, ctx);
  return [
    row("main", ...head.segs, sep, ...tail.segs),
    ...(reason === undefined
      ? []
      : [row("main", [reason.color, `╰ ${shorten(reason.text, ctx.o.width - 6)}`])]),
    ...ownerRows(flow, [], ctx),
    expectRow(red?.expect ?? expectFor(cur, flow.base), 0, ctx),
  ];
};

/** Intake, stack, design, setup and release: the stage chain, the owner branch and what comes next. */
const stageOnlyRows = (flow: FlowState, ctx: Ctx): Row[] => {
  const top = fitChain(stageNodes(flow), ctx.o.width - 4, false, ctx);
  return [
    row("main", ...top.segs),
    ...ownerRows(flow, top.cols, ctx),
    expectRow(
      flow.next,
      flow.owner.length > 0 ? 0 : (top.cols[STAGES.indexOf(flow.stage)] ?? 0),
      ctx,
    ),
  ];
};

export const kitRows = (flow: FlowState, ctx: Ctx, reason: Reason | undefined): Row[] => {
  const cur = ctx.inp.t.curStep;
  if (flow.step === undefined || cur === undefined) {
    return stageOnlyRows(flow, ctx);
  }
  if (ctx.o.width < WIDE) {
    return compactRows(flow, ctx, cur, reason);
  }
  const inner = ctx.o.width - 4;
  const { nodes, red } = loopNodes(ctx, cur);
  const top = fitChain(stageNodes(flow), inner, false, ctx);
  const loop = fitChain(nodes, inner - LOOP_PREFIX, true, ctx);
  const col = LOOP_PREFIX + (loop.cols[chainIdx(cur)] ?? 0);
  const back = cur === STEP.review || cur === STEP.fix || ctx.inp.t.rounds > 0;
  return [
    row("main", ...top.segs),
    ...ownerRows(flow, top.cols, ctx),
    row("main", ["muted", "loop ╰▶ "], ...loop.segs),
    ...(back ? backEdge(cur, col, ctx) : []),
    ...(reason === undefined
      ? []
      : [row("main", pad(hang(col, `╰ ${reason.text}`, ctx)), [reason.color, `╰ ${reason.text}`])]),
    expectRow(red?.expect ?? expectFor(cur, flow.base), col, ctx),
  ];
};
