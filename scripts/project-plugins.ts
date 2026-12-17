import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { z } from "zod";

import { MARKETPLACE, PluginList, mustRun, run, versions } from "./lib";
import type { Stack } from "./lib";
import { cloneFiles } from "./project-setup";

/**
 * Installs the plugins of the project's stacks into its own `.omp/plugins` registry (`--scope project`), so their
 * skills load only here. A failing install is reported with its fix, never fatal.
 */
export const installStackPlugins = (
  root: string,
  stacks: Stack[]
): string[] => {
  const wanted = [
    ...new Set(stacks.flatMap((stack) => versions.stackPlugins[stack])),
  ];
  if (wanted.length === 0) {
    return [];
  }
  const have = new Set(
    (
      PluginList.parse(
        JSON.parse(
          run(["omp", "plugin", "list", "--json"], root).stdout || "{}"
        )
      ).marketplace ?? []
    )
      .filter((plugin) => plugin.scope === "project")
      .map((plugin) => plugin.id)
  );
  return wanted.map((name) => {
    const id = `${name}@${MARKETPLACE}`;
    const verb = have.has(id) ? "upgrade" : "install";
    const done = run(["omp", "plugin", verb, id, "--scope", "project"], root);
    if (done.code === 0) {
      return `plugin ${id} (project scope)`;
    }
    const why = done.stderr.trim().split("\n").at(-1) ?? "";
    return `FAILED plugin ${id}: ${why}; fix: cd ${root} && omp plugin ${verb} ${id} --scope project`;
  });
};

/** Installs and builds a fresh clone of the project. A failure is a result, never a throw: init goes on. */
export const freshCloneBuilds = (
  root: string
): { ok: boolean; message: string } => {
  const clone = mkdtempSync(nodePath.join(tmpdir(), "hqk-clone-"));
  try {
    for (const file of cloneFiles(root).filter((path) =>
      existsSync(nodePath.join(root, path))
    )) {
      mkdirSync(nodePath.dirname(nodePath.join(clone, file)), {
        recursive: true,
      });
      cpSync(nodePath.join(root, file), nodePath.join(clone, file));
    }
    mustRun(["git", "init", "-q"], clone);
    mustRun(["bun", "install", "--frozen-lockfile"], clone);
    const { scripts } = z
      .looseObject({ scripts: z.record(z.string(), z.string()).optional() })
      .parse(
        JSON.parse(readFileSync(nodePath.join(clone, "package.json"), "utf-8"))
      );
    if (scripts?.["build"] === undefined) {
      return {
        ok: true,
        message: "a fresh clone installs; no build script to run",
      };
    }
    const built = run(["bun", "run", "build"], clone);
    if (built.code !== 0) {
      return {
        ok: false,
        message: `a fresh clone does not build (a required env var with no default, or a generated file git ignores):\n${`${built.stdout}${built.stderr}`.trim()}`,
      };
    }
    return { ok: true, message: "a fresh clone installs and builds" };
  } catch (error) {
    return {
      ok: false,
      message: `a fresh clone does not install: ${String(error)}`,
    };
  } finally {
    rmSync(clone, { recursive: true, force: true });
  }
};
