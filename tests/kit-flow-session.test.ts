import { describe, expect, jest, setSystemTime, test } from "bun:test";
import type {
  ExtensionContext,
  ExtensionHandler,
} from "@oh-my-pi/pi-coding-agent/extensibility/extensions";
import type { TodoPhase } from "@oh-my-pi/pi-coding-agent/tools/details/todo";
import kitFlow from "../extensions/kit-flow";
import type { Motion } from "../extensions/kit-flow/env";
import type { FlowState } from "../extensions/kit-flow/model";
import { Session } from "../extensions/kit-flow/session";
import type { FlowApi } from "../extensions/kit-flow/session";
import { missingSteps, todoReminder } from "../extensions/kit-flow/todo-steps";
import { gitRepo } from "./helpers";

declare class BivariantHandler {
  call(event: unknown, ctx: unknown): unknown;
}
type Handler = BivariantHandler["call"];
type Message = { customType: string; content: string };

/** Records what the extension registers and sends; `fire` plays an omp event at it. */
const fakePi = (): {
  pi: FlowApi;
  fire: (name: string, event: Record<string, unknown>, ctx: unknown) => Promise<unknown>;
  sent: Message[];
  command: (name: string) => Handler | undefined;
} => {
  const handlers = new Map<string, Handler[]>();
  const commands = new Map<string, Handler>();
  const sent: Message[] = [];
  const pi: FlowApi = {
    on: <E, R>(name: string, handler: ExtensionHandler<E, R>): void => {
      handlers.set(name, [...(handlers.get(name) ?? []), handler]);
    },
    sendMessage: (message) => {
      if (typeof message !== "string" && typeof message.content === "string") {
        sent.push({ customType: message.customType ?? "", content: message.content });
      }
    },
    registerCommand: (name, def) => {
      commands.set(name, def.handler);
    },
    exec: () => Promise.resolve({ stdout: "", stderr: "", code: 0, killed: false }),
  };
  const fire = async (
    name: string,
    event: Record<string, unknown>,
    ctx: unknown,
  ): Promise<unknown> => {
    let last: unknown;
    for (const handler of handlers.get(name) ?? []) {
      last = await handler(event, ctx);
    }
    return last;
  };
  return { pi, fire, sent, command: (n) => commands.get(n) };
};

