import { describe, expect, jest, test } from "bun:test";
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
    getThinkingLevel: () => [].at(0),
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

type Calls = { widgets: number; unmounts: number; status: string[] };
const fakeCtx = (kind: "main" | "sub", cwd: string): { ctx: ExtensionContext; calls: Calls } => {
  const calls: Calls = { widgets: 0, unmounts: 0, status: [] };
  const ctx: unknown = {
    cwd,
    agent: { kind },
    model: { id: "opus-5.5" },
    getContextUsage: () => ({ percent: 10 }),
    sessionManager: { getBranch: () => [] },
    ui: {
      theme: { fg: (_c: string, text: string) => text, bold: (text: string) => text },
      setTitle: () => {},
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

  test("a todo result mounts the panel in a plain session; malformed phases are ignored", async () => {
    const { pi, fire } = fakePi();
    kitFlow(pi);
    const { ctx, calls } = fakeCtx("main", gitRepo({ "a.txt": "x" }));
    await fire("session_start", {}, ctx);
    await fire("tool_result", todoResult([{ name: "A", tasks: "nope" }, 7, null]), ctx);
    expect(calls.widgets).toBe(0);
    await fire(
      "tool_result",
      todoResult([{ name: "A", tasks: [{ content: "x", status: "in_progress" }] }, { tasks: [] }]),
      ctx,
    );
    expect(calls.widgets).toBe(1);
    expect(calls.status.at(-1)).toContain("0/1");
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
    expect(calls.status.at(-1)).toContain("/flow shows");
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
  pushed: true,
  base: undefined,
  branch: undefined,
  ahead: undefined,
  ...over,
});
const run = (command: string, text = "ok") => ({
  t: "result" as const,
  at: 1,
  id: "b",
  name: "bash",
  input: { command },
  isError: false,
  text,
});

describe("pushed, no PR", () => {
  test("a new session on a pushed branch does not nag", () => {
    const { pi, sent } = fakePi();
    new Session(pi).nudgeStranded(flowAt());
    expect(sent.length).toBe(0);
  });

  test("after this session pushed, it nags once", () => {
    const { pi, sent } = fakePi();
    const s = new Session(pi);
    s.adopt(flowAt({ pushed: false }));
    s.adopt(flowAt());
    s.nudgeStranded(flowAt());
    s.nudgeStranded(flowAt());
    expect(sent.length).toBe(1);
    expect(sent[0]?.content).toContain("branch pushed, no PR opened");
  });

  test("a push and a PR in one command line do not nag", () => {
    const { pi, sent } = fakePi();
    const s = new Session(pi);
    s.adopt(flowAt({ pushed: false }));
    s.feed(
      run("git push -u origin feat/x && gh pr create --fill", "https://github.com/o/r/pull/9"),
    );
    s.adopt(flowAt());
    s.nudgeStranded(flowAt());
    expect(sent.length).toBe(0);
  });

  test("once the session opened the PR it does not nag", () => {
    const { pi, sent } = fakePi();
    const s = new Session(pi);
    s.adopt(flowAt({ pushed: false }));
    s.feed(run("gh pr create", "https://github.com/o/r/pull/9"));
    s.adopt(flowAt());
    s.nudgeStranded(flowAt());
    expect(sent.length).toBe(0);
  });

  test("a new session that pushes to a branch with an open PR sends nothing", () => {
    const { pi, sent } = fakePi();
    const s = new Session(pi);
    s.adopt(flowAt());
    s.feed(run("git push"));
    s.adopt(flowAt());
    s.nudgeStranded(flowAt());
    expect(sent.length).toBe(0);
  });

  test("a stranded loop is still reported", () => {
    const { pi, sent } = fakePi();
    new Session(pi).nudgeStranded(
      flowAt({ pushed: false, stranded: "1 code file(s) not committed" }),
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

  test("no timer when static, when idle, or twice", () => {
    jest.useFakeTimers();
    try {
      const quiet = setup(still);
      quiet.s.feed(working);
      quiet.s.start();
      const n = quiet.calls.status.length;
      jest.advanceTimersByTime(500);
      expect(quiet.calls.status.length).toBe(n);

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

  test("/flow hide stops the timer, show restarts it while the agent works; reset stops it", async () => {
    jest.useFakeTimers();
    try {
      const { s, ctx, calls } = setup(animated);
      s.feed(working);
      s.start();
      await s.toggle(ctx);
      const hidden = calls.status.length;
      jest.advanceTimersByTime(500);
      expect(calls.status.length).toBe(hidden);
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
