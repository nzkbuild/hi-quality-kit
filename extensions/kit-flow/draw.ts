/** Drawing primitives: segments, nodes, edges, time text. Pure: the time comes in with the options. */
import type { Tracker } from "./tracker";
import type { FlowState } from "./model";

export type Color = "success" | "accent" | "muted" | "warning" | "error";
export type Paint = (color: Color, text: string, bold?: boolean) => string;
export type Seg = [Color | undefined, string, (boolean | undefined)?];
export type NodeState = "done" | "run" | "next" | "pending" | "problem";
export type Node = {
  label: string;
  state: NodeState;
  /** Replaces the spinner on a running node. */
  glyph?: string;
  /** Elapsed (running) or duration (done), ms. */
  ms?: number | undefined;
  /** Tracker mark key, for the completion fade. */
  key?: string;
  color?: Color;
};
export type Inputs = {
  flow?: FlowState | undefined;
  t: Tracker;
  ctxPct?: number | undefined;
  model?: string | undefined;
  thinking?: string | undefined;
};
export type Opts = {
  width: number;
  now: number;
  /** False when static: no spinner, fade or pulse. */
  animate: boolean;
  /** NO_COLOR: state is carried by glyphs alone. */
  plain: boolean;
  paint: Paint;
};
export type Ctx = { inp: Inputs; o: Opts };
export type Group = "owner" | "back" | "agent" | "last" | "expect" | "main";
/** One panel row; `right` is a segment aligned to the right edge. */
export type Row = { g: Group; segs: Seg[]; right?: Seg };

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
export const spinnerFrame = (now: number, animate: boolean): string =>
  animate ? (SPINNER[Math.floor(now / 100) % SPINNER.length] ?? "▸") : "▸";
/** Two-step completion fade: steps 0 and 1 over 200 ms, then 2 (settled). */
export const fadeStep = (ageMs: number): 0 | 1 | 2 => {
  if (ageMs < 100) {
    return 0;
  }
  return ageMs < 200 ? 1 : 2;
};
/** Cell of the one-pass edge pulse head; undefined once 300 ms have passed. */
export const pulseHead = (ageMs: number): number | undefined =>
  ageMs < 300 ? Math.floor(ageMs / 100) : undefined;

