/** Kit-project rows: the IPD stage chain, the task-loop chain, owner branch, back-edge, expect. */
import { STAGES, STEPS } from "./model";
import type { FlowState } from "./model";
import { CHAIN, stepAfter, stepOf } from "./progress";
import { chain, clock, markMs, pad, row, spinnerFrame } from "./draw";
import type { Color, Ctx, Node, NodeState, Row, Seg } from "./draw";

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
const OWNER_AT = 100;

export type Reason = { color: Color; text: string; tag: string | undefined };

/** Why the flow needs attention, most urgent first: an open ask, a guard block, a red check, a strand. */
export const reasonOf = ({ inp, o }: Ctx, problem: boolean): Reason | undefined => {
  const { t, flow } = inp;
  if (t.ask !== undefined) {
    const e = clock(o.now - t.ask.since);
    return { color: "warning", text: `◇ needs you ${e}: ${t.ask.text}`, tag: `◇ needs you ${e}` };
  }
  if (t.activeBlock !== undefined) {
    const n = t.blocks.get(t.activeBlock) ?? 1;
    return { color: "error", text: `⚠ blocked ${n}x: ${t.activeBlock}`, tag: `⚠ blocked ${n}x` };
  }
  if (problem) {
    return { color: "error", text: t.prove.detail, tag: `⚠ blocked ${clock(o.now - t.prove.at)}` };
  }
  if (flow?.stranded === undefined) {
    return undefined;
  }
  return { color: "warning", text: `⚠ ${flow.stranded}`, tag: undefined };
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

const stepState = (s: number, cur: number, problem: boolean): NodeState => {
  if (s === stepAfter(cur)) {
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

const loopNodes = (flow: FlowState, ctx: Ctx): { nodes: Node[]; cur: number } => {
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
  return { nodes, cur };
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

const ownerRows = (flow: FlowState, col: number): Row[] => {
  const text = flow.owner[0];
  if (text === undefined) {
    return [];
  }
  return [
    row("owner", pad(col), ["muted", "┆"]),
    row("owner", pad(col), ["muted", "╰┄▶ "], ["warning", "◇ owner:"], [undefined, ` ${text}`]),
  ];
};

const backEdge = (cur: number, col: number, { o }: Ctx): Row[] => {
  const fixing = cur === 6;
  const c: Color = fixing ? "accent" : "muted";
  const fix: Seg = fixing
    ? ["accent", `${spinnerFrame(o.now, o.animate)} fix`]
    : ["muted", "○ fix"];
  return [
    row("back", pad(col), [c, "│"], pad(8), [c, "▲ findings → fix, re-review"]),
    row("back", pad(col), [c, "╰▶ "], fix, [c, " ╯"]),
  ];
};

/** 80 columns: the stages fold to one node and the loop shows previous, current, next and the last step. */
const compactRows = (flow: FlowState, ctx: Ctx, reason: Reason | undefined): Row[] => {
  const { nodes, cur } = loopNodes(flow, ctx);
  const idx = Math.max(0, CHAIN.indexOf(cur === 6 ? 5 : cur));
  const loop = stageNodes(flow)[STAGES.indexOf("loop")] ?? { label: "LOOP", state: "run" };
  const picks = [nodes[idx - 1], nodes[idx], nodes.find((n) => n.state === "next"), nodes.at(-1)];
  const shown = picks.filter((n, i): n is Node => n !== undefined && picks.indexOf(n) === i);
  const head = chain([{ label: "stages", state: "done" }, loop], false, ctx);
  const tail = chain(shown, true, ctx);
  return [
    row("main", ...head.segs, ["muted", " ▸ "], ...tail.segs),
    ...(reason === undefined ? [] : [row("main", [reason.color, `╰ ${reason.text}`])]),
    row("expect", ["accent", "╰ expect: "], [undefined, EXPECT[cur] ?? ""]),
  ];
};

const stageOnlyRows = (flow: FlowState, ctx: Ctx, compact: boolean): Row[] => {
  const top = chain(stageNodes(flow), false, ctx);
  return [row("main", ...top.segs), ...(compact ? [] : ownerRows(flow, top.cols.at(-1) ?? 0))];
};

export const kitRows = (flow: FlowState, ctx: Ctx, reason: Reason | undefined): Row[] => {
  const compact = ctx.o.width < OWNER_AT;
  if (flow.step === undefined) {
    return stageOnlyRows(flow, ctx, compact);
  }
  if (compact) {
    return compactRows(flow, ctx, reason);
  }
  const { nodes, cur } = loopNodes(flow, ctx);
  const top = chain(stageNodes(flow), false, ctx);
  const loop = chain(nodes, true, ctx);
  const idx = Math.max(0, CHAIN.indexOf(cur === 6 ? 5 : cur));
  const col = 8 + (loop.cols[idx] ?? 0);
  const back = cur === 5 || cur === 6 || ctx.inp.t.rounds > 0;
  const quiet = reason === undefined;
  return [
    row("main", ...top.segs),
    ...(quiet ? ownerRows(flow, top.cols.at(-1) ?? 0) : []),
    row("main", ["muted", "loop ╰▶ "], ...loop.segs),
    ...(quiet && back ? backEdge(cur, col, ctx) : []),
    ...(reason === undefined ? [] : [row("main", pad(col), [reason.color, `╰ ${reason.text}`])]),
    row("expect", pad(col), ["accent", "╰ expect: "], [undefined, EXPECT[cur] ?? ""]),
  ];
};
