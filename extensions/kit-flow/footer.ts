/** The status line under the editor. It keeps the percent, count, cost and the `/flow` hint; long texts give way. */
import { STEPS } from "./model";
import type { FlowState } from "./model";
import { currentTool, openPhaseIndex, todoTotal } from "./tracker";
import { clock, cols, cut, join, liveGlyph, markMs, paintSegs, shorten, usd, width } from "./draw";
import type { Color, Ctx, Inputs, Opts, Seg } from "./draw";
import { reasonOf } from "./kit-view";
import type { Lead } from "./kit-view";
import { progressOf, stepAfter, stepOf } from "./progress";

type Foot = Opts & { panel: boolean };

/** One footer part. Only `flex` may be shortened (down to `min` columns); `pre` and `post` stay whole. */
type Piece = {
  color: Color;
  pre: string;
  flex: string;
  post: string;
  min: number;
  rank: number;
  /** All or nothing: the flex text is dropped whole rather than cut with `…`. */
  whole?: boolean;
  /** A label that goes with its flex text: nothing is left of it when the text is dropped. */
  label?: boolean;
  /** The lead in its shortest form, for when the hint would otherwise be cut. */
  short?: string;
  /** What the piece is, for the last-resort steps that treat the lead, the owner cue and the hint apart. */
  kind?: "lead" | "owner" | "hint";
};
const FIXED = Number.POSITIVE_INFINITY;
const OWNER_MIN = 12;
const STUB = 0;

const fixed = (color: Color, text: string): Piece => ({
  color,
  pre: text,
  flex: "",
  post: "",
  min: 0,
  rank: FIXED,
});
const flexible = (color: Color, lead: Lead, min: number, rank: number): Piece => ({
  color,
  ...lead,
  min,
  rank,
});

const seg = (p: Piece): Seg[] => [[p.color, `${p.pre}${p.flex}${p.post}`]];
const total = (pieces: Piece[]): number => width(join(pieces.map((p) => seg(p))));

/** `p` with its flex text cut by up to `over` columns; an emptied flex also drops its trailing separator. */
const squeeze = (p: Piece, over: number): Piece => {
  const target = Math.max(p.min, cols(p.flex) - over);
  if (target >= cols(p.flex)) {
    return p;
  }
  return target <= 1 || p.whole === true
    ? { ...p, flex: "", pre: p.label === true ? "" : p.pre.replace(/[\s·:]+$/u, "") }
    : { ...p, flex: shorten(p.flex, target) };
};

/** Shortens the flexible parts, first the lowest rank, until the line fits `max` columns. */
const fit = (pieces: Piece[], max: number): Piece[] => {
  const out = [...pieces];
  const order = out
    .map((p, i) => [p.rank, i] as const)
    .filter(([rank]) => rank !== FIXED)
    .toSorted((a, b) => a[0] - b[0]);
  // First pass keeps each text at its minimum; a second pass lets them shrink to a stub.
  for (const floor of [Number.POSITIVE_INFINITY, STUB]) {
    for (const [, i] of order) {
      const piece = out[i];
      if (piece !== undefined) {
        out[i] = squeeze({ ...piece, min: Math.min(piece.min, floor) }, total(out) - max);
      }
    }
  }
  return out.filter((p) => `${p.pre}${p.flex}${p.post}` !== "");
};

const wholly = (p: Piece): Piece => ({ ...p, whole: true });

/**
 * Last resorts, in order, until the line fits: the hint loses its verb, the owner cue goes, the
 * lead keeps only its short form. The hint itself is never cut.
 */
const withHint = (fitted: Piece[], max: number): Piece[] => {
  const bare = fitted.map((p) => (p.kind === "hint" ? { ...p, pre: "/flow" } : p));
  const noOwner = bare.filter((p) => p.kind !== "owner");
  const tight = noOwner.map((p) =>
    p.kind === "lead" && p.short !== undefined ? { ...p, pre: p.short, flex: "", post: "" } : p,
  );
  return [fitted, bare, noOwner, tight].find((c) => total(c) <= max) ?? tight;
};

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
  const lead = fixed(
    t.running ? "accent" : "muted",
    `${t.running ? `${liveGlyph(ctx)} ` : ""}no todo`,
  );
  const pieces: Piece[] = [
    { ...lead, kind: "lead" },
    ...bits.map((b, i) => wholly(flexible("muted", { pre: "", flex: b, post: "" }, 0, i))),
    { ...fixed("muted", "/flow"), kind: "hint" },
  ];
  return join(withHint(fit(pieces, ctx.o.width), ctx.o.width).map((p) => seg(p)));
};

