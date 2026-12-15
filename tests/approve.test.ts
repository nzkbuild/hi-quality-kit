import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import {
  approve,
  baseRatchet,
  buildRow,
  findings,
  nextId,
  refusal,
  undoCommit,
} from "../templates/.omp/scripts/approve";
import type { Deps, Ratchet } from "../templates/.omp/scripts/approve";
import { ownerApproved } from "../templates/.omp/scripts/gate-ratchet";
import { gitRepo, gitSync } from "./helpers";

const DECISIONS = "docs/DECISIONS.md";
const HEAD =
  "| # | Date | Decision | Options | Why | Who |\n|---|---|---|---|---|---|\n";
const ALLOW = ["gitleaks", "allow"].join(":");
const SUMMARY =
  "gate-ratchet: gate config may only get stricter. Undo the loosening, or ask the owner and record a DECISIONS row naming the file with Who = owner.";
const output = (...text: string[]): string =>
  [...text.map((t) => `gate-ratchet: ${t}`), SUMMARY].join("\n");
const FINDINGS = output(
  ".jscpd.json: .jscpd.json created (direction cannot be checked)",
  "knip.json: knip ignore added",
  ".omp/kit-lock.json changed: kit upgrades need a DECISIONS row"
);
const MISMATCH =
  "kit-managed .omp/scripts/x.ts differs from .omp/kit-lock.json";
const red = (text: string): Ratchet => ({ code: 1, output: text });
const green: Ratchet = { code: 0, output: "" };

const stub = (word: string): string =>
  `console.error("gate-ratchet: ${word}.json: from ${word}");\nprocess.exitCode = 1;\n`;

// The first ratchet run fails with FINDINGS; every later one passes, as after a row that clears them.
const setup = (over: Partial<Deps> = {}, answer = "y") => {
  const root = gitRepo({
    [DECISIONS]: `${HEAD}| D7 | 2026-01-01 | a | b | c | agent |\n`,
  });
  const git = gitSync(root);
  const runs = [red(FINDINGS)];
  const shown: string[] = [];
  const deps: Deps = {
    env: {},
    isTTY: true,
    argv: [],
    root,
    date: "2026-12-14",
    ratchet: () => runs.shift() ?? green,
    ask: () => answer,
    commit: (message) =>
      git(["commit", "-m", message, "--only", "--", DECISIONS]) === undefined
        ? undefined
        : git(["rev-parse", "HEAD"])?.trim(),
    undo: (sha) => undoCommit(root, sha),
    out: (text) => {
      shown.push(text);
    },
    ...over,
  };
  return {
    root,
    deps,
    runs,
    shown,
    decisions: () => readFileSync(nodePath.join(root, DECISIONS), "utf-8"),
  };
};

describe("refusal", () => {
  test.each([
    "OMP_BASH_SESSION",
    "PI_SESSION_ID",
    "CLAUDECODE",
    "CODEX_SANDBOX",
    "OMPCODE",
  ])("agent env %s refuses even with a TTY", (key) => {
    expect(refusal({ [key]: "1" }, true)).toContain(key);
  });
  test("no TTY refuses; a clean env with a TTY runs", () => {
    expect(refusal({}, false)).toContain("terminal");
    expect(refusal({ CLAUDECODE: "" }, true)).toBeUndefined();
  });
});

describe("findings", () => {
  test("each line is keyed by what a DECISIONS row must name; the summary is no finding", () => {
    const text = output(
      ".jscpd.json: .jscpd.json created (direction cannot be checked)",
      "knip.json: knip ignore added",
      "knip.json: another",
      ".omp/kit-lock.json changed: kit upgrades need a row",
      `a.ts: ${ALLOW} added: key // ${ALLOW}`
    );
    expect(findings(text)).toEqual({
      keys: [".jscpd.json", "knip.json", ".omp/kit-lock.json", ALLOW],
      stuck: [],
    });
  });
  test("what no row clears is listed apart: lock mismatch, lock deleted, symlink", () => {
    const text = output(
      MISMATCH,
      ".omp/kit-lock.json deleted: kit-managed files are no longer pinned",
      "bunfig.toml: a symlink; gate files must be regular files",
      "knip.json: knip ignore added"
    );
    expect(findings(text)).toEqual({
      keys: ["knip.json"],
      stuck: [
        MISMATCH,
        ".omp/kit-lock.json deleted: kit-managed files are no longer pinned",
        "bunfig.toml: a symlink; gate files must be regular files",
      ],
    });
  });
});

