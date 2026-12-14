/** The status line under the editor. The percent, count and `/flow` hint stay; everything else gives way in a fixed order. */
import { STEPS } from "./model";
import type { FlowState } from "./model";
import { clock, cols, cut, join, liveGlyph, markMs, paintSegs, shorten, width } from "./draw";
import type { Color, Ctx, KitInputs, Opts, Seg } from "./draw";
import { reasonOf } from "./kit-view";
import type { Lead } from "./kit-view";
import { progressOf, stepAfter } from "./progress";

/**
 * One footer part. Only `flex` may be shortened; `pre`, `post` and `tail` stay whole until their
 * piece is dropped. `kind` says which give-way step may touch the piece.
 */
type Piece = {
  color: Color;
  kind: "lead" | "owner" | "next" | "hint" | "fixed";
  pre: string;
  flex: string;
  post: string;
  /** Shown after `post`; the lead's `→ next step`, dropped before the lead's own text is cut. */
  tail?: string;
  /** The lead's retry count, shown last and dropped after the lead text is gone. */
  attempt?: string;
};
const OWNER_MIN = 12;
/** The lead keeps this much of its text while the owner cue is still on the line. */
const LEAD_MIN = 4;

const fixed = (color: Color, text: string, kind: Piece["kind"] = "fixed"): Piece => ({
  color,
  kind,
  pre: text,
  flex: "",
  post: "",
});
const part = (color: Color, kind: Piece["kind"], lead: Lead): Piece => ({ color, kind, ...lead });

const seg = (p: Piece): Seg[] => [
  [p.color, `${p.pre}${p.flex}${p.post}${p.tail ?? ""}${p.attempt ?? ""}`],
];
const total = (pieces: Piece[]): number => width(join(pieces.map((p) => seg(p))));

/** `p` with its flex text cut by up to `over` columns, but not below `floor`; an emptied flex drops its separator. */
const squeeze = (p: Piece, over: number, floor: number): Piece => {
  const target = Math.max(floor, cols(p.flex) - over);
  if (target >= cols(p.flex)) {
    return p;
  }
  return target <= 1
    ? { ...p, flex: "", pre: p.pre.replace(/[\s·:]+$/u, "") }
    : { ...p, flex: shorten(p.flex, target) };
};

type Step = (pieces: Piece[], max: number) => Piece[];

const onKind = (pieces: Piece[], kind: Piece["kind"], change: (p: Piece) => Piece): Piece[] =>
  pieces.map((p) => (p.kind === kind ? change(p) : p));
const noTail = (p: Piece): Piece => ({ ...p, tail: "" });
const bare = (p: Piece): Piece => ({ ...p, pre: "/flow" });

const shrink =
  (kind: Piece["kind"], floor: number): Step =>
  (pieces, max) =>
    onKind(pieces, kind, (p) => squeeze(p, total(pieces) - max, floor));
const drop =
  (kind: Piece["kind"]): Step =>
  (pieces) =>
    pieces.filter((p) => p.kind !== kind);
const dropNext: Step = (pieces) => onKind(drop("next")(pieces, 0), "lead", noTail);
const noAttempt = (p: Piece): Piece => ({ ...p, attempt: "" });
const dropAttempt: Step = (pieces) => onKind(pieces, "lead", noAttempt);
const bareHint: Step = (pieces) => onKind(pieces, "hint", bare);
/** The last room: the lead's glyph goes, its timer stays. */
const noGlyph = (p: Piece): Piece => ({ ...p, pre: "", post: p.post.trimStart() });
const dropGlyph: Step = (pieces) => onKind(pieces, "lead", noGlyph);

/**
 * What gives way, in this order, each step only while the line is still too long: the owner text
 * (to 12 columns), the next step, the owner text to its cue, the hint to
 * `/flow`, the attempt count, the lead's text (to 4 columns), the owner cue, the rest of the lead's
 * text, the lead's glyph. The percent, count, timer and hint are never cut; 30 columns is the floor.
 */
const STEPS_OF_GIVING_WAY: Step[] = [
  shrink("owner", OWNER_MIN),
  dropNext,
  shrink("owner", 0),
  bareHint,
  dropAttempt,
  shrink("lead", LEAD_MIN),
  drop("owner"),
  shrink("lead", 0),
  dropGlyph,
];

const fit = (pieces: Piece[], max: number): Piece[] => {
  let cur = pieces;
  for (const step of STEPS_OF_GIVING_WAY) {
    if (total(cur) <= max) {
      break;
    }
    cur = step(cur, max);
  }
  return cur;
};

type Common = {
  pct: string;
  count: string;
  hint: string;
  owner?: string | undefined;
};

/** Lead, percent, count, the owner item, the next step, hint; see `STEPS_OF_GIVING_WAY`. */
const line = (lead: Piece, extras: Piece[], c: Common, ctx: Ctx) => {
  const { owner } = c;
  const ownerPiece: Piece[] =
    owner === undefined
      ? []
      : [part("warning", "owner", { pre: "◇ owner now: ", flex: owner, post: "" })];
  const pieces: Piece[] = [
    lead,
    fixed("muted", c.pct),
    fixed("muted", c.count),
    ...ownerPiece,
    ...extras,
    fixed("muted", c.hint, "hint"),
  ];
  return join(fit(pieces, ctx.o.width).map((p) => seg(p)));
};

/** The plain lead: spinner, task, step, how long it has run and what comes after. */
const stepLead = (flow: FlowState, ctx: Ctx): Piece => {
  const { t } = ctx.inp;
  const id = flow.task?.id ?? flow.stage;
  const cur = t.curStep;
  if (flow.step === undefined || cur === undefined) {
    return part("accent", "lead", { pre: `${liveGlyph(ctx)} `, flex: id, post: "" });
  }
  const e = markMs(t, `step:${cur}`, ctx.o.now);
  const after = stepAfter(cur);
  const next = after === 0 ? "" : ` → ${STEPS[after - 1] ?? ""}`;
  const post = e === undefined ? "" : ` ${clock(e)}`;
  const lead = part("accent", "lead", {
    pre: `${liveGlyph(ctx)} `,
    flex: `${id} ${STEPS[cur - 1] ?? ""}`,
    post,
  });
  return { ...lead, tail: next };
};

const kitSession = (flow: FlowState, ctx: Ctx, c: Common): Seg[] => {
  const reason = reasonOf(ctx);
  const lead =
    reason?.foot === undefined ? stepLead(flow, ctx) : part(reason.color, "lead", reason.foot);
  const next = flow.step === undefined ? [fixed("muted", `next: ${flow.next}`, "next")] : [];
  return line(lead, next, { ...c, owner: flow.owner[0] }, ctx);
};

/** The footer, built at `o.width`: the long texts give way, never the percent, count or hint. */
export const footerLine = (inp: KitInputs, o: Opts): string => {
  const ctx: Ctx = { inp, o };
  const p = progressOf(inp, o.now);
  const c: Common = {
    pct: `${p.pct}%`,
    count: `${p.done}/${p.total}`,
    hint: "/flow shows",
  };
  return paintSegs(cut(kitSession(inp.flow, ctx, c), o.width), o);
};
