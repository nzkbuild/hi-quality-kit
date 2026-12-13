import type {
  ExtensionAPI,
  ExtensionContext,
} from "@oh-my-pi/pi-coding-agent/extensibility/extensions";
import { flowState, promptBlock } from "./kit-flow/repo";
import { Session } from "./kit-flow/session";
import type { TodoPhase } from "./kit-flow/tracker";

export { STAGES, STEPS } from "./kit-flow/model";
export type { FlowState, Stage } from "./kit-flow/model";
export { flowState, promptBlock, strandMessage } from "./kit-flow/repo";

export { missingSteps, todoReminder } from "./kit-flow/todo-steps";

const textOf = (content: ReadonlyArray<{ type: string; text?: string }>): string =>
  content.map((part) => part.text ?? "").join("\n");

const isPhase = (value: unknown): value is TodoPhase =>
  typeof value === "object" && value !== null && "name" in value && "tasks" in value;

const phasesOf = (details: unknown): TodoPhase[] | undefined => {
  const rec = new Map(
    typeof details === "object" && details !== null ? Object.entries(details) : [],
  );
  const phases: unknown = rec.get("phases");
  return Array.isArray(phases) ? phases.filter((p): p is TodoPhase => isPhase(p)) : undefined;
};

const isMain = (ctx: ExtensionContext): boolean => ctx.agent.kind !== "sub";

const onLifecycle = (pi: ExtensionAPI, s: Session): void => {
  pi.on("session_start", async (_event, ctx) => {
    if (!isMain(ctx)) {
      return;
    }
    s.reset(ctx.ui);
    await s.refresh(ctx);
  });
  pi.on("before_agent_start", async (event, ctx) => {
    const state = isMain(ctx) ? await flowState(ctx.cwd, s.exec(ctx)) : undefined;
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
  pi.on("turn_start", (_event, ctx) => {
    if (isMain(ctx)) {
      s.feed({ t: "turn_start", at: Date.now() });
    }
  });
  pi.on("turn_end", async (_event, ctx) => {
    if (isMain(ctx)) {
      s.note({ t: "turn_end", at: Date.now() });
      await s.refresh(ctx);
    }
  });
  pi.on("session_shutdown", (_event, ctx) => {
    if (isMain(ctx)) {
      s.stop();
    }
  });
};

const onAgentEnd = (pi: ExtensionAPI, s: Session): void => {
  pi.on("agent_end", async (_event, ctx) => {
    if (!isMain(ctx)) {
      return;
    }
    s.stop();
    s.note({ t: "agent_end", at: Date.now() });
    s.nudgeStranded(await s.refresh(ctx));
  });
};

const onTools = (pi: ExtensionAPI, s: Session): void => {
  pi.on("tool_execution_start", (event, ctx) => {
    if (isMain(ctx)) {
      s.feed({ t: "tool_start", at: Date.now(), id: event.toolCallId, name: event.toolName });
    }
  });
  pi.on("tool_execution_end", (event, ctx) => {
    if (isMain(ctx)) {
      s.feed({ t: "tool_end", at: Date.now(), id: event.toolCallId });
    }
  });
  pi.on("tool_call", (event, ctx) => {
    if (isMain(ctx)) {
      const { toolCallId: id, toolName: name } = event;
      s.feed({ t: "call", at: Date.now(), id, name, input: { ...event.input } });
    }
  });
  pi.on("tool_result", (event, ctx) => {
    if (!isMain(ctx)) {
      return;
    }
    s.feed({
      t: "result",
      at: Date.now(),
      id: event.toolCallId,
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
  pi.on("message_end", (event, ctx) => {
    const { message } = event;
    if (isMain(ctx) && message.role === "assistant") {
      const { output, cost } = message.usage;
      s.feed({ t: "message", at: Date.now(), model: message.model, output, cost: cost.total });
    }
  });
};

export default function kitFlow(pi: ExtensionAPI): void {
  const s = new Session(pi);
  onLifecycle(pi, s);
  onAgentEnd(pi, s);
  onTools(pi, s);
  pi.registerCommand("flow", {
    description: "Show or hide the flow panel above the editor",
    handler: async (_args, ctx) => {
      await s.toggle(ctx);
    },
  });
}