type Calls = { widgets: number; unmounts: number; status: string[]; notes: string[] };
const fakeCtx = (kind: "main" | "sub", cwd: string): { ctx: ExtensionContext; calls: Calls } => {
  const calls: Calls = { widgets: 0, unmounts: 0, status: [], notes: [] };
  const ctx: unknown = {
    cwd,
    agent: { kind },
    model: { id: "opus-5.5" },
    getContextUsage: () => ({ percent: 10 }),
    sessionManager: { getBranch: () => [] },
    ui: {
      theme: { fg: (_c: string, text: string) => text, bold: (text: string) => text },
      setTitle: () => {},
      notify: (note: string) => calls.notes.push(note),
      setStatus: (_key: string, text: string | undefined) => calls.status.push(text ?? ""),
      setWidget: (_key: string, content: unknown) => {
        if (content === undefined) {
          calls.unmounts += 1;
        } else {
          calls.widgets += 1;
        }
      },
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the extension reads only these fields; a full ExtensionContext needs a live session
  return { ctx: ctx as ExtensionContext, calls };
};

const todoResult = (phases: unknown): Record<string, unknown> => ({
  toolCallId: "t1",
  toolName: "todo",
  input: {},
  content: [],
  isError: false,
  details: { phases },
});
const kitDir = (): string => gitRepo({ ".omp/kit-lock.json": "{}" }, "staging");

describe("wiring", () => {
  test("a subagent's events change nothing", async () => {
    const { pi, fire } = fakePi();
    kitFlow(pi);
    const { ctx, calls } = fakeCtx("sub", kitDir());
    await fire("session_start", {}, ctx);
    await fire(
      "tool_result",
      todoResult([{ name: "A", tasks: [{ content: "x", status: "pending" }] }]),
      ctx,
    );
    expect(calls.widgets + calls.status.length).toBe(0);
  });

  test("outside a kit project there is no widget and no status line, with todos or without", async () => {
    const { pi, fire } = fakePi();
    kitFlow(pi);
    const { ctx, calls } = fakeCtx("main", gitRepo({ "a.txt": "x" }));
    await fire("session_start", {}, ctx);
    expect(calls.status.at(-1)).toBeFalsy();
    await fire("tool_result", todoResult([{ name: "A", tasks: "nope" }, 7, null]), ctx);
    await fire(
      "tool_result",
      todoResult([{ name: "A", tasks: [{ content: "x", status: "in_progress" }] }, { tasks: [] }]),
      ctx,
    );
    expect(calls.widgets).toBe(0);
    expect(calls.status.length).toBeGreaterThan(0);
    expect(calls.status.every((s) => s === "")).toBe(true);
  });

  test("/flow outside a kit project says it is for kit projects and changes nothing", async () => {
    const { pi, fire, command } = fakePi();
    kitFlow(pi);
    const { ctx, calls } = fakeCtx("main", gitRepo({ "a.txt": "x" }));
    await fire("session_start", {}, ctx);
    const before = calls.status.length;
    await command("flow")?.("", ctx);
    expect(calls.notes).toEqual(["The flow panel shows only in kit projects."]);
    expect(calls.status.length).toBe(before);
    expect(calls.widgets + calls.unmounts).toBe(0);
  });

  test("outside a kit project no repaint timer runs while the agent works", async () => {
    const { pi, fire } = fakePi();
    kitFlow(pi);
    const { ctx, calls } = fakeCtx("main", gitRepo({ "a.txt": "x" }));
    await fire("session_start", {}, ctx);
    jest.useFakeTimers();
    try {
      await fire("before_agent_start", { systemPrompt: [] }, ctx);
      await fire("agent_start", {}, ctx);
      const before = calls.status.length;
      jest.advanceTimersByTime(3000);
      expect(calls.status.length - before).toBe(0);
      await fire("agent_end", {}, ctx);
    } finally {
      jest.useRealTimers();
    }
  });

  test("in a kit project one reminder per session names the missing steps", async () => {
    const { pi, fire, sent } = fakePi();
    kitFlow(pi);
    const { ctx } = fakeCtx("main", kitDir());
    await fire("session_start", {}, ctx);
    const list: TodoPhase[] = [
      { name: "Work", tasks: [{ content: "do things", status: "pending" }] },
    ];
    await fire("tool_result", todoResult(list), ctx);
    await fire("tool_result", todoResult(list), ctx);
    expect(sent.length).toBe(1);
    expect(sent[0]?.content).toBe(todoReminder(missingSteps(list)));
    await fire("session_start", {}, ctx);
    await fire("tool_result", todoResult(list), ctx);
    expect(sent.length).toBe(2);
  });

  test("in a plain session there is no reminder", async () => {
    const { pi, fire, sent } = fakePi();
    kitFlow(pi);
    const { ctx } = fakeCtx("main", gitRepo({ "a.txt": "x" }));
    await fire("session_start", {}, ctx);
    await fire(
      "tool_result",
      todoResult([{ name: "W", tasks: [{ content: "x", status: "pending" }] }]),
      ctx,
    );
    expect(sent.length).toBe(0);
  });

  test("/flow hides the panel and shows it again", async () => {
    const { pi, fire, command } = fakePi();
    kitFlow(pi);
    const { ctx, calls } = fakeCtx("main", kitDir());
    await fire("session_start", {}, ctx);
    expect(calls.widgets).toBe(1);
    await command("flow")?.({}, ctx);
    expect(calls.unmounts).toBe(1);
    const hidden = calls.status.at(-1) ?? "";
    expect(hidden).toContain("/flow shows");
    expect(hidden).not.toMatch(/\$|ctx|opus/u);
    await command("flow")?.({}, ctx);
    expect(calls.widgets).toBe(2);
  });
});

const phase = (...contents: string[]): TodoPhase[] => [
  { name: "Work", tasks: contents.map((content) => ({ content, status: "pending" as const })) },
];

describe("todo steps", () => {
  test("names every step: nothing missing", () => {
    const all = phase(
      "read the task",
      "branch",
      "test-first",
      "prove",
      "review",
      "open the PR",
      "tell the owner",
    );
    expect(missingSteps(all)).toEqual([]);
  });

  test("any step left out is listed, in method order", () => {
    expect(missingSteps(phase("read", "branch", "test-first", "prove", "review", "PR"))).toEqual([
      "tell",
    ]);
    expect(missingSteps(phase("hack"))).toEqual([
      "read",
      "branch",
      "test-first",
      "prove",
      "review",
      "PR",
      "tell",
    ]);
  });

  test("the reminder names what is missing", () => {
    expect(todoReminder(["PR", "tell"])).toContain("PR, tell");
  });
});

const flowAt = (over: Partial<FlowState> = {}): FlowState => ({
  stage: "loop",
  phase: 1,
  task: { id: "1.1", title: "t" },
  step: 7,
  next: "",
  owner: [],
  stranded: undefined,
  base: undefined,
  branch: undefined,
  ahead: true,
  ...over,
});
describe("stranded loop", () => {
  test("a stranded loop is reported", () => {
    const { pi, sent } = fakePi();
    new Session(pi).nudgeStranded(
      flowAt({ stranded: { kind: "uncommitted", text: "1 code file(s) not committed" } }),
    );
    expect(sent[0]?.content).toContain("1 code file(s) not committed");
  });
});

const animated = (): Motion => ({ animate: true, plain: false });
const still = (): Motion => ({ animate: false, plain: true });
const setup = (motion: () => Motion): { s: Session; ctx: ExtensionContext; calls: Calls } => {
  const { pi } = fakePi();
  const { ctx, calls } = fakeCtx("main", kitDir());
  const s = new Session(pi, motion, () => 120);
  s.reset(ctx.ui);
  s.adopt(flowAt({ step: 5 }));
  return { s, ctx, calls };
};

describe("timer", () => {
  const working = { t: "agent_start" as const, at: 1 };
  const ended = { t: "agent_end" as const, at: 2 };

  test("repaints every 100 ms while the agent works and stops at agent_end", () => {
    jest.useFakeTimers();
    try {
      const { s, calls } = setup(animated);
      s.feed(working);
      s.start();
      const before = calls.status.length;
      jest.advanceTimersByTime(350);
      expect(calls.status.length).toBe(before + 3);
      s.stop();
      s.note(ended);
      jest.advanceTimersByTime(1000);
      expect(calls.status.length).toBe(before + 3);
    } finally {
      jest.useRealTimers();
    }
  });

  test("static mode repaints once a second for the clocks, and stops like the animated timer", async () => {
    jest.useFakeTimers();
    try {
      const { s, ctx, calls } = setup(still);
      const start = 1_000_000;
      setSystemTime(new Date(start));
      s.feed({ t: "agent_start", at: start });
      await s.toggle(ctx);
      s.adopt(flowAt({ step: 5 }));
      s.start();
      const before = calls.status.length;
      jest.advanceTimersByTime(3000);
      expect(calls.status.length).toBe(before + 3);
      expect(calls.status.at(-1)).toContain("0:03");
      await s.toggle(ctx);
      s.note(ended);
      s.stop();
      const after = calls.status.length;
      jest.advanceTimersByTime(3000);
      expect(calls.status.length).toBe(after);
      s.feed(working);
      s.start();
      await s.toggle(ctx);
      const hidden = calls.status.length;
      jest.advanceTimersByTime(3000);
      expect(calls.status.length).toBe(hidden + 3);
      expect(calls.status.at(-1)).toContain("/flow shows");
      s.note(ended);
      s.stop();
      const stopped = calls.status.length;
      jest.advanceTimersByTime(3000);
      expect(calls.status.length).toBe(stopped);
      s.feed(working);
      await s.toggle(ctx);
      const shown = calls.status.length;
      jest.advanceTimersByTime(2000);
      expect(calls.status.length).toBe(shown + 2);
      expect(calls.status.at(-1)).toBeFalsy();
      s.stop();
    } finally {
      jest.useRealTimers();
    }
  });

  test("no timer when idle, or twice", () => {
    jest.useFakeTimers();
    try {
      const idle = setup(animated);
      idle.s.start();
      jest.advanceTimersByTime(500);
      expect(idle.calls.status.length).toBe(0);

      const dbl = setup(animated);
      dbl.s.feed(working);
      dbl.s.start();
      dbl.s.start();
      const m = dbl.calls.status.length;
      jest.advanceTimersByTime(200);
      expect(dbl.calls.status.length).toBe(m + 2);
      dbl.s.stop();
    } finally {
      jest.useRealTimers();
    }
  });

  test("/flow hide slows the timer to the clock rate, show restores it; reset stops it", async () => {
    jest.useFakeTimers();
    try {
      const { s, ctx, calls } = setup(animated);
      s.feed(working);
      s.start();
      await s.toggle(ctx);
      const hidden = calls.status.length;
      jest.advanceTimersByTime(2000);
      expect(calls.status.length).toBe(hidden + 2);
      await s.toggle(ctx);
      const shown = calls.status.length;
      jest.advanceTimersByTime(200);
      expect(calls.status.length).toBe(shown + 2);
      s.reset(ctx.ui);
      const reset = calls.status.length;
      jest.advanceTimersByTime(500);
      expect(calls.status.length).toBe(reset);
    } finally {
      jest.useRealTimers();
    }
  });
});
