import { describe, expect, test } from "bun:test";
import type { TodoPhase } from "@oh-my-pi/pi-coding-agent/tools/details/todo";
import type { Inputs, Opts } from "../extensions/kit-flow/draw";
import type { FlowState, Stranded } from "../extensions/kit-flow/model";
import { panelLines } from "../extensions/kit-flow/render";
import { Session } from "../extensions/kit-flow/session";
import type { FlowApi } from "../extensions/kit-flow/session";
import { newTracker, track } from "../extensions/kit-flow/tracker";
import type { Ev } from "../extensions/kit-flow/tracker";

const T0 = 1_000_000;
const opts = (): Opts => ({
  width: 120,
  now: T0 + 200_000,
  animate: false,
  plain: true,
  paint: (_c, text) => text,
});
const phase = (name: string, status: Array<TodoPhase["tasks"][number]["status"]>): TodoPhase => ({
  name,
  tasks: status.map((s, i) => ({ content: `${name} item ${i + 1}`, status: s })),
});
const fold = (events: Ev[]) => {
  let t = newTracker();
  for (const e of events) {
    t = track(t, e);
  }
  return t;
};
const todoEv = (at: number, phases: TodoPhase[]): Ev => ({
  t: "result",
  at,
  name: "todo",
  input: {},
  isError: false,
  text: "",
  phases,
});
const flowAt = (over: Partial<FlowState> = {}): FlowState => ({
  stage: "loop",
  phase: 1,
  task: { id: "1.3", title: "Sign-in form" },
  step: 5,
  next: "",
  owner: [],
  stranded: undefined,
  base: undefined,
  branch: undefined,
  ahead: true,
  ...over,
});
const todoTracker = () =>
  fold([{ t: "agent_start", at: T0 }, todoEv(T0, [phase("Build", ["in_progress", "pending"])])]);

describe("one place per fact", () => {
  test("outside a kit project the panel does not redraw omp's todo list", () => {
    const inp: Inputs = { t: todoTracker() };
    expect(panelLines(inp, opts())).toEqual([]);
  });

  test("the kit panel shows no ctx or cost, which omp's footer shows", () => {
    const t = fold([
      { t: "agent_start", at: T0 },
      { t: "flow", at: T0, step: 5, task: undefined, ahead: true },
    ]);
    const text = panelLines({ flow: flowAt(), t }, opts()).join("\n");
    expect(text).toContain("LOOP");
    expect(text).not.toMatch(/ctx \d+%|\$\d|opus/u);
  });
});

const sendTo = () => {
  const sent: string[] = [];
  const pi = {
    sendMessage: (m: { content?: unknown }) => {
      sent.push(String(m.content));
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the nudge only sends messages
  return { sent, s: new Session(pi as unknown as FlowApi) };
};

const uncommitted: Stranded = {
  kind: "uncommitted",
  text: "2 code file(s) changed and not committed",
};

describe("a stranded loop is said once", () => {
  test("five turn ends with the same stranded state give one reminder", () => {
    const { s, sent } = sendTo();
    for (let i = 0; i < 5; i += 1) {
      s.nudgeStranded(flowAt({ stranded: uncommitted }));
    }
    expect(sent).toHaveLength(1);
  });

  test("a different stranded state is said again; a cleared one, then the same, too", () => {
    const { s, sent } = sendTo();
    s.nudgeStranded(flowAt({ stranded: { kind: "review", text: "a" } }));
    s.nudgeStranded(flowAt({ stranded: { kind: "review", text: "b" } }));
    s.nudgeStranded(flowAt({ stranded: undefined }));
    s.nudgeStranded(flowAt({ stranded: { kind: "review", text: "b" } }));
    expect(sent).toHaveLength(3);
  });

  test("an uncommitted tree says the review waits for the commit", () => {
    const { s, sent } = sendTo();
    s.nudgeStranded(flowAt({ stranded: uncommitted }));
    expect(sent[0]).toContain("review waits");
  });

  test("work on a base branch says to branch, not to commit first", () => {
    const { s, sent } = sendTo();
    s.nudgeStranded(
      flowAt({
        base: "staging",
        stranded: {
          kind: "onBase",
          text: "1 code file(s) changed and not committed on staging, not on a task branch",
        },
      }),
    );
    expect(sent[0]).toContain("Branch from staging");
    expect(sent[0]).not.toContain("commit first");
  });

  test("a step that waits on the owner says so", () => {
    const { s, sent } = sendTo();
    s.nudgeStranded(
      flowAt({
        stranded: { kind: "review", text: "HEAD abc1234: no review verdict" },
        owner: ["sign off"],
      }),
    );
    expect(sent[0]).toContain("waits on the owner");
  });
});
