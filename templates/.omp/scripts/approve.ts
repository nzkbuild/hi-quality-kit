// Owner approval of gate loosenings: run by the owner in a terminal, never by an agent.
// Runs the ratchet CI runs (the BASE commit's `.omp/scripts`, extracted like the gates workflow does), maps each
// finding to the name a docs/DECISIONS.md row must carry to clear it, shows the row it would add (Who = owner),
// asks y/N, appends the row and commits only that file, then runs the base ratchet again: a row that does not
// clear it is undone. Findings no row clears (kit-lock mismatch, symlinked gate) make it refuse.
// Refuses without a TTY and under an agent session, so an agent cannot use it to sign an owner row.
// Usage: bun .omp/scripts/approve.ts [--dry-run]
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { baseRef } from "./gate-ratchet";

const DECISIONS = "docs/DECISIONS.md";
const AGENT_ENV = new Set([
  "OMP_BASH_SESSION",
  "OMPCODE",
  "PI_SESSION_ID",
  "PI_SESSION_FILE",
  "CLAUDECODE",
]);
// Joined, so this kit file itself never carries the comment.
const ALLOW = ["gitleaks", "allow"].join(":");
const PREFIX = "gate-ratchet: ";
const LOCK = ".omp/kit-lock.json";
// Findings the ratchet reports whatever DECISIONS says.
const STUCK = [
  /^kit-managed .+ differs from \.omp\/kit-lock\.json$/u,
  /^\.omp\/kit-lock\.json deleted: /u,
  /^\S+: a symlink; /u,
];

/** Why this run must stop, or undefined when a person at a terminal runs it. */
export const refusal = (
  env: Record<string, string | undefined>,
  isTTY: boolean
): string | undefined => {
  const marker = Object.keys(env).find(
    (key) =>
      env[key] !== undefined &&
      env[key] !== "" &&
      (AGENT_ENV.has(key) || key.startsWith("CODEX_"))
  );
  if (marker !== undefined) {
    return `approve: refusing to run under an agent session (${marker} is set). Only the owner runs this, in their own terminal.`;
  }
  return isTTY
    ? undefined
    : "approve: needs an interactive terminal (stdin and stdout must be a TTY).";
};

/** The ratchet's findings: `keys` are the names a DECISIONS row must carry (a file path, the allow comment,
 * or the kit lock); `stuck` are findings no row clears. */
export type Findings = { keys: string[]; stuck: string[] };

/** Parses the ratchet's `gate-ratchet: <finding>` lines; the closing summary and lines of another shape are not findings. */
export const findings = (output: string): Findings => {
  const keys = new Set<string>();
  const stuck: string[] = [];
  for (const line of output.split("\n")) {
    const text = line.startsWith(PREFIX) ? line.slice(PREFIX.length) : "";
    if (text.startsWith("gate config may only get stricter")) {
      continue;
    }
    let key = /^(?<key>\S+): /u.exec(text)?.groups?.["key"];
    if (text.startsWith(`${LOCK} changed: `)) {
      key = LOCK;
    } else if (text.includes(`: ${ALLOW} added: `)) {
      key = ALLOW;
    }
    if (STUCK.some((pattern) => pattern.test(text))) {
      stuck.push(text);
    } else if (key !== undefined) {
      keys.add(key);
    }
  }
  return { keys: [...keys], stuck };
};

/** The next free `D<number>` after the highest id in the table. */
export const nextId = (decisions: string): string =>
  `D${Math.max(0, ...[...decisions.matchAll(/^\|\s*D(?<n>\d+)\s*\|/gmu)].map((m) => Number(m.groups?.["n"]))) + 1}`;

/** One DECISIONS table row; its last cell is `owner`, so the ratchet's owner rows accept it. */
export const buildRow = (id: string, date: string, keys: string[]): string =>
  `| ${id} | ${date} | Owner approves the gate changes in ${keys.join(", ")}, as listed by \`gate-ratchet.ts\`. | Undo the changes | The owner reviewed the listed loosenings and accepts them. | owner |`;

/** A ratchet run: its exit code and stdout plus stderr. */
export type Ratchet = { code: number; output: string };

export type Deps = {
  env: Record<string, string | undefined>;
  isTTY: boolean;
  argv: string[];
  root: string;
  date: string;
  ratchet: () => Ratchet;
  ask: (question: string) => string;
  /** Commits the DECISIONS file; the new commit's sha, or undefined when the commit failed. */
  commit: (message: string) => string | undefined;
  /** Drops the commit `sha` while it is still HEAD, keeping the working tree; false when HEAD moved. */
  undo: (sha: string) => boolean;
  out: (text: string) => void;
};

const list = (items: string[]): string =>
  items.map((item) => `  ${item}`).join("\n");

