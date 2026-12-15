// Doctor helpers kept out of lib.ts: concurrent subprocesses.

import type { RunResult } from "./lib";

/** Async `run` for independent subprocesses; at most one per core runs, since each OMP start is CPU-bound. */
let slots = navigator.hardwareConcurrency;
const waiting: Array<(value: null) => void> = [];
export const runAsync = async (cmd: string[]): Promise<RunResult> => {
  if (slots === 0) {
    const { promise, resolve } = Promise.withResolvers<null>();
    waiting.push(resolve);
    await promise;
  } else {
    slots -= 1;
  }
  try {
    const proc = Bun.spawn(cmd, {
      stdout: "pipe",
      stderr: "pipe",
      env: process.env,
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    return { code, stdout, stderr };
  } finally {
    const next = waiting.shift();
    if (next === undefined) {
      slots += 1;
    } else {
      next(null);
    }
  }
};

/** Stdout of a finished command; throws the one error template when it exited non-zero. */
export const stdoutOrThrow = (cmd: string[], result: RunResult): string => {
  if (result.code !== 0) {
    throw new Error(
      `${cmd.join(" ")} failed (${result.code}):\n${result.stdout}\n${result.stderr}`
    );
  }
  return result.stdout;
};

/** Async `mustRun`: same error text. */
export const mustRunAsync = async (cmd: string[]): Promise<string> =>
  stdoutOrThrow(cmd, await runAsync(cmd));

/** One doctor check; `fix` is the single command that clears it. */
export type Check = {
  name: string;
  ok: boolean;
  detail: string;
  warn?: boolean;
  fix?: string;
};

// Most kit checks clear with a re-run of the installer.
const DEFAULT_FIX = "bun scripts/install.ts";

/** A doctor output line; every failing or warning line ends with `fix: <command>`. */
export const formatCheck = (item: Check): string => {
  if (item.ok) {
    return `ok   ${item.name}: ${item.detail}`;
  }
  const mark = item.warn === true ? "warn" : "FAIL";
  return `${mark} ${item.name}: ${item.detail}; fix: ${item.fix ?? DEFAULT_FIX}`;
};
