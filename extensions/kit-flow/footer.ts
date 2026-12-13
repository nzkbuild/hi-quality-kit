/** The status line under the editor. It keeps the percent, cost and the one thing that needs the owner. */
import { STEPS } from "./model";
import type { FlowState } from "./model";
import { currentTool, isDone, todoTotal } from "./tracker";
import { clock, cut, join, markMs, paintSegs, spinnerFrame } from "./draw";
import type { Ctx, Inputs, Opts, Seg } from "./draw";
import { reasonOf } from "./kit-view";
import { progressOf, stepAfter, stepOf } from "./progress";

type Foot = Opts & { panel: boolean };

const plainSession = ({ inp }: Ctx, spin: string): Seg[] => {
  const { t } = inp;
  const bits = [
    ...(t.running ? [inp.model ?? t.model ?? ""] : []),
    ...(currentTool(t) === undefined ? [] : [currentTool(t)?.name ?? ""]),
    `$${t.cost.toFixed(2)}`,
    ...(inp.ctxPct === undefined ? [] : [`ctx ${Math.round(inp.ctxPct)}%`]),
  ].filter((b) => b !== "");
  const head: Seg[] = t.running ? [["accent", `${spin} `]] : [];
  return join([
    [...head, [undefined, "no todo"]],
    ...bits.map((b): Seg[] => [["muted", b]]),
    [["muted", "/flow"]],
  ]);
};

const todoSession = ({ inp, o }: Ctx, hint: string, pct: string): Seg[] => {
  const { t } = inp;
  const p = progressOf(inp, o.now);
  const cur = t.todos.find((ph) => !ph.tasks.every((k) => isDone(k.status)));
  const live = cur?.tasks.find((k) => k.status === "in_progress");
  const elapsed =
    live === undefined ? undefined : markMs(t, `t:${cur?.name ?? ""}/${live.content}`, o.now);
  const glyph = t.running ? spinnerFrame(o.now, o.animate) : "✓";
  const what = `${live?.content ?? cur?.name ?? "done"}${elapsed === undefined ? "" : ` ${clock(elapsed)}`}`;
  const lead: Seg =
    t.ask === undefined
      ? ["accent", `${glyph} ${what}`]
      : ["warning", `◇ needs you ${clock(o.now - t.ask.since)}`];
  return join([
    [lead],
    [["muted", `${p.done}/${p.total}`]],
    [["muted", pct]],
    ...(cur === undefined ? [] : [[["muted", cur.name]] as Seg[]]),
    [["muted", `$${t.cost.toFixed(2)}`]],
    [["muted", hint]],
  ]);
};

const kitLead = (flow: FlowState, ctx: Ctx, problem: boolean): Seg[] => {
  const { inp, o } = ctx;
  const { t } = inp;
  const id = flow.task?.id ?? flow.stage;
  const { cur } = stepOf(flow, t);
  const name = flow.step === undefined ? "" : (STEPS[cur - 1] ?? "");
  if (t.ask !== undefined) {
    return [["warning", `◇ needs you ${clock(o.now - t.ask.since)} · ${t.ask.text}`]];
  }
  if (problem) {
    const attempt = t.prove.attempts >= 2 ? ` · attempt ${t.prove.attempts}` : "";
    return [
      [
        "error",
        `⚠ ${id} ${name} blocked ${clock(o.now - t.prove.at)} · ${t.prove.detail}${attempt}`,
      ],
    ];
  }
  const e = flow.step === undefined ? undefined : markMs(t, `step:${cur}`, o.now);
  const after = stepAfter(cur);
  const next = flow.step === undefined || after === 0 ? "" : ` → ${STEPS[after - 1] ?? ""}`;
  const glyph = t.running ? spinnerFrame(o.now, o.animate) : "▶";
  const text = `${glyph} ${id} ${name}`.trim();
  return [["accent", `${text}${e === undefined ? "" : ` ${clock(e)}`}${next}`]];
};

const kitSession = (flow: FlowState, ctx: Ctx, hint: string, pct: string): Seg[] => {
  const { inp, o } = ctx;
  const p = progressOf(inp, o.now);
  const problem = flow.step !== undefined && stepOf(flow, inp.t).problem;
  const reason = reasonOf(ctx, problem);
  const block: Seg[][] =
    reason?.color === "error" && !problem ? [[["error", reason.tag ?? ""]]] : [];
  return join([
    kitLead(flow, ctx, problem),
    ...block,
    [["muted", pct]],
    [["muted", `${p.done}/${p.total}`]],
    [["muted", `$${inp.t.cost.toFixed(2)}`]],
    [["muted", `owner: ${flow.owner[0] ?? "nothing"}`]],
    [["muted", hint]],
  ]);
};

export const footerLine = (inp: Inputs, o: Foot): string => {
  const { flow, t } = inp;
  const ctx: Ctx = { inp, o };
  const hint = o.panel ? "/flow hides" : "/flow shows";
  const p = progressOf(inp, o.now);
  const pct = `${p.approx ? "~" : ""}${p.pct}%`;
  let segs: Seg[];
  if (flow !== undefined) {
    segs = kitSession(flow, ctx, hint, pct);
  } else if (todoTotal(t.todos) === 0) {
    segs = plainSession(ctx, spinnerFrame(o.now, o.animate));
  } else {
    segs = todoSession(ctx, hint, pct);
  }
  return paintSegs(cut(segs, o.width), o);
};