export const clock = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const sec = String(s % 60).padStart(2, "0");
  if (s >= 3600) {
    return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${sec}`;
  }
  return `${Math.floor(s / 60)}:${sec}`;
};
export const etaText = (ms: number): string => {
  const s = Math.round(ms / 1000);
  if (s < 60) {
    return `~${s}s left`;
  }
  const m = Math.round(s / 60);
  return m < 60 ? `~${m}m left` : `~${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m left`;
};
export const ago = (ms: number): string => {
  if (ms < 2000) {
    return "just now";
  }
  return ms < 60_000 ? `${Math.floor(ms / 1000)}s ago` : `${clock(ms)} ago`;
};

/** Terminal columns of `text`: wide (CJK, emoji) characters take two. */
export const cols = (text: string): number => Bun.stringWidth(text);
export const width = (segs: Seg[]): number => segs.reduce((sum, [, text]) => sum + cols(text), 0);
export const pad = (n: number): Seg => [undefined, " ".repeat(Math.max(0, n))];
export const row = (g: Group, ...segs: Seg[]): Row => ({ g, segs });
export const usd = (n: number): string => `$${n.toFixed(2)}`;

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The longest prefix of whole characters (grapheme clusters) that fits `room` columns. */
export const clip = (text: string, room: number): string => {
  let out = "";
  let used = 0;
  for (const { segment } of GRAPHEMES.segment(text)) {
    const w = cols(segment);
    if (used + w > room) {
      break;
    }
    out += segment;
    used += w;
  }
  return out;
};

/** `text` within `room` columns, ending in `…` when it had to be cut. */
export const shorten = (text: string, room: number): string =>
  cols(text) > room ? `${clip(text, Math.max(0, room - 1))}…` : text;

/** Cut to `max` columns with `…`, by whole characters; never splits a segment's colour. */
export const cut = (segs: Seg[], max: number): Seg[] => {
  if (width(segs) <= max) {
    return segs;
  }
  const out: Seg[] = [];
  let left = max - 1;
  for (const [color, text, bold] of segs) {
    const piece = clip(text, left);
    out.push([color, piece, bold]);
    left -= cols(piece);
    if (piece.length < text.length) {
      break;
    }
  }
  return [...out, [undefined, "…"]];
};
export const join = (parts: Seg[][], sep = " · "): Seg[] =>
  parts.flatMap((part, i) => (i === 0 ? part : [["muted", sep] as Seg, ...part]));
export const paintSegs = (segs: Seg[], o: Opts): string =>
  segs.map(([c, text, bold]) => (c === undefined ? text : o.paint(c, text, bold))).join("");

/** How long a node ran; a running one counts to `now`, or to when the agent went idle. */
export const markMs = (t: Tracker, key: string, now: number): number | undefined => {
  const m = t.marks.get(key);
  const until = t.running ? now : Math.min(now, t.stoppedAt ?? now);
  return m === undefined ? undefined : Math.max(0, (m.end ?? until) - m.start);
};

const doneSegs = (n: Node, text: string, { inp, o }: Ctx): Seg[] => {
  const last = inp.t.lastDone;
  const age = o.now - (last?.at ?? 0);
  if (o.animate && n.key !== undefined && last?.key === n.key && fadeStep(age) < 2) {
    return [["success", `✓ ${text}`, fadeStep(age) === 0]];
  }
  return [
    ["success", "✓ "],
    ["muted", text],
  ];
};

/** The running-node glyph: the spinner only while the agent works, otherwise a still `▶`. */
export const liveGlyph = ({ inp, o }: Ctx): string =>
  inp.t.running ? spinnerFrame(o.now, o.animate && inp.t.ask === undefined) : "▶";

export const nodeSegs = (n: Node, ctx: Ctx): Seg[] => {
  const shown = n.ms !== undefined && (n.state !== "done" || n.ms >= 10_000);
  const dur = shown && n.ms !== undefined ? ` ${clock(n.ms)}` : "";
  if (n.state === "done") {
    return doneSegs(n, `${n.label}${dur}`, ctx);
  }
  if (n.state === "run") {
    const glyph = n.glyph ?? liveGlyph(ctx);
    return [[n.color ?? "accent", `${glyph} ${n.label}${dur}`]];
  }
  if (n.state === "problem") {
    return [["error", `⚠ ${n.label}${dur}`]];
  }
  if (n.state === "next") {
    return [[n.color ?? "accent", `◆ ${n.label}`, true]];
  }
  return [["muted", `○ ${n.label}`]];
};

/** One edge. Lit = the edge that fires next; a lit edge carries a 300 ms pulse after a node finished. */
export const edge = (l: Node, r: Node, nextExists: boolean, { inp, o }: Ctx): Seg[] => {
  const live = l.state === "run" || l.state === "problem";
  const lit = nextExists ? live && r.state === "next" : l.state === "done" && r.state === "run";
  if (!lit) {
    if (l.state === "done") {
      return [["success", "──▶"]];
    }
    return [["muted", o.plain ? "┄┄▶" : "──▶"]];
  }
  const arrow = o.plain ? "══▶" : "━━▶";
  const head = inp.t.lastDone === undefined ? undefined : pulseHead(o.now - inp.t.lastDone.at);
  if (!o.animate || o.plain || head === undefined) {
    return [["accent", arrow]];
  }
  return [
    ["accent", arrow.slice(0, head)],
    ["accent", arrow.slice(head, head + 2), true],
    ["accent", arrow.slice(head + 2)],
  ];
};

/** Nodes joined by edges; `cols[i]` is the column where node i starts. */
export const chain = (
  nodes: Node[],
  nextExists: boolean,
  ctx: Ctx,
): { segs: Seg[]; cols: number[] } => {
  const segs: Seg[] = [];
  const starts: number[] = [];
  for (const [i, n] of nodes.entries()) {
    const prev = nodes[i - 1];
    if (prev !== undefined) {
      segs.push(pad(1), ...edge(prev, n, nextExists, ctx), pad(1));
    }
    starts.push(width(segs));
    segs.push(...nodeSegs(n, ctx));
  }
  return { segs, cols: starts };
};

/** Column for a row that hangs under a node: moved left when its text would not fit to the right. */
export const hang = (col: number, text: string, { o }: Ctx): number =>
  Math.max(0, Math.min(col, o.width - 4 - cols(text)));

export const expectRow = (text: string, col: number, ctx: Ctx): Row =>
  row(
    "expect",
    pad(hang(col, `╰ expect: ${text}`, ctx)),
    ["accent", "╰ expect: "],
    [undefined, text],
  );

type Fold = { lo: number; hi: number; doneMark: boolean; moreMark: boolean };

/** Done nodes before `lo` fold into `✓ N done`; pending nodes from `hi` on fold into `○ … +N`. */
const folded = (nodes: Node[], { lo, hi, doneMark, moreMark }: Fold): Node[] => [
  ...(lo > 0 && doneMark ? [{ label: `${lo} done`, state: "done" as const }] : []),
  ...nodes.slice(lo, hi),
  ...(hi < nodes.length && moreMark
    ? [{ label: `… +${nodes.length - hi}`, state: "pending" as const }]
    : []),
];

/** The running or red node's label cut by `over` columns, so the next node can stay whole. */
const trimmed = (nodes: Node[], over: number): Node[] =>
  nodes.map((n) =>
    n.state === "run" || n.state === "problem"
      ? { ...n, label: shorten(n.label, Math.max(2, cols(n.label) - over)) }
      : n,
  );

/**
 * A chain of at most `max` columns that never drops the current or next node: done nodes fold first,
 * then pending ones. `cols[i]` is the column of original node i (0 for a folded one).
 */
export const fitChain = (
  nodes: Node[],
  max: number,
  nextExists: boolean,
  ctx: Ctx,
): { segs: Seg[]; cols: number[] } => {
  const focus = nodes.flatMap((n, i) => (n.state === "done" || n.state === "pending" ? [] : [i]));
  const first = focus.at(0) ?? 0;
  const last = focus.at(-1) ?? nodes.length - 1;
  const fold: Fold = { lo: 0, hi: nodes.length, doneMark: true, moreMark: true };
  const build = (list: Node[] = nodes): { segs: Seg[]; cols: number[] } =>
    chain(folded(list, fold), nextExists, ctx);
  let built = build();
  while (width(built.segs) > max && fold.lo < first) {
    fold.lo += 1;
    built = build();
  }
  while (width(built.segs) > max && fold.hi > last + 1) {
    fold.hi -= 1;
    built = build();
  }
  for (const mark of ["doneMark", "moreMark"] as const) {
    if (width(built.segs) > max) {
      fold[mark] = false;
      built = build();
    }
  }
  const over = width(built.segs) - max;
  const list = over > 0 ? trimmed(nodes, over) : nodes;
  built = over > 0 ? build(list) : built;
  const shift = fold.lo > 0 && fold.doneMark ? 1 - fold.lo : -fold.lo;
  return {
    segs: built.segs,
    cols: nodes.map((_, i) => (i >= fold.lo && i < fold.hi ? (built.cols[i + shift] ?? 0) : 0)),
  };
};
