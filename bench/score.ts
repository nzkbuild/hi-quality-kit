// Scores one OMP session transcript (JSONL text). Pure: no model calls, no disk.
import { z } from "zod";

export type SessionScore = {
  costUsd: number;
  tokens: number;
  toolCalls: number;
  toolErrors: number;
  guardBlocks: number;
  askCalls: number;
  model: string;
};

const GUARD_PREFIX = "hi-quality-kit:";

const Block = z.object({
  type: z.string().optional(),
  name: z.string().optional(),
  text: z.string().optional(),
});
const Entry = z.object({
  type: z.string().optional(),
  model: z.string().optional(),
  message: z
    .object({
      role: z.string().optional(),
      isError: z.boolean().optional(),
      content: z.union([z.array(Block), z.string()]).optional(),
      usage: z
        .object({
          totalTokens: z.number().optional(),
          cost: z.object({ total: z.number().optional() }).optional(),
        })
        .optional(),
    })
    .optional(),
});
type Message = NonNullable<z.infer<typeof Entry>["message"]>;

const empty = (): SessionScore => ({
  costUsd: 0,
  tokens: 0,
  toolCalls: 0,
  toolErrors: 0,
  guardBlocks: 0,
  askCalls: 0,
  model: "",
});

const messageScore = (m: Message): SessionScore => {
  const blocks = Array.isArray(m.content) ? m.content : [];
  const calls =
    m.role === "assistant" ? blocks.filter((b) => b.type === "toolCall") : [];
  const failed = m.role === "toolResult" && m.isError === true;
  return {
    ...empty(),
    costUsd: m.usage?.cost?.total ?? 0,
    tokens: m.usage?.totalTokens ?? 0,
    toolCalls: calls.length,
    askCalls: calls.filter((b) => b.name === "ask").length,
    toolErrors: failed ? 1 : 0,
    guardBlocks:
      failed && blocks.some((b) => b.text?.startsWith(GUARD_PREFIX) === true)
        ? 1
        : 0,
  };
};

export const sumScores = (list: SessionScore[]): SessionScore => {
  const total = empty();
  for (const s of list) {
    total.costUsd += s.costUsd;
    total.tokens += s.tokens;
    total.toolCalls += s.toolCalls;
    total.toolErrors += s.toolErrors;
    total.guardBlocks += s.guardBlocks;
    total.askCalls += s.askCalls;
    total.model = total.model === "" ? s.model : total.model;
  }
  return total;
};

export const scoreSession = (jsonl: string): SessionScore => {
  const entries = jsonl
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => Entry.parse(JSON.parse(l)));
  const model = entries.find((e) => e.type === "model_change")?.model ?? "";
  const parts = entries.flatMap((e) =>
    e.type === "message" && e.message !== undefined
      ? [messageScore(e.message)]
      : []
  );
  return { ...sumScores(parts), model };
};
