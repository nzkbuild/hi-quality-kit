/** Live state of one main session: tracker, cached repo state, widget and timer. */
import type {
  ExtensionAPI,
  ExtensionContext,
} from "@oh-my-pi/pi-coding-agent/extensibility/extensions";
import type { Exec } from "../../templates/.omp/scripts/gates";
import { blockedOnBranch } from "../../templates/.omp/scripts/reviews";
import { motion, terminalColumns } from "./env";
import type { Motion } from "./env";
import type { FlowState } from "./model";
import { flowState, scopeOf, strandMessage } from "./repo";
import { missingSteps, todoReminder } from "./todo-steps";
import type { Inputs, Opts } from "./draw";
import { footerLine } from "./footer";
import { panelLines, titleLine } from "./render";
import { newTracker, track } from "./tracker";
import type { Ev, Tracker } from "./tracker";

export const KEY = "hqk-flow";
/** What the flow extension uses of omp's API. */
export type FlowApi = Pick<
  ExtensionAPI,
  "on" | "exec" | "sendMessage" | "registerCommand" | "getThinkingLevel"
>;
const TICK_MS = 100;
type Ui = ExtensionContext["ui"];

export class Session {
  t: Tracker = newTracker();
  flow: FlowState | undefined;
  private panel = true;
  private ui: Ui | undefined;
  private reminded = false;
  private nagged = false;
  private ctxPct: number | undefined;
  private thinking: string | undefined;
  private model: string | undefined;
  private mounted = false;
  private redraw: (() => void) | undefined;
  private timer: NodeJS.Timeout | undefined;

  private readonly pi: FlowApi;
  private readonly motionOf: () => Motion;

  private readonly columnsOf: () => number;

  constructor(
    pi: FlowApi,
    motionOf: () => Motion = motion,
    columnsOf: () => number = terminalColumns,
  ) {
    this.pi = pi;
    this.motionOf = motionOf;
    this.columnsOf = columnsOf;
  }

  /** A new session starts from nothing: fresh tracker, widget not yet mounted. */
  reset(ui: Ui): void {
    this.stop();
    this.t = newTracker();
    this.ui = ui;
    this.mounted = false;
    this.reminded = false;
    this.nagged = false;
  }

  /** The repo state the system prompt was built from; the panel reuses it until the next refresh. */
  adopt(state: FlowState | undefined): void {
    this.flow = state;
    this.syncFlow();
  }

  /** One source for the step: the tracker hears the repo state the panel draws from. */
  private syncFlow(): void {
    const { flow } = this;
    this.t = track(this.t, {
      t: "flow",
      at: Date.now(),
      step: flow?.step,
      task: scopeOf(flow),
      // Outside a kit project there is no loop: nothing is committed work, so no check is a red prove.
      ahead: flow === undefined ? false : flow.ahead,
      pushed: flow?.pushed,
    });
  }

  /** /flow: show or hide the panel; the timer follows. */
  async toggle(ctx: ExtensionContext): Promise<void> {
    this.panel = !this.panel;
    this.ui = ctx.ui;
    if (this.panel) {
      this.start();
    } else {
      this.stop();
    }
    await this.refresh(ctx);
  }

  /** A todo list in a kit project that leaves out any of the §2 steps: one non-blocking reminder per session. */
  remindTodo(): void {
    const missing = this.flow === undefined || this.reminded ? [] : missingSteps(this.t.todos);
    if (this.t.todos.length > 0 && missing.length > 0) {
      this.reminded = true;
      this.pi.sendMessage(
        { customType: KEY, content: todoReminder(missing), display: true },
        { deliverAs: "nextTurn" },
      );
    }
  }

  /** The turn ended with the loop half done: a strand, or a branch this session pushed with no PR (once). */
  nudgeStranded(state: FlowState | undefined): void {
    const unopened =
      state?.pushed === true && this.t.pushedHere && this.t.pr === undefined && !this.nagged;
    const stranded = state?.stranded ?? (unopened ? "branch pushed, no PR opened" : undefined);
    if (stranded !== undefined) {
      this.nagged ||= unopened;
      this.pi.sendMessage(
        { customType: KEY, content: strandMessage(stranded), display: true },
        { deliverAs: "nextTurn" },
      );
    }
  }

  exec(ctx: ExtensionContext): Exec {
    return async (cmd, args) => this.pi.exec(cmd, args, { cwd: ctx.cwd, timeout: 30_000 });
  }

  private inputs(): Inputs {
    return {
      flow: this.flow,
      t: this.t,
      ctxPct: this.ctxPct,
      model: this.model,
      thinking: this.thinking,
    };
  }

  private opts(width: number, theme: Ui["theme"]): Opts {
    const { animate, plain } = this.motionOf();
    return {
      width,
      now: Date.now(),
      animate: animate && this.panel,
      plain,
      paint: (color, text, bold) => {
        const out = theme.fg(color, text);
        return bold === true ? theme.bold(out) : out;
      },
    };
  }

  stop(): void {
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  /**
   * The 100 ms timer runs only while the agent works and the panel is shown; it never touches git or
   * files. It stops on agent_end, session_shutdown, reset and /flow hide.
   */
  start(): void {
    if (this.motionOf().animate && this.panel && this.t.running && this.timer === undefined) {
      this.timer = setInterval(() => {
        this.paint();
      }, TICK_MS);
      this.timer.unref();
    }
  }

  /** Repaint from cached state: no git, no file system. */
  paint(): void {
    const { ui } = this;
    if (ui === undefined) {
      return;
    }
    const wanted = this.panel && (this.flow !== undefined || this.t.todos.length > 0);
    if (wanted && !this.mounted) {
      ui.setWidget(KEY, (host, theme) => {
        this.redraw = () => host.requestRender();
        return {
          render: (width: number) => panelLines(this.inputs(), this.opts(width, theme)),
          dispose: () => {
            this.redraw = undefined;
          },
        };
      });
      this.mounted = true;
    } else if (!wanted && this.mounted) {
      ui.setWidget(KEY, undefined);
      this.mounted = false;
    } else {
      this.redraw?.();
    }
    const foot = { ...this.opts(this.columnsOf(), ui.theme), panel: this.panel };
    ui.setStatus(KEY, footerLine(this.inputs(), foot));
  }

  /** Tracker event without a repaint (the caller refreshes next). */
  note(ev: Ev): void {
    this.t = track(this.t, ev);
  }

  feed(ev: Ev): void {
    this.note(ev);
    this.paint();
  }

  /** Repo facts and review verdicts: git, so only at turn and agent boundaries, never on the timer. */
  async refresh(ctx: ExtensionContext): Promise<FlowState | undefined> {
    const exec = this.exec(ctx);
    this.flow = await flowState(ctx.cwd, exec);
    this.syncFlow();
    if (this.flow?.step !== undefined) {
      const blocked = await blockedOnBranch(exec, ctx.sessionManager.getBranch(), this.flow.base);
      this.t = track(this.t, { t: "reviews", blocked });
    }
    this.ctxPct = ctx.getContextUsage()?.percent;
    this.thinking = this.pi.getThinkingLevel();
    this.model = ctx.model?.id;
    if (this.flow !== undefined) {
      ctx.ui.setTitle(titleLine(this.flow, this.t));
    }
    this.paint();
    return this.flow;
  }
}
