import { asRec, text } from "./baseline-read";
import type { Rec, Trace } from "./baseline-read";

export const isUserTurn = (rec: Rec): boolean =>
  rec["type"] === "message" && asRec(rec["message"])["role"] === "user";

export const isSpawn = (rec: Rec): boolean => {
  if (rec["type"] !== "message") {
    return false;
  }
  const content = asRec(rec["message"])["content"];
  return (
    Array.isArray(content) &&
    content.some(
      (c) => asRec(c)["type"] === "toolCall" && asRec(c)["name"] === "task"
    )
  );
};

export const countRecords = (
  traces: Trace[],
  pred: (rec: Rec) => boolean
): number => {
  let n = 0;
  for (const t of traces) {
    n += t.records.filter(pred).length;
  }
  return n;
};

const promptText = (content: unknown): string => {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content.map((c) => text(asRec(c)["text"])).join(" ");
  }
  return "";
};

export const firstPrompt = (records: Rec[]): string => {
  for (const rec of records) {
    const m = asRec(rec["message"]);
    if (rec["type"] === "message" && m["role"] === "user") {
      return promptText(m["content"])
        .replaceAll(/\s+/g, " ")
        .trim()
        .slice(0, 120);
    }
  }
  return "";
};
