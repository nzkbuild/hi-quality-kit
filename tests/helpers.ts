import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import type { Exec } from "../templates/.omp/scripts/gates";

const IDENTITY = ["-c", "user.name=t", "-c", "user.email=t@t"];

/** A fresh temp dir holding `files` (path → text). */
export const tree = (files: Record<string, string> = {}): string => {
  const root = mkdtempSync(nodePath.join(tmpdir(), "hqk-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(nodePath.join(root, path, ".."), { recursive: true });
    writeFileSync(nodePath.join(root, path), text);
  }
  return root;
};

/** Runs commands in `cwd`, as the hooks' exec does; stderr is dropped. */
export const execIn =
  (cwd: string): Exec =>
  async (cmd, args) => {
    const proc = Bun.spawn([cmd, ...args], {
      cwd,
      stdout: "pipe",
      stderr: "ignore",
    });
    const stdout = await new Response(proc.stdout).text();
    return { code: await proc.exited, stdout };
  };

/** git in `cwd` with a test identity; resolves to trimmed stdout, throws on a non-zero exit. */
export const gitIn =
  (cwd: string) =>
  async (...args: string[]): Promise<string> => {
    const { code, stdout } = await execIn(cwd)("git", [...IDENTITY, ...args]);
    if (code !== 0) {
      throw new Error(`git ${args.join(" ")} exited ${code} in ${cwd}`);
    }
    return stdout.trim();
  };

/** Sync git in `cwd` with a test identity: stdout, or undefined on a non-zero exit. */
export const gitSync =
  (cwd: string, env = Bun.env) =>
  (args: string[]): string | undefined => {
    const proc = Bun.spawnSync(["git", ...IDENTITY, ...args], {
      cwd,
      env,
      stdout: "pipe",
    });
    return proc.exitCode === 0 ? proc.stdout.toString() : undefined;
  };

/** A temp repo on `branch` with `files` committed as "base". */
export const gitRepo = (
  files: Record<string, string>,
  branch = "main"
): string => {
  const root = tree(files);
  const git = gitSync(root);
  for (const args of [
    ["init", "-q", "-b", branch],
    ["add", "."],
    ["commit", "-qm", "base"],
  ]) {
    if (git(args) === undefined) {
      throw new Error(`git ${args.join(" ")} failed in ${root}`);
    }
  }
  return root;
};
