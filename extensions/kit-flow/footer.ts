/** The status line under the editor. It keeps the percent, cost and the one thing that needs the owner. */
import { STEPS } from "./model";
import type { FlowState } from "./model";
import { currentTool, openPhaseIndex, todoTotal } from "./tracker";
import { clock, cols, cut, join, liveGlyph, markMs, paintSegs, shorten, usd } from "./draw";
import type { Ctx, Inputs, Opts, Seg } from "./draw";
import { reasonOf } from "./kit-view";
import { progressOf, stepAfter, stepOf } from "./progress";
import type { Progress } from "./progress";

type Foot = Opts & { panel: boolean };
type Parts = { p: Progress; pct: string; hint: string };
/** Longest owner or next text in the footer. */
const BRIEF = 40;
/** The footer lead keeps at least this many columns. */
const LEAD_MIN = 12;

const plainSession = (ctx: Ctx): Seg[] => {
  const { inp } = ctx;
  const { t } = inp;
  const tool = currentTool(t)?.name;
  const bits = [
    ...(t.running ? [inp.model ?? t.model ?? ""] : []),
    ...(tool === undefined ? [] : [tool]),
    usd(t.cost),
    ...(inp.ctxPct === undefined ? [] : [`ctx ${Math.round(inp.ctxPct)}%`]),
  ].filter((b) => b !== "");
  const head: Seg[] = t.running ? [["accent", `${liveGlyph(ctx)} `]] : [];
  return join([
    [...head, [undefined, "no todo"]],
    ...bits.map((b): Seg[] => [["muted", b]]),
    [["muted", "/flow"]],
  ]);
};

/**
 * The footer from its lead and the parts that must stay: the percent and the count come right after
 * the lead, the hint before the long texts. The lead is shortened to what is left, so the percent is
 * never the part that gets cut.
 */
const assemble = (lead: Seg, rest: Seg[][], { pct, p }: Parts, ctx: Ctx): Seg[] => {
  const keep: Seg[][] = [[["muted", pct]], [["muted", `${p.done}/${p.total}`]]];
  const keepWidth = keep.reduce((sum, seg) => sum + cols(seg[0]?.[1] ?? "") + 3, 0);
  const room = Math.max(LEAD_MIN, ctx.o.width - keepWidth - 3);
  const [color, text] = lead;
  return join([[[color, shorten(text, room)]], ...keep, ...rest]);
};

const todoSession = (ctx: Ctx, parts: Parts): Seg[] => {
  const { inp, o } = ctx;
  const { t } = inp;
  const cur = t.todos[openPhaseIndex(t.todos)];
  const live = cur?.tasks.find((k) => k.status === "in_progress");
  const elapsed =
    live === undefined ? undefined : markMs(t, `t:${cur?.name ?? ""}/${live.content}`, o.now);
  const what = `${live?.content ?? cur?.name ?? "done"}${elapsed === undefined ? "" : ` ${clock(elapsed)}`}`;
  const lead: Seg =
    t.ask === undefined
      ? ["accent", `${t.running ? liveGlyph(ctx) : "✓"} ${what}`]
      : ["warning", `◇ needs you ${clock(o.now - t.ask.since)}`];
  return assemble(
    lead,
    [
      ...(cur === undefined ? [] : [[["muted", cur.name]] as Seg[]]),
      [["muted", usd(t.cost)]],
      [["muted", parts.hint]],
    ],
    parts,
    ctx,
  );
};

/** The plain lead: spinner, task, step, how long it has run and what comes after. */
const stepLead = (flow: FlowState, ctx: Ctx): Seg => {
  const { t } = ctx.inp;
  const id = flow.task?.id ?? flow.stage;
  if (flow.step === undefined) {
    return ["accent", `${liveGlyph(ctx)} ${id}`];
  }
  const { cur } = stepOf(flow, t);
  const e = markMs(t, `step:${cur}`, ctx.o.now);
  const after = stepAfter(cur);
  const next = after === 0 ? "" : ` → ${STEPS[after - 1] ?? ""}`;
  const head = `${liveGlyph(ctx)} ${id} ${STEPS[cur - 1] ?? ""}`;
  return ["accent", `${head}${e === undefined ? "" : ` ${clock(e)}`}${next}`];
};

/** Owner text in the footer: `owner now: …`, `owner at release: …`, or `owner: nothing`. */
const ownerText = (flow: FlowState): string => {
  const item = flow.owner[0];
  if (item === undefined) {
    return "owner: nothing";
  }
  const when = item.at === flow.stage ? "now" : `at ${item.at}`;
  return `owner ${when}: ${shorten(item.text, BRIEF)}`;
};

const kitSession = (flow: FlowState, ctx: Ctx, parts: Parts): Seg[] => {
  const reason = reasonOf(ctx);
  const lead: Seg = reason?.foot === undefined ? stepLead(flow, ctx) : [reason.color, reason.foot];
  const next: Seg[][] =
    flow.step === undefined ? [[["muted", `next: ${shorten(flow.next, BRIEF)}`]]] : [];
  return assemble(
    lead,
    [
      [["muted", usd(ctx.inp.t.cost)]],
      [["muted", parts.hint]],
      ...next,
      [["muted", ownerText(flow)]],
    ],
    parts,
    ctx,
  );
};

/** The footer, built at `o.width`: the long texts at the end are what gets cut, never the percent or the hint. */
export const footerLine = (inp: Inputs, o: Foot): string => {
  const { flow, t } = inp;
  const ctx: Ctx = { inp, o };
  const p = progressOf(inp);
  const parts: Parts = {
    p,
    pct: `${p.approx ? "~" : ""}${p.pct}%`,
    hint: o.panel ? "/flow hides" : "/flow shows",
  };
  let segs: Seg[];
  if (flow !== undefined) {
    segs = kitSession(flow, ctx, parts);
  } else if (todoTotal(t.todos) === 0) {
    segs = plainSession(ctx);
  } else {
    segs = todoSession(ctx, parts);
  }
  return paintSegs(cut(segs, o.width), o);
};
