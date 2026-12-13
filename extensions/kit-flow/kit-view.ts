/** Kit-project rows: the IPD stage chain, the task-loop chain, owner branch, back-edge, expect. */
import { STAGES, STEPS } from "./model";
import type { FlowState } from "./model";
import { CHAIN, chainIdx, stepAfter, stepOf } from "./progress";
import { chain, clock, cols, liveGlyph, markMs, pad, row } from "./draw";
import type { Color, Ctx, Node, NodeState, Row } from "./draw";

const EXPECT: Record<number, string> = {
  1: "branch feat/<task> from staging",
  2: "write the failing test first",
  3: "bun run check and tests green",
  4: "review the committed HEAD",
  5: "clean → PR, CI runs",
  6: "re-run check, then re-review",
  7: "CI green, then tell the owner",
  8: "Now / Next / Needs you",
};
const FIX_FIRST = "fix the errors, re-run bun run check, then review";
const WIDE = 100;

/** Why the flow needs attention. `tag` is the short title-bar text, `foot` the footer lead. */
export type Reason = {
  color: Color;
  text: string;
  tag: string | undefined;
  foot: string | undefined;
};

const proveFoot = ({ inp, o }: Ctx): string => {
  const { t, flow } = inp;
  const { cur } = flow === undefined ? { cur: 4 } : stepOf(flow, t);
  const id = flow?.task?.id ?? flow?.stage ?? "";
  const attempt = t.prove.attempts >= 2 ? ` · attempt ${t.prove.attempts}` : "";
  const head = `⚠ ${id} ${STEPS[cur - 1] ?? ""} blocked ${clock(o.now - t.prove.at)}`;
  return `${head} · ${t.prove.detail}${attempt}`;
};

/** Why the flow needs attention, most urgent first: an open ask, a guard block, a red check, a strand. */
export const reasonOf = (ctx: Ctx, problem: boolean): Reason | undefined => {
  const { inp, o } = ctx;
  const { t, flow } = inp;
  if (t.ask !== undefined) {
    const e = clock(o.now - t.ask.since);
    const tag = `◇ needs you ${e}`;
    return { color: "warning", text: `${tag}: ${t.ask.text}`, tag, foot: `${tag} · ${t.ask.text}` };
  }
  if (t.activeBlock !== undefined) {
    const n = t.blocks.get(t.activeBlock) ?? 1;
    const text = `⚠ blocked ${n}x: ${t.activeBlock}`;
    return { color: "error", text, tag: `⚠ blocked ${n}x`, foot: text };
  }
  if (problem) {
    const tag = `⚠ blocked ${clock(o.now - t.prove.at)}`;
    return { color: "error", text: t.prove.detail, tag, foot: proveFoot(ctx) };
  }
  if (flow?.stranded === undefined) {
    return undefined;
  }
  return { color: "warning", text: `⚠ ${flow.stranded}`, tag: undefined, foot: undefined };
};

const stepLabel = ({ inp }: Ctx, s: number): string => {
  const { t } = inp;
  if (s === 5 && t.rounds > 0) {
    return `review ${t.rounds + 1}/2`;
  }
  if (s === 7 && t.pr !== undefined) {
    const n = t.pr.n === undefined ? "" : ` #${t.pr.n}`;
    return `PR${n}${t.pr.ci === undefined ? "" : ` ci ${t.pr.ci}`}`;
  }
  return STEPS[s - 1] ?? "";
};

/** While a check is red nothing is "next": review waits for the fix. */
const stepState = (s: number, cur: number, problem: boolean): NodeState => {
  if (s === stepAfter(cur) && !problem) {
    return "next";
  }
  if (cur === 6 ? s < 5 : s < cur) {
    return "done";
  }
  if (s === cur) {
    return problem ? "problem" : "run";
  }
  return "pending";
};

