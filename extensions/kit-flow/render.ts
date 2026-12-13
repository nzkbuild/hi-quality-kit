/** Panel lines from tracker + repo state + width + time. Pure: no clock, no I/O. */
import { STEPS } from "./model";
import type { FlowState } from "./model";
import { currentTool, todoTotal } from "./tracker";
import type { Tone, Tracker } from "./tracker";
import {
  ago,
  clock,
  cols,
  cut,
  etaText,
  join,
  pad,
  paintSegs,
  row,
  shorten,
  spinnerFrame,
  usd,
  width,
} from "./draw";
import type { Ctx, Inputs, Opts, Row, Seg } from "./draw";
import { kitRows, reasonOf } from "./kit-view";
import type { Reason } from "./kit-view";
import { progressOf, stepOf, todoCounts } from "./progress";
import type { Progress } from "./progress";
import { todoRows } from "./todo-view";

const CAP = 8;
/** Optional row groups, dropped in this order when the content is over the cap; the owner branch goes last. */
const DROP = ["back", "agent", "last", "expect", "owner"] as const;
const HIDDEN_NAME = {
  back: "fix loop",
  agent: "agent",
  last: "last event",
  expect: "expect",
  owner: "owner",
};

const MARK: Record<Tone, Seg> = {
  ok: ["success", "✓"],
  fail: ["error", "✗"],
  expected: ["muted", "○"],
};

const lastRow = (t: Tracker, o: Opts): Row | undefined => {
  const l = t.last;
  if (l === undefined) {
    return undefined;
  }
  const retry =
    l.tone === "fail" && l.label === "prove" && t.prove.attempts >= 2
      ? ` · attempt ${t.prove.attempts}`
      : "";
  return {
    ...row("last", ["muted", "last "], MARK[l.tone], [undefined, ` ${l.label}  ${l.text}${retry}`]),
    right: ["muted", ago(o.now - l.at)],
  };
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
    ...((inp.model ?? t.model) === undefined ? [] : [`${inp.model ?? t.model} main`]),
    ...(inp.thinking === undefined ? [] : [inp.thinking]),
    ...toolText,
    ...(t.tokPerSec === undefined ? [] : [`${Math.round(t.tokPerSec)} tok/s`]),
  ];
  if (bits.length === 0) {
    return undefined;
  }
  return row(
    "agent",
    ["accent", `${spinnerFrame(o.now, o.animate && inp.t.ask === undefined)} `],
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

/** The title clock reads `now`, but stops at the idle time once everything is done. */
const endOf = (inp: Inputs, p: Progress, o: Opts): number => {
  const settled = !inp.t.running && p.total > 0 && p.done === p.total;
  return settled ? (inp.t.stoppedAt ?? o.now) : o.now;
};

const titleParts = ({ inp, o }: Ctx, reason: Reason | undefined): Record<string, Seg[]> => {
  const p = progressOf(inp, o.now);
  const started = inp.t.startedAt;
  const tagged = reason?.tag !== undefined;
  const elapsed =
    started === undefined || tagged ? [] : [["muted", clock(endOf(inp, p, o) - started)] as Seg];
  return {
    bar: [
      ...barSegs(p.pct, reason?.color === "error", o),
      [undefined, ` ${p.approx ? "~" : ""}${p.pct}%`],
    ],
    eta: p.etaMs === undefined || tagged ? [] : [["muted", etaText(p.etaMs)]],
    count: [["muted", `${p.done}/${p.total}`]],
    tag: tagged && reason !== undefined ? [[reason.color, reason.tag ?? ""]] : [],
    clock: elapsed,
    ctx: inp.ctxPct === undefined ? [] : [["muted", `ctx ${Math.round(inp.ctxPct)}%`]],
    cost: [["muted", usd(inp.t.cost)]],
  };
};

/** Top border: title left, progress right; the right side loses ctx and cost first, then durations, then the bar. */
const titleBar = (title: string, ctx: Ctx, reason: Reason | undefined): Seg[] => {
  const parts = titleParts(ctx, reason);
  const room = ctx.o.width - 8 - cols(title);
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

/** A box row; the `right` segment is shown only when it fits beside the text. */
const boxRow = ({ segs, right }: Row, inner: number): Seg[] => {
  const tail = right !== undefined && width(segs) + cols(right[1]) + 1 <= inner ? right : undefined;
  const body =
    tail === undefined
      ? cut(segs, inner)
      : [...segs, pad(inner - width(segs) - cols(tail[1])), tail];
  return [["muted", "│ "], ...body, pad(inner - width(body)), ["muted", " │"]];
};

/** `hidden` names what the height cap dropped, shown on the bottom border: `… +2 fix loop`. */
const boxed = (rows: Row[], top: Seg[], hidden: string, o: Opts): Seg[][] => {
  const tail = hidden === "" ? "" : ` … +${hidden} `;
  const dashes = "─".repeat(Math.max(0, o.width - 2 - cols(tail)));
  return [top, ...rows.map((r) => boxRow(r, o.width - 4)), [["muted", `╰${dashes}${tail}╯`]]];
};

/** Drops optional row groups, in `DROP` order, until the content fits the height cap. */
const fit = (rows: Row[]): { rows: Row[]; hidden: string } => {
  let kept = rows;
  const hidden: string[] = [];
  for (const g of DROP) {
    if (kept.length <= CAP) {
      break;
    }
    const n = kept.filter((r) => r.g === g).length;
    if (n > 0) {
      hidden.push(`${n} ${HIDDEN_NAME[g]}`);
    }
    kept = kept.filter((r) => r.g !== g);
  }
  return { rows: kept, hidden: hidden.join(", ") };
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
  const reason = reasonOf(ctx);
  const main = flow === undefined ? todoRows(ctx, reason) : kitRows(flow, ctx, reason);
  const extra = [lastRow(t, o), agentRow(inp, o)].filter((r): r is Row => r !== undefined);
  const { rows, hidden } = fit([...main, ...extra]);
  const title = shorten(titleOf(flow, t), Math.floor(o.width / 2));
  return boxed(rows, titleBar(title, ctx, reason), hidden, o).map((l) => paintSegs(l, o));
};

/** Terminal tab title: `hqk · 1.3 prove`. */
export const titleLine = (flow: FlowState, t: Tracker): string => {
  const step = flow.step === undefined ? "" : ` ${STEPS[stepOf(flow, t).cur - 1]}`;
  return `hqk · ${flow.task?.id ?? flow.stage}${step}`;
};
