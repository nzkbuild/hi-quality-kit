import { expect, test } from "bun:test";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import { KIT_ROOT } from "../scripts/lib";
import { gitRepo, gitSync, tree } from "./helpers";

// A stub `codegraph` logs its calls; `init` makes the map folder as the real one does.
const STUB = `#!/bin/sh
echo "$1" >> "$CALLS"
[ "$1" = init ] && mkdir .codegraph && touch .codegraph/db
[ "$1" = sync ] && [ -n "$FAIL_SYNC" ] && exit 1
[ "$1" = callers ] && echo "callers of $2"
[ "$1" = affected ] && echo "$*"
exit 0
`;

const setup = () => {
  const root = gitRepo({ "src/a.ts": "export const a = 1;\n" });
  const bin = tree({ codegraph: STUB });
  chmodSync(nodePath.join(bin, "codegraph"), 0o755);
  const calls = nodePath.join(bin, "calls");
  writeFileSync(calls, "");
  const cg = (args: string[], env: Record<string, string> = {}, cwd = root) => {
    const proc = Bun.spawnSync(
      [nodePath.join(KIT_ROOT, "scripts/cg"), ...args],
      {
        cwd,
        env: {
          ...Bun.env,
          ...env,
          CALLS: calls,
          PATH: `${bin}:${Bun.env["PATH"]}`,
        },
        stderr: "pipe",
      }
    );
    return { code: proc.exitCode, out: proc.stdout.toString() };
  };
  return {
    root,
    cg,
    log: () => readFileSync(calls, "utf-8").trim().split("\n"),
  };
};

test("cg maps a repo once, refreshes before every later answer, and leaves git clean", () => {
  const { root, cg, log } = setup();
  expect(cg(["callers", "a"])).toEqual({ code: 0, out: "callers of a\n" });
  cg(["callers", "a"], {}, nodePath.join(root, "src"));
  expect(log()).toEqual(["init", "callers", "sync", "callers"]);
  expect(gitSync(root)(["status", "--porcelain"])).toBe("");
  const exclude = readFileSync(
    nodePath.join(root, ".git/info/exclude"),
    "utf-8"
  );
  expect(
    exclude.split("\n").filter((row) => row === ".codegraph/")
  ).toHaveLength(1);
});

test("cg gives no answer when the refresh fails, never a stale one", () => {
  const { cg, log } = setup();
  cg(["callers", "a"]);
  const stale = cg(["callers", "a"], { FAIL_SYNC: "1" });
  expect(stale.code).not.toBe(0);
  expect(stale.out).toBe("");
  expect(log().at(-1)).toBe("sync");
});

test("cg affected names files from the root, wherever it runs, and refuses an unknown one", () => {
  const { root, cg } = setup();
  const src = nodePath.join(root, "src");
  for (const [file, cwd] of [
    ["src/a.ts", root],
    ["a.ts", src],
    ["../src/a.ts", src],
    [nodePath.join(src, "a.ts"), src],
  ] as const) {
    expect(cg(["affected", file], {}, cwd)).toEqual({
      code: 0,
      out: "affected src/a.ts\n",
    });
  }
  writeFileSync(nodePath.join(src, "[é].ts"), "");
  writeFileSync(nodePath.join(src, "é.ts"), "");
  expect(cg(["affected", "[é].ts"], {}, src).out).toBe("affected src/[é].ts\n");
  const unknown = cg(["affected", "gone.ts"]);
  expect(unknown.code).not.toBe(0);
  expect(unknown.out).toBe("");
});

test("cg outside a git repo fails and maps nothing", () => {
  const { cg, log } = setup();
  expect(cg(["callers", "a"], {}, tree()).code).not.toBe(0);
  expect(log()).toEqual([""]);
});
