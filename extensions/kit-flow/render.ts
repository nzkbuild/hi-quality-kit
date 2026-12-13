/** Panel lines from tracker + repo state + width + time. Pure: no clock, no I/O. */
import { STEPS } from "./model";
import type { FlowState } from "./model";
import { currentTool, todoTotal } from "./tracker";
import type { Tracker } from "./tracker";
import { ago, clock, cut, etaText, join, pad, paintSegs, row, spinnerFrame, width } from "./draw";
import type { Ctx, Inputs, Opts, Row, Seg } from "./draw";
import { kitRows, reasonOf } from "./kit-view";
import type { Reason } from "./kit-view";
import { progressOf, stepOf, todoCounts } from "./progress";
import { todoRows } from "./todo-view";

export { fadeStep, pulseHead, spinnerFrame } from "./draw";
export type { Inputs, Opts, Paint } from "./draw";
export { footerLine } from "./footer";
export { progressOf, stepOf } from "./progress";

const CAP = 8;
const DROP = ["owner", "back", "agent", "last", "expect"] as const;
/** Marks the segment that is right-aligned in its row. */
const RIGHT = "\u0000";

const lastRow = (t: Tracker, o: Opts): Row | undefined => {
  const l = t.last;
  if (l === undefined) {
    return undefined;
  }
  const retry =
    !l.ok && l.label === "prove" && t.prove.attempts >= 2 ? ` · attempt ${t.prove.attempts}` : "";
  return row(
    "last",
    ["muted", "last "],
    l.ok ? ["success", "✓"] : ["error", "✗"],
    [undefined, ` ${l.label}  ${l.text}${retry}`],
    ["muted", `${RIGHT}${ago(o.now - l.at)}`],
  );
};

const subText = (t: Tracker, now: number): string => {
  const subs = [...t.subs.values()].flat();
  const first = subs[0];
  if (first === undefined) {
    return "";
  }
  const model = first.model === undefined ? "" : `${first.model} `;
  return `  +${subs.length} sub: ${model}${first.name} ${clock(now - first.since)}`;
};

const agentRow = (inp: Inputs, o: Opts): Row | undefined => {
  const { t } = inp;
  if (!t.running) {
    return undefined;
  }
  const tool = currentTool(t);
  const toolText =
    tool === undefined
      ? []
      : [`${tool.name}${o.now - tool.since >= 1000 ? ` ${clock(o.now - tool.since)}` : ""}`];
  const bits = [
    `${inp.model ?? t.model ?? "model?"} main`,
    ...(inp.thinking === undefined ? [] : [inp.thinking]),
    ...toolText,
    ...(t.tokPerSec === undefined ? [] : [`${Math.round(t.tokPerSec)} tok/s`]),
  ];
  return row(
    "agent",
    ["accent", `${spinnerFrame(o.now, o.animate)} `],
    [undefined, bits.join(" · ")],
    ["muted", subText(t, o.now)],
  );
};

const barSegs = (pct: number, bad: boolean, o: Opts): Seg[] => {
  const filled = Math.round((pct / 100) * 8);
  return [
    ["accent", "█".repeat(Math.max(0, bad ? filled - 1 : filled))],
    ...(bad && filled > 0 ? [["error", "█"] as Seg] : []),
    ["muted", (o.plain ? "-" : "░").repeat(8 - filled)],
  ];
};

const VARIANTS = [
  ["bar", "eta", "count", "tag", "clock", "ctx", "cost"],
  ["bar", "eta", "count", "tag", "clock"],
  ["bar", "count", "tag"],
  ["bar", "count"],
  ["count"],
];

const titleParts = ({ inp, o }: Ctx, reason: Reason | undefined): Record<string, Seg[]> => {
  const p = progressOf(inp, o.now);
  const started = inp.t.startedAt;
  const tagged = reason?.tag !== undefined;
  const elapsed = started === undefined || tagged ? [] : [["muted", clock(o.now - started)] as Seg];
  return {
    bar: [
      ...barSegs(p.pct, reason?.color === "error", o),
      [undefined, ` ${p.approx ? "~" : ""}${p.pct}%`],
    ],
    eta: p.etaMs === undefined ? [] : [["muted", etaText(p.etaMs)]],
    count: [["muted", `${p.done}/${p.total}`]],
    tag: tagged && reason !== undefined ? [[reason.color, reason.tag ?? ""]] : [],
    clock: elapsed,
    ctx: inp.ctxPct === undefined ? [] : [["muted", `ctx ${Math.round(inp.ctxPct)}%`]],
    cost: [["muted", `$${inp.t.cost.toFixed(2)}`]],
  };
};

