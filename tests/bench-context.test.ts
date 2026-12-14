import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanProfiles, copyCredentials } from "../scripts/bench-context";
import { CONFIGS, median, parseRun, score, summarize, TASKS } from "../scripts/bench-context-lib";
import { tree } from "./helpers";
import type { Config, Row } from "../scripts/bench-context-lib";

// A stub `omp` on PATH: `auth export` prints the secret (or fails), `auth import -` stores stdin under HOME.
const sandbox = (exportBody: string): { home: string; env: Record<string, string> } => {
  const home = tree();
  const bin = tree();
  writeFileSync(
    join(bin, "omp"),
    `#!/bin/sh\nif [ "$1" = auth ]; then ${exportBody}; fi\ncat > "$HOME/imported-$2"\n`,
  );
  chmodSync(join(bin, "omp"), 0o755);
  return { home, env: { HOME: home, PATH: `${bin}:${Bun.env["PATH"] ?? ""}` } };
};

describe("credential copies", () => {
  const base: Config = { id: "base", cbm: false, codegraph: false, graphify: false };

  test("the importer receives exactly the exported bytes", () => {
    const { home, env } = sandbox("printf 'secret-bytes'; exit 0");
    copyCredentials(base, env);
    expect(readFileSync(join(home, "imported-bc-base"), "utf8")).toBe("secret-bytes");
  });

  test("a failing export throws and imports nothing", () => {
    const { home, env } = sandbox("exit 3");
    expect(() => copyCredentials(base, env)).toThrow("omp auth export failed");
    expect(existsSync(join(home, "imported-bc-base"))).toBe(false);
  });

  test("cleanProfiles removes only the configured bc-<id> profiles", () => {
    const { home, env } = sandbox("exit 0");
    const profiles = join(home, ".omp", "profiles");
    for (const name of [...CONFIGS.map((c) => `bc-${c.id}`), "bc-other", "main"]) {
      mkdirSync(join(profiles, name), { recursive: true });
    }
    cleanProfiles(env);
    expect(existsSync(join(profiles, "bc-other"))).toBe(true);
    expect(existsSync(join(profiles, "main"))).toBe(true);
    expect(CONFIGS.some((c) => existsSync(join(profiles, `bc-${c.id}`)))).toBe(false);
  });
});

const end = (content: object[], usage: object): string =>
  JSON.stringify({ type: "message_end", message: { role: "assistant", content, usage } });

test("parseRun sums assistant usage, counts calls by tool, keeps the last text", () => {
  const stream = [
    "not json",
    JSON.stringify({
      type: "message_end",
      message: { role: "user", content: [{ type: "text", text: "q" }] },
    }),
    end([{ type: "toolCall", name: "bash", arguments: { command: "cd /x && rg -n foo | head" } }], {
      input: 4,
      output: 10,
      cacheRead: 100,
      cacheWrite: 50,
      cost: { total: 0.5 },
    }),
    end([{ type: "toolCall", name: "mcp__x_search", arguments: {} }], {
      input: 1,
      output: 2,
      cacheRead: 150,
      cacheWrite: 0,
    }),
    end([{ type: "text", text: "final answer" }], { input: 1, output: 3, cost: { total: 0.25 } }),
  ].join("\n");
  expect(parseRun(stream)).toEqual({
    input: 6,
    output: 15,
    cacheRead: 250,
    cacheWrite: 50,
    cost: 0.75,
    calls: { "bash:rg": 1, mcp__x_search: 1 },
    answer: "final answer",
  });
});

test("score needs every expected name and no forbidden one, on word boundaries", () => {
  const task = { must: ["placeOrder", "ledger.test.ts"], mustNot: ["refundOrder"] };
  expect(score("placeOrder in x, see ledger.test.ts", task)).toBe(true);
  expect(score("placeOrder only", task)).toBe(false);
  expect(score("placeOrder ledger.test.ts refundOrder", task)).toBe(false);
  expect(score("placeOrderX ledger.test.ts", task)).toBe(false);
  expect(score("placeOrder ledger.test.ts refundOrderLater", task)).toBe(true);
});

test("every task has expected names and none is also forbidden", () => {
  for (const task of TASKS) {
    expect(task.must.length).toBeGreaterThan(0);
    expect(task.must.filter((term) => task.mustNot.includes(term))).toEqual([]);
  }
});

const row = (config: string, pass: boolean, tokensIn: number): Row => ({
  task: "t",
  config,
  rep: 1,
  pass,
  error: "",
  seconds: 10,
  indexSeconds: {},
  tokensIn,
  metrics: {
    input: 0,
    output: 5,
    cacheRead: 0,
    cacheWrite: 0,
    cost: 0.1,
    calls: { a: 2 },
    answer: "",
  },
});

test("median and summarize", () => {
  expect(median([3, 1, 2])).toBe(2);
  expect(median([1, 2, 3, 10])).toBe(2.5);
  const table = summarize([row("base", true, 100), row("base", false, 300)], ["base"]);
  expect(table[1]).toEqual(["base", "200", "5", "2", "10", "0.100", "1/2"]);
});
