import type { ExtensionContext } from "@oh-my-pi/pi-coding-agent/extensibility/extensions";
import { flowState, promptBlock } from "./kit-flow/repo";
import { Session } from "./kit-flow/session";
import type { FlowApi } from "./kit-flow/session";
import type { TodoPhase } from "@oh-my-pi/pi-coding-agent/tools/details/todo";

const textOf = (content: ReadonlyArray<{ type: string; text?: string }>): string =>
  content.map((part) => part.text ?? "").join("\n");

const isPhase = (value: unknown): value is TodoPhase =>
  typeof value === "object" &&
  value !== null &&
  "name" in value &&
  "tasks" in value &&
  Array.isArray(value.tasks);

const phasesOf = (details: unknown): TodoPhase[] | undefined => {
  const rec = new Map(
    typeof details === "object" && details !== null ? Object.entries(details) : [],
  );
  const phases: unknown = rec.get("phases");
  return Array.isArray(phases) ? phases.filter((p): p is TodoPhase => isPhase(p)) : undefined;
};

const isMain = (ctx: ExtensionContext): boolean => ctx.agent.kind !== "sub";

const onLifecycle = (pi: FlowApi, s: Session): void => {
  pi.on("session_start", async (_event, ctx) => {
    if (!isMain(ctx)) {
      return;
    }
    s.reset(ctx.ui);
    await s.refresh(ctx);
  });
  pi.on("before_agent_start", async (event, ctx) => {
    const state = isMain(ctx) ? await flowState(ctx.cwd, s.exec(ctx)) : undefined;
    if (isMain(ctx)) {
      s.adopt(state);
    }
    return state === undefined
      ? undefined
      : { systemPrompt: [...event.systemPrompt, promptBlock(state)] };
  });
  pi.on("agent_start", (_event, ctx) => {
    if (isMain(ctx)) {
      s.feed({ t: "agent_start", at: Date.now() });
      s.start();
    }
  });
  pi.on("turn_end", async (_event, ctx) => {
    if (isMain(ctx)) {
      await s.refresh(ctx);
    }
  });
  pi.on("session_shutdown", (_event, ctx) => {
    if (isMain(ctx)) {
      s.stop();
    }
  });
};

const onAgentEnd = (pi: FlowApi, s: Session): void => {
  pi.on("agent_end", async (_event, ctx) => {
    if (!isMain(ctx)) {
      return;
    }
    s.stop();
    s.note({ t: "agent_end", at: Date.now() });
    s.nudgeStranded(await s.refresh(ctx));
  });
};

const onTools = (pi: FlowApi, s: Session): void => {
  pi.on("tool_call", (event, ctx) => {
    if (isMain(ctx)) {
      const { toolName: name } = event;
      s.feed({ t: "call", at: Date.now(), name, input: { ...event.input } });
    }
  });
  pi.on("tool_result", (event, ctx) => {
    if (!isMain(ctx)) {
      return;
    }
    s.feed({
      t: "result",
      at: Date.now(),
      name: event.toolName,
      input: { ...event.input },
      isError: event.isError,
      text: textOf(event.content),
      phases: event.toolName === "todo" ? phasesOf(event.details) : undefined,
    });
    if (event.toolName === "todo") {
      s.remindTodo();
    }
  });
};

export default function kitFlow(pi: FlowApi): void {
  const s = new Session(pi);
  onLifecycle(pi, s);
  onAgentEnd(pi, s);
  onTools(pi, s);
  pi.registerCommand("flow", {
    description: "Show or hide the flow panel above the editor",
    handler: async (_args, ctx) => {
      if (s.flow === undefined) {
        ctx.ui.notify("The flow panel shows only in kit projects.", "info");
        return;
      }
      await s.toggle(ctx);
    },
  });
}