describe("approve", () => {
  test("nextId counts up from the highest id", () => {
    expect(
      nextId(`${HEAD}| D7 | x | | | | agent |\n| D3 | x | | | | agent |`)
    ).toBe("D8");
    expect(nextId("")).toBe("D1");
  });
  test("the row it builds satisfies the ratchet's owner check for each key", () => {
    const keys = [".jscpd.json", "knip.json", ".omp/kit-lock.json", ALLOW];
    const row = buildRow("D8", "2026-12-14", keys);
    for (const key of keys) {
      expect(ownerApproved(HEAD, `${HEAD}${row}`, key)).toBe(true);
    }
  });
  test("--dry-run prints the row and writes nothing", () => {
    const { deps, shown, decisions } = setup({ argv: ["--dry-run"] });
    expect(approve(deps)).toBe(0);
    expect(shown.join("\n")).toContain("| D8 | 2026-12-14 |");
    expect(shown.join("\n")).toContain("| owner |");
    expect(decisions()).not.toContain("D8");
  });
  test("y appends the row, commits only the DECISIONS file, and the re-run passes", () => {
    const { root, deps, decisions } = setup();
    const git = gitSync(root);
    writeFileSync(nodePath.join(root, "other.txt"), "x");
    git(["add", "other.txt"]);
    expect(approve(deps)).toBe(0);
    expect(decisions()).toContain("| D8 | 2026-12-14 |");
    expect(git(["show", "--name-only", "--format=%s", "HEAD"])?.trim()).toBe(
      `docs: record owner approval of gate changes\n\n${DECISIONS}`
    );
  });
  test("a gitleaks allow finding is cleared through the allow key", () => {
    const { deps, runs, decisions } = setup();
    runs[0] = red(output(`a.ts: ${ALLOW} added: k // ${ALLOW}`));
    expect(approve(deps)).toBe(0);
    expect(decisions()).toContain(
      `Owner approves the gate changes in ${ALLOW},`
    );
    expect(ownerApproved(HEAD, decisions(), ALLOW)).toBe(true);
  });
  test("a lock mismatch refuses, lists it and names the fix; nothing is asked or written", () => {
    let asked = false;
    const { deps, runs, shown, decisions } = setup({
      ask: () => {
        asked = true;
        return "y";
      },
    });
    runs[0] = red(`${FINDINGS}\ngate-ratchet: ${MISMATCH}`);
    expect(approve(deps)).toBe(1);
    expect(asked).toBe(false);
    expect(shown.join("\n")).toContain(MISMATCH);
    expect(shown.join("\n")).toContain("init-project.ts");
    expect(decisions()).not.toContain("D8");
  });
  test.each([
    ["a crash", "error: boom\n    at main (gate-ratchet.ts:1)"],
    [
      "an unresolved base",
      "gate-ratchet: cannot resolve base origin/x; fetch it and run again.",
    ],
  ])(
    "%s (non-zero, no finding) fails with the ratchet's output",
    (_name, text) => {
      const { deps, runs, shown, decisions } = setup();
      runs[0] = red(text);
      expect(approve(deps)).toBe(1);
      expect(shown.join("\n")).toContain(text);
      expect(decisions()).not.toContain("D8");
    }
  );
  test("a green ratchet needs no row", () => {
    const { deps, runs, shown } = setup();
    runs[0] = green;
    expect(approve(deps)).toBe(0);
    expect(shown.join("\n")).toContain("nothing");
  });
  test("a row that does not clear the ratchet is undone: commit dropped, file restored", () => {
    const { root, deps, runs, shown, decisions } = setup();
    const before = decisions();
    runs.push(red(output("knip.json: still")));
    expect(approve(deps)).toBe(1);
    expect(decisions()).toBe(before);
    expect(gitSync(root)(["log", "-1", "--format=%s"])?.trim()).toBe("base");
    expect(gitSync(root)(["status", "--porcelain"])?.trim()).toBe("");
    expect(shown.join("\n")).toContain("still");
  });
  test("a row is not undone once another commit landed: it stays and the owner is told", () => {
    const { root, deps, shown, decisions } = setup();
    let runs = 0;
    deps.ratchet = () => {
      const first = runs === 0;
      runs += 1;
      if (first) {
        return red(FINDINGS);
      }
      writeFileSync(nodePath.join(root, "other.txt"), "x");
      gitSync(root)(["add", "other.txt"]);
      gitSync(root)(["commit", "-qm", "other"]);
      return red(output("knip.json: still"));
    };
    expect(approve(deps)).toBe(1);
    expect(decisions()).toContain("| D8 | 2026-12-14 |");
    expect(gitSync(root)(["log", "-1", "--format=%s"])?.trim()).toBe("other");
    expect(shown.join("\n")).toMatch(/commit landed after.*row stays/su);
  });
  test("baseRatchet runs the base commit's scripts, not the head's", () => {
    const root = gitRepo({ ".omp/scripts/gate-ratchet.ts": stub("base") });
    const git = gitSync(root);
    const base = git(["rev-parse", "HEAD"])?.trim() ?? "";
    writeFileSync(
      nodePath.join(root, ".omp/scripts/gate-ratchet.ts"),
      stub("head")
    );
    git(["commit", "-qam", "head"]);
    const result = baseRatchet(root, base);
    expect(result.code).toBe(1);
    expect(result.output).toContain("from base");
    expect(result.output).not.toContain("from head");
  });
  test("anything but y writes nothing", () => {
    const { deps, decisions } = setup({}, "n");
    expect(approve(deps)).toBe(1);
    expect(decisions()).not.toContain("D8");
  });
  test("under an agent env or without a TTY it stops before running the ratchet", () => {
    for (const over of [{ env: { OMP_BASH_SESSION: "s" } }, { isTTY: false }]) {
      let ran = false;
      const { deps, decisions } = setup({
        ...over,
        ratchet: () => {
          ran = true;
          return red(FINDINGS);
        },
      });
      expect(approve(deps)).toBe(1);
      expect(ran).toBe(false);
      expect(decisions()).not.toContain("D8");
    }
  });
  test("run as a script without a TTY it exits 1 and says so", () => {
    const { root } = setup();
    const proc = Bun.spawnSync(
      [
        process.execPath,
        nodePath.join(import.meta.dir, "../templates/.omp/scripts/approve.ts"),
      ],
      {
        cwd: root,
        stdout: "pipe",
        stdin: "ignore",
        env: { PATH: Bun.env["PATH"] ?? "" },
      }
    );
    expect(proc.exitCode).toBe(1);
    expect(proc.stdout.toString()).toContain("terminal");
  });
});
