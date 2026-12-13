/** The status line under the editor. It keeps the percent, cost and the one thing that needs the owner. */
import { STEPS } from "./model";
import type { FlowState } from "./model";
import { currentTool, openPhaseIndex, todoTotal } from "./tracker";
import { clip, clock, cols, cut, join, liveGlyph, markMs, paintSegs, usd } from "./draw";
import type { Ctx, Inputs, Opts, Seg } from "./draw";
import { reasonOf } from "./kit-view";
import { progressOf, stepAfter, stepOf } from "./progress";
import type { Progress } from "./progress";

type Foot = Opts & { panel: boolean };
type Parts = { p: Progress; pct: string; hint: string };
const BRIEF = 40;

/** A long text shortened to `BRIEF` columns, so the hint behind it stays on the line. */
const brief = (text: string): string => (cols(text) > BRIEF ? `${clip(text, BRIEF - 1)}…` : text);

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

const todoSession = (ctx: Ctx, { p, pct, hint }: Parts): Seg[] => {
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
  return join([
    [lead],
    [["muted", `${p.done}/${p.total}`]],
    [["muted", pct]],
    ...(cur === undefined ? [] : [[["muted", cur.name]] as Seg[]]),
    [["muted", usd(t.cost)]],
    [["muted", hint]],
  ]);
};

/** The plain lead: spinner, task, step, how long it has run and what comes after. */
const stepLead = (flow: FlowState, ctx: Ctx): Seg => {
  const { t } = ctx.inp;
  const id = flow.task?.id ?? flow.stage;
  const { cur } = stepOf(flow, t);
  if (flow.step === undefined) {
    return ["accent", `${liveGlyph(ctx)} ${id}`];
  }
  const e = markMs(t, `step:${cur}`, ctx.o.now);
  const after = stepAfter(cur);
  const next = after === 0 ? "" : ` → ${STEPS[after - 1] ?? ""}`;
  const head = `${liveGlyph(ctx)} ${id} ${STEPS[cur - 1] ?? ""}`;
  return ["accent", `${head}${e === undefined ? "" : ` ${clock(e)}`}${next}`];
};

const kitSession = (flow: FlowState, ctx: Ctx, { p, pct, hint }: Parts): Seg[] => {
  const { inp } = ctx;
  const problem = flow.step !== undefined && stepOf(flow, inp.t).problem;
  const reason = reasonOf(ctx, problem);
  const lead: Seg = reason?.foot === undefined ? stepLead(flow, ctx) : [reason.color, reason.foot];
  const next: Seg[][] = flow.step === undefined ? [[["muted", `next: ${brief(flow.next)}`]]] : [];
  return join([
    [lead],
    [["muted", pct]],
    [["muted", `${p.done}/${p.total}`]],
    [["muted", usd(inp.t.cost)]],
    ...next,
    [["muted", `owner: ${brief(flow.owner[0] ?? "nothing")}`]],
    [["muted", hint]],
  ]);
};

/** The footer, built at `o.width`: the long owner and next texts are what gets cut, never the percent. */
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
