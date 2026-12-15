import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { scoreSession, sumScores } from "../bench/score";

const fixture = readFileSync(
  `${import.meta.dir}/../bench/fixtures/session.jsonl`,
  "utf-8"
);

test("scores cost, tokens, tool calls, errors, guard blocks and asks", () => {
  expect(scoreSession(fixture)).toEqual({
    costUsd: 0.375,
    tokens: 1500,
    toolCalls: 2,
    toolErrors: 2,
    guardBlocks: 1,
    askCalls: 1,
    model: "anthropic/claude-opus-5-5",
  });
});

test("sums sessions", () => {
  const one = scoreSession(fixture);
  expect(sumScores([one, one]).costUsd).toBe(0.75);
  expect(sumScores([]).tokens).toBe(0);
});