type Common = {
  pct: string;
  count: string;
  cost: string;
  hint: string;
  owner?: string | undefined;
};

/**
 * Lead, percent, count, the owner item, extras (next, phase), cost, hint. The extras and the owner
 * text shrink first, then the lead's flexible text; the timers, percent, count and hint never do.
 */
const line = (lead: Piece, extras: Piece[], c: Common, ctx: Ctx) => {
  const { owner } = c;
  const ownerPiece: Piece[] =
    owner === undefined
      ? []
      : [
          {
            color: "warning",
            pre: "◇ owner now: ",
            flex: owner,
            post: "",
            min: OWNER_MIN,
            rank: 1,
            kind: "owner",
          },
        ];
  const pieces = [
    { ...lead, kind: "lead" as const },
    fixed("muted", c.pct),
    fixed("muted", c.count),
    ...ownerPiece,
    ...extras,
    { ...flexible("muted", { pre: "", flex: c.cost, post: "" }, 0, 5), whole: true },
    { ...fixed("muted", c.hint), kind: "hint" as const },
  ];
  const fitted = fit(pieces, ctx.o.width);
  return join(withHint(fitted, ctx.o.width).map((p) => seg(p)));
};

const todoSession = (ctx: Ctx, c: Common): Seg[] => {
  const { inp, o } = ctx;
  const { t } = inp;
  const cur = t.todos[openPhaseIndex(t.todos)];
  const live = cur?.tasks.find((k) => k.status === "in_progress");
  const elapsed =
    live === undefined ? undefined : markMs(t, `t:${cur?.name ?? ""}/${live.content}`, o.now);
  const post = elapsed === undefined ? "" : ` ${clock(elapsed)}`;
  const lead =
    t.ask === undefined
      ? flexible(
          "accent",
          {
            pre: `${t.running ? liveGlyph(ctx) : "✓"} `,
            flex: live?.content ?? cur?.name ?? "done",
            post,
          },
          0,
          3,
        )
      : fixed("warning", `◇ needs you ${clock(o.now - t.ask.since)}`);
  const phase =
    cur === undefined
      ? []
      : [{ ...flexible("muted", { pre: "", flex: cur.name, post: "" }, 0, 0), whole: true }];
  return line(lead, phase, c, ctx);
};

/** The plain lead: spinner, task, step, how long it has run and what comes after. */
const stepLead = (flow: FlowState, ctx: Ctx): Piece => {
  const { t } = ctx.inp;
  const id = flow.task?.id ?? flow.stage;
  if (flow.step === undefined) {
    return fixed("accent", `${liveGlyph(ctx)} ${id}`);
  }
  const { cur } = stepOf(flow, t);
  const e = markMs(t, `step:${cur}`, ctx.o.now);
  const after = stepAfter(cur);
  const next = after === 0 ? "" : ` → ${STEPS[after - 1] ?? ""}`;
  const head = `${liveGlyph(ctx)} ${id} ${STEPS[cur - 1] ?? ""}`;
  const pre = `${head}${e === undefined ? "" : ` ${clock(e)}`}`;
  return { ...flexible("accent", { pre, flex: next, post: "", short: head }, 0, 3), whole: true };
};

const kitSession = (flow: FlowState, ctx: Ctx, c: Common): Seg[] => {
  const reason = reasonOf(ctx);
  const lead =
    reason?.foot === undefined ? stepLead(flow, ctx) : flexible(reason.color, reason.foot, 0, 3);
  const next =
    flow.step === undefined
      ? [{ ...flexible("muted", { pre: "next: ", flex: flow.next, post: "" }, 0, 0), label: true }]
      : [];
  return line(lead, next, { ...c, owner: flow.owner[0] }, ctx);
};

/** The footer, built at `o.width`: the long texts give way, never the percent, count or hint. */
export const footerLine = (inp: Inputs, o: Foot): string => {
  const { flow, t } = inp;
  const ctx: Ctx = { inp, o };
  const p = progressOf(inp);
  const c: Common = {
    pct: `${p.approx ? "~" : ""}${p.pct}%`,
    count: `${p.done}/${p.total}`,
    cost: usd(t.cost),
    hint: o.panel ? "/flow hides" : "/flow shows",
  };
  let segs: Seg[];
  if (flow !== undefined) {
    segs = kitSession(flow, ctx, c);
  } else if (todoTotal(t.todos) === 0) {
    segs = plainSession(ctx);
  } else {
    segs = todoSession(ctx, c);
  }
  return paintSegs(cut(segs, o.width), o);
};