/** Exit code: 0 done or nothing to approve, 1 refused, declined or failed. */
export const approve = (deps: Deps): number => {
  const stop = refusal(deps.env, deps.isTTY);
  if (stop !== undefined) {
    deps.out(stop);
    return 1;
  }
  const first = deps.ratchet();
  if (first.code === 0) {
    deps.out("approve: the ratchet lists nothing that needs an owner row.");
    return 0;
  }
  const { keys, stuck } = findings(first.output);
  if (stuck.length > 0) {
    deps.out(
      `approve: no DECISIONS row clears these:\n${list(stuck)}\nRestore the files from the kit (re-run \`bun .omp/scripts/init-project.ts\`, or \`git checkout <base> -- <file>\`), commit, then run approve again.`
    );
    return 1;
  }
  if (keys.length === 0) {
    deps.out(
      `approve: the ratchet failed with no finding a row can clear:\n${first.output}`
    );
    return 1;
  }
  const file = nodePath.join(deps.root, DECISIONS);
  const existed = existsSync(file);
  const text = existed ? readFileSync(file, "utf-8") : "";
  const row = buildRow(nextId(text), deps.date, keys);
  deps.out(
    `Needs an owner row:\n${list(keys)}\n\nRow to add to ${DECISIONS}:\n${row}`
  );
  if (deps.argv.includes("--dry-run")) {
    return 0;
  }
  if (
    !/^y(?:es)?$/iu.test(deps.ask("Add this row and commit it? [y/N] ").trim())
  ) {
    deps.out("approve: nothing written.");
    return 1;
  }
  const restore = (): void => {
    if (existed) {
      writeFileSync(file, text);
    } else {
      rmSync(file, { force: true });
    }
  };
  appendFileSync(
    file,
    `${text.endsWith("\n") || text === "" ? "" : "\n"}${row}\n`
  );
  const sha = deps.commit("docs: record owner approval of gate changes");
  if (sha === undefined) {
    restore();
    return 1;
  }
  // The ratchet reads DECISIONS from HEAD, so the row is judged once committed.
  const again = deps.ratchet();
  if (again.code !== 0) {
    if (!deps.undo(sha)) {
      deps.out(
        `approve: the row does not clear the ratchet, but another commit landed after the approval commit ${sha}, so it is not undone and the row stays in ${DECISIONS}. Remove it in a new commit if it is wrong.\n${again.output}`
      );
      return 1;
    }
    restore();
    deps.out(
      `approve: the row does not clear the ratchet; it is undone.\n${again.output}`
    );
    return 1;
  }
  return 0;
};

type GitResult = { code: number; stdout: string; stderr: string };

const git = (root: string, args: string[]): GitResult => {
  const proc = Bun.spawnSync(["git", ...args], {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    code: proc.exitCode,
    stdout: proc.stdout.toString(),
    stderr: proc.stderr.toString(),
  };
};

/** Moves HEAD back over the approval commit `sha` and unstages its DECISIONS change; `update-ref` fails, so false, when HEAD is no longer `sha`. */
export const undoCommit = (root: string, sha: string): boolean => {
  if (git(root, ["update-ref", "HEAD", `${sha}^`, sha]).code !== 0) {
    return false;
  }
  git(root, ["reset", "-q", "HEAD", "--", DECISIONS]);
  return true;
};

/** Runs the ratchet as CI does: the `.omp/scripts` of the `base` commit, in a temp dir, against `root`.
 * A base without a ratchet has nothing to ratchet from. */
export const baseRatchet = (root: string, base: string): Ratchet => {
  if (
    git(root, ["cat-file", "-e", `${base}:.omp/scripts/gate-ratchet.ts`])
      .code !== 0
  ) {
    return { code: 0, output: "" };
  }
  const dir = mkdtempSync(nodePath.join(tmpdir(), "hqk-approve-"));
  try {
    const archive = Bun.spawnSync(["git", "archive", base, ".omp/scripts"], {
      cwd: root,
      stdout: "pipe",
      stderr: "pipe",
    });
    const untar = Bun.spawnSync(["tar", "-x", "-C", dir], {
      stdin: archive.stdout,
      stdout: "pipe",
      stderr: "pipe",
    });
    if (archive.exitCode !== 0 || untar.exitCode !== 0) {
      return {
        code: 1,
        output: `${archive.stderr.toString()}${untar.stderr.toString()}`,
      };
    }
    const proc = Bun.spawnSync(
      [process.execPath, nodePath.join(dir, ".omp/scripts/gate-ratchet.ts")],
      {
        cwd: root,
        env: { ...process.env, GATE_BASE: base },
        stdout: "pipe",
        stderr: "pipe",
      }
    );
    return {
      code: proc.exitCode,
      output: `${proc.stdout.toString()}\n${proc.stderr.toString()}`,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

if (import.meta.main) {
  const root =
    git(process.cwd(), ["rev-parse", "--show-toplevel"]).stdout.trim() ||
    process.cwd();
  process.chdir(root);
  process.exitCode = approve({
    env: process.env,
    isTTY: process.stdin.isTTY && process.stdout.isTTY,
    argv: process.argv.slice(2),
    root,
    date: new Date().toISOString().slice(0, 10),
    ratchet: () => {
      const base = baseRef();
      return base === undefined
        ? { code: 0, output: "" }
        : baseRatchet(root, base);
    },
    ask: (question) => {
      process.stdout.write(question);
      const buffer = Buffer.alloc(256);
      return buffer.toString("utf-8", 0, readSync(0, buffer));
    },
    commit: (message) => {
      const done = git(root, [
        "commit",
        "-m",
        message,
        "--only",
        "--",
        DECISIONS,
      ]);
      console.log(done.code === 0 ? done.stdout : done.stderr);
      return done.code === 0
        ? git(root, ["rev-parse", "HEAD"]).stdout.trim()
        : undefined;
    },
    undo: (sha) => undoCommit(root, sha),
    out: (text) => console.log(text),
  });
}