/** Top border: title left, progress right; the right side loses ctx and cost first, then durations, then the bar. */
const titleBar = (title: string, ctx: Ctx, reason: Reason | undefined): Seg[] => {
  const parts = titleParts(ctx, reason);
  const room = ctx.o.width - 8 - title.length;
  const built = VARIANTS.map((v) => join(v.map((k) => parts[k] ?? []).filter((s) => s.length > 0)));
  const right = built.find((segs) => width(segs) + 1 <= room) ?? built.at(-1) ?? [];
  const fill = Math.max(1, room - width(right));
  return [
    ["muted", "╭─ "],
    ["accent", title],
    ["muted", ` ${"─".repeat(fill)} `],
    ...right,
    ["muted", " ─╮"],
  ];
};

const boxRow = (segs: Seg[], inner: number): Seg[] => {
  const mark = segs.findIndex(([, text]) => text.startsWith(RIGHT));
  let body = segs;
  if (mark !== -1) {
    const left = segs.slice(0, mark);
    const [color, text] = segs[mark] ?? ["muted", RIGHT];
    const right = text.slice(1);
    body =
      width(left) + right.length + 1 > inner
        ? left
        : [...left, pad(inner - width(left) - right.length), [color, right]];
  }
  const fitted = cut(body, inner);
  return [["muted", "│ "], ...fitted, pad(inner - width(fitted)), ["muted", " │"]];
};

const boxed = (rows: Row[], top: Seg[], dropped: number, o: Opts): Seg[][] => {
  const tail = dropped > 0 ? ` … +${dropped} ` : "";
  const dashes = "─".repeat(Math.max(0, o.width - 2 - tail.length));
  return [top, ...rows.map((r) => boxRow(r.segs, o.width - 4)), [["muted", `╰${dashes}${tail}╯`]]];
};

/** Drops optional row groups (owner, back-edge, agent, last, expect) until the content fits the height cap. */
const fit = (rows: Row[]): { rows: Row[]; dropped: number } => {
  let kept = rows;
  let dropped = 0;
  for (const g of DROP) {
    if (kept.length <= CAP) {
      break;
    }
    dropped += kept.filter((r) => r.g === g).length;
    kept = kept.filter((r) => r.g !== g);
  }
  return { rows: kept, dropped };
};

const titleOf = (flow: FlowState | undefined, t: Tracker): string => {
  if (flow === undefined) {
    const { done, total } = todoCounts(t);
    return `todo · ${done}/${total}`;
  }
  if (flow.task === undefined || flow.step === undefined) {
    return `Now · ${flow.stage}`;
  }
  return `Phase ${flow.phase} · task ${flow.task.id} ${flow.task.title}`;
};

/** The panel as painted lines at `o.width`; empty when there is nothing to draw (plain session, no todo). */
export const panelLines = (inp: Inputs, o: Opts): string[] => {
  const { flow, t } = inp;
  if (flow === undefined && todoTotal(t.todos) === 0) {
    return [];
  }
  const ctx: Ctx = { inp, o };
  const problem = flow?.step !== undefined && stepOf(flow, t).problem;
  const reason = reasonOf(ctx, problem);
  const main = flow === undefined ? todoRows(ctx) : kitRows(flow, ctx, reason);
  const extra = [lastRow(t, o), agentRow(inp, o)].filter((r): r is Row => r !== undefined);
  const { rows, dropped } = fit([...main, ...extra]);
  const title = titleOf(flow, t).slice(0, Math.floor(o.width / 2));
  return boxed(rows, titleBar(title, ctx, reason), dropped, o).map((l) => paintSegs(l, o));
};

/** Terminal tab title: `hqk · 1.3 prove`. */
export const titleLine = (flow: FlowState): string =>
  `hqk · ${flow.task?.id ?? flow.stage}${flow.step === undefined ? "" : ` ${STEPS[flow.step - 1]}`}`;