const loopNodes = (flow: FlowState, ctx: Ctx): { nodes: Node[]; cur: number; problem: boolean } => {
  const { t } = ctx.inp;
  const { cur, problem } = stepOf(flow, t);
  const nodes = CHAIN.map((s): Node => {
    const key = `step:${s}`;
    const state = stepState(s, cur, problem);
    const n: Node = { label: stepLabel(ctx, s), state, key, ms: markMs(t, key, ctx.o.now) };
    if (state === "problem") {
      n.ms = ctx.o.now - t.prove.at;
    }
    if (s === 5 && t.rounds >= 2 && state !== "done") {
      n.color = "warning";
    }
    return n;
  });
  return { nodes, cur, problem };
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

/** The owner branch: two rows under the release node when wide, one row when compact. */
const ownerRows = (flow: FlowState, col: number, wide: boolean): Row[] => {
  const text = flow.owner[0];
  if (text === undefined) {
    return [];
  }
  const owner = row("owner", ["warning", "◇ owner:"], [undefined, ` ${text}`]);
  if (!wide) {
    return [owner];
  }
  return [
    row("owner", pad(col), ["muted", "┆"]),
    row("owner", pad(col), ["muted", "╰┄▶ "], ...owner.segs),
  ];
};

const backEdge = (cur: number, col: number, ctx: Ctx): Row[] => {
  const fixing = cur === 6;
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

/** Column for a row that hangs under a node: moved left when its text would not fit to the right. */
const hang = (col: number, text: string, ctx: Ctx): number =>
  Math.max(0, Math.min(col, ctx.o.width - 4 - cols(text)));

const expectRow = (text: string, col: number, ctx: Ctx): Row =>
  row(
    "expect",
    pad(hang(col, `╰ expect: ${text}`, ctx)),
    ["accent", "╰ expect: "],
    [undefined, text],
  );

/** 80 columns: the stages fold to one node and the loop shows previous, current, next and the last step. */
const compactRows = (flow: FlowState, ctx: Ctx, reason: Reason | undefined): Row[] => {
  const { nodes, cur, problem } = loopNodes(flow, ctx);
  const idx = chainIdx(cur);
  const loop = stageNodes(flow)[STAGES.indexOf("loop")] ?? { label: "LOOP", state: "run" };
  const picks = [nodes[idx - 1], nodes[idx], nodes.find((n) => n.state === "next"), nodes.at(-1)];
  const shown = picks.filter((n, i): n is Node => n !== undefined && picks.indexOf(n) === i);
  const head = chain([{ label: "stages", state: "done" }, loop], false, ctx);
  const tail = chain(shown, true, ctx);
  return [
    row("main", ...head.segs, ["muted", " ▸ "], ...tail.segs),
    ...(reason === undefined
      ? ownerRows(flow, 0, false)
      : [row("main", [reason.color, `╰ ${reason.text}`])]),
    expectRow(problem ? FIX_FIRST : (EXPECT[cur] ?? ""), 0, ctx),
  ];
};

/** Intake, stack, design, setup and release: the stage chain, the owner branch and what comes next. */
const stageOnlyRows = (flow: FlowState, ctx: Ctx): Row[] => {
  const top = chain(stageNodes(flow), false, ctx);
  const wide = ctx.o.width >= WIDE;
  return [
    row("main", ...top.segs),
    ...ownerRows(flow, top.cols.at(-1) ?? 0, wide),
    expectRow(flow.next, top.cols[STAGES.indexOf(flow.stage)] ?? 0, ctx),
  ];
};

export const kitRows = (flow: FlowState, ctx: Ctx, reason: Reason | undefined): Row[] => {
  if (flow.step === undefined) {
    return stageOnlyRows(flow, ctx);
  }
  if (ctx.o.width < WIDE) {
    return compactRows(flow, ctx, reason);
  }
  const { nodes, cur, problem } = loopNodes(flow, ctx);
  const top = chain(stageNodes(flow), false, ctx);
  const loop = chain(nodes, true, ctx);
  const col = 8 + (loop.cols[chainIdx(cur)] ?? 0);
  const back = cur === 5 || cur === 6 || ctx.inp.t.rounds > 0;
  return [
    row("main", ...top.segs),
    ...(reason === undefined ? ownerRows(flow, top.cols.at(-1) ?? 0, true) : []),
    row("main", ["muted", "loop ╰▶ "], ...loop.segs),
    ...(reason === undefined && back ? backEdge(cur, col, ctx) : []),
    ...(reason === undefined
      ? []
      : [row("main", pad(hang(col, `╰ ${reason.text}`, ctx)), [reason.color, `╰ ${reason.text}`])]),
    expectRow(problem ? FIX_FIRST : (EXPECT[cur] ?? ""), col, ctx),
  ];
};
