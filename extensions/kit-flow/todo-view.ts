/** Plain-session rows: todo phases as a chain, parallel branches of the running phase, expect. */
import { isDone, openPhaseIndex } from "./tracker";
import type { TodoItem, TodoPhase } from "@oh-my-pi/pi-coding-agent/tools/details/todo";
import type { Tracker } from "./tracker";
import { expectRow, fitChain, markMs, nodeSegs, pad, row, shorten, width } from "./draw";
import type { Ctx, Node, Row, Seg } from "./draw";
import type { Reason } from "./kit-view";

const MAX_BRANCHES = 3;
/** Columns a branch row spends besides its label: the lead `╭─ `, the glyph and timer, the join. */
const BRANCH_LEAD = 3;
const BRANCH_TIMER = 10;
const BRANCH_JOIN = 16;

const phaseNodes = (t: Tracker, cur: number, now: number): Node[] =>
  t.todos.map((p, i): Node => {
    const d = p.tasks.filter((k) => isDone(k.status)).length;
    const key = `p:${p.name}`;
    const label = `${p.name} ${d}/${p.tasks.length}`;
    if (cur === -1 || i < cur) {
      return { label, state: "done", key, ms: markMs(t, key, now) };
    }
    if (i === cur) {
      return { label, state: "run", key, ms: markMs(t, key, now) };
    }
    return { label: p.name, state: i === cur + 1 ? "next" : "pending", key };
  });

const lead = (i: number, count: number): string => {
  if (count === 1 || i === count - 1) {
    return "╰─ ";
  }
  return i === 0 ? "╭─ " : "├─ ";
};

/** Join glyph on the right of a branch row: `╮` top, `╯` bottom, `┼` or `┴` where the chain continues. */
const joint = (i: number, count: number): string => {
  const cont = Math.floor(count / 2);
  if (i === cont) {
    return i === count - 1 ? "┴" : "┼";
  }
  if (i === 0) {
    return "╮";
  }
  return i === count - 1 ? "╯" : "┤";
};

const branchRows = (phase: TodoPhase, col: number, ctx: Ctx): Row[] => {
  const { t } = ctx.inp;
  const live = phase.tasks.filter((k) => k.status === "in_progress");
  const shown = live.slice(0, MAX_BRANCHES);
  const join = shown.length > 1 ? BRANCH_JOIN : 0;
  const shrink = ctx.o.width - 4 - col - BRANCH_LEAD - BRANCH_TIMER - join;
  const texts = shown.map((k) =>
    nodeSegs(
      {
        label: shorten(k.content, Math.max(8, shrink)),
        state: "run",
        ms: markMs(t, `t:${phase.name}/${k.content}`, ctx.o.now),
      },
      ctx,
    ),
  );
  const w = Math.max(0, ...texts.map((s) => width(s)));
  const rest = phase.tasks.filter((k) => k.status === "pending").slice(0, 2);
  const rows = texts.map((seg, i): Row => {
    const segs: Seg[] = [pad(col), ["muted", lead(i, shown.length)], ...seg];
    if (shown.length > 1) {
      segs.push(["muted", `${"─".repeat(w - width(seg) + 1)}${joint(i, shown.length)}`]);
    }
    if (shown.length > 1 && i === Math.floor(shown.length / 2)) {
      const next = rest.map((k) => `○ ${k.content}`).join(" ──▶ ");
      segs.push(["muted", `─▶ ${next}`]);
    }
    return row("main", ...segs);
  });
  if (live.length > shown.length) {
    rows.push(row("main", pad(col), ["muted", `… +${live.length - shown.length} more`]));
  }
  return rows;
};

const expectText = (next: TodoItem): string => next.details ?? next.content;

export const todoRows = (ctx: Ctx, reason: Reason | undefined): Row[] => {
  const { t } = ctx.inp;
  const cur = openPhaseIndex(t.todos);
  const nodes = phaseNodes(t, cur, ctx.o.now);
  const c = fitChain(nodes, ctx.o.width - 4, cur !== -1 && cur + 1 < nodes.length, ctx);
  const phase = t.todos[cur];
  const why =
    reason === undefined
      ? []
      : [row("main", [reason.color, `╰ ${shorten(reason.text, ctx.o.width - 6)}`])];
  if (phase === undefined) {
    return [row("main", ...c.segs), ...why];
  }
  const next = t.todos[cur + 1]?.tasks[0] ?? phase.tasks.find((k) => k.status === "pending");
  const at = c.cols[Math.min(cur + 1, nodes.length - 1)] ?? 0;
  return [
    row("main", ...c.segs),
    ...why,
    ...branchRows(phase, c.cols[cur] ?? 0, ctx),
    ...(next === undefined ? [] : [expectRow(expectText(next), at, ctx)]),
  ];
};
