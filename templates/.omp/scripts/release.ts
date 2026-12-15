import { readFileSync } from "node:fs";

import { isObj } from "./json";

export type Level = "none" | "patch" | "minor" | "major";

const TYPES = new Map<string, Level>([
  ["build", "none"],
  ["chore", "none"],
  ["ci", "none"],
  ["docs", "none"],
  ["feat", "minor"],
  ["fix", "patch"],
  ["perf", "patch"],
  ["refactor", "none"],
  ["revert", "patch"],
  ["style", "none"],
  ["test", "none"],
]);
const ORDER: Level[] = ["none", "patch", "minor", "major"];
const RELEASING = [...TYPES].flatMap(([type, level]) =>
  level === "none" ? [] : [type]
);
const HEADER = /^(?<type>\w+)(?:\([^()\s]+\))?(?<breaking>!)?: \S/u;
const MAX_HEADER = 100;

export const headerError = (header: string): string | undefined => {
  const match = HEADER.exec(header);
  if (match === null) {
    return `"${header}" is not \`type(scope)!: subject\`.`;
  }
  if (!TYPES.has(match.groups?.["type"] ?? "")) {
    return `"${header}" has unknown type "${match.groups?.["type"]}"; use one of ${[...TYPES.keys()].join(", ")}.`;
  }
  return header.length > MAX_HEADER
    ? `"${header}" is longer than ${MAX_HEADER} characters.`
    : undefined;
};

const firstHeaderError = (headers: string[]): string | undefined =>
  headers
    .map((header) => headerError(header))
    .find((error) => error !== undefined);

const levelOf = (header: string): Level => {
  const match = HEADER.exec(header);
  return match?.groups?.["breaking"] === "!"
    ? "major"
    : (TYPES.get(match?.groups?.["type"] ?? "") ?? "none");
};

export const bumpLevel = (headers: string[]): Level =>
  ORDER[
    Math.max(0, ...headers.map((header) => ORDER.indexOf(levelOf(header))))
  ] ?? "none";

export const nextVersion = (base: string, level: Level): string => {
  const parts = /^(?<major>\d+)\.(?<minor>\d+)\.(?<patch>\d+)$/u.exec(
    base
  )?.groups;
  if (parts === undefined) {
    throw new Error(`version "${base}" is not x.y.z`);
  }
  const major = Number(parts["major"]);
  const minor = Number(parts["minor"]);
  const patch = Number(parts["patch"]);
  if (level === "major") {
    return `${major + 1}.0.0`;
  }
  if (level === "minor") {
    return `${major}.${minor + 1}.0`;
  }
  return level === "patch" ? `${major}.${minor}.${patch + 1}` : base;
};

export const versionError = (
  base: string,
  current: string,
  headers: string[]
): string | undefined => {
  const bad = firstHeaderError(headers);
  if (bad !== undefined) {
    return bad;
  }
  const level = bumpLevel(headers);
  const want = nextVersion(base, level);
  if (current === want) {
    return undefined;
  }
  return level === "none"
    ? `version is ${current}; no header is ${RELEASING.join(", ")} or breaking, so keep ${base}.`
    : `version is ${current}; this ${level} change on top of ${base} ships as ${want}. Set it before the PR merges.`;
};

export const missedRelease = (
  subject: string,
  taggedAt: string,
  head: string
): boolean => taggedAt !== head && levelOf(subject) !== "none";

const VERSION_FILE = Bun.env["VERSION_FILE"] ?? "package.json";

const versionIn = (text: string): string => {
  const parsed: unknown = JSON.parse(text);
  const version = isObj(parsed) ? parsed["version"] : undefined;
  if (typeof version !== "string") {
    throw new TypeError(`release: ${VERSION_FILE} has no "version" string`);
  }
  return version;
};

const run = (cmd: string[]): string => {
  const result = Bun.spawnSync(cmd, { stderr: "inherit" });
  if (result.exitCode !== 0) {
    throw new Error(`release: \`${cmd.join(" ")}\` exited ${result.exitCode}`);
  }
  return result.stdout.toString().trim();
};

const fail = (message: string): void => {
  console.error(`release: ${message}`);
  process.exitCode = 1;
};

const headersFromStdin = async (): Promise<string[]> => {
  const input = await Bun.stdin.text();
  return input.split("\n").filter((line) => line.trim() !== "");
};

const check = async (baseRef: string): Promise<void> => {
  const base = versionIn(run(["git", "show", `${baseRef}:${VERSION_FILE}`]));
  const headers = await headersFromStdin();
  const current = versionIn(readFileSync(VERSION_FILE, "utf-8"));
  const error = versionError(base, current, headers);
  if (error === undefined) {
    console.log(`release: ${current} matches ${headers.length} header(s)`);
  } else {
    fail(`${error} (${VERSION_FILE})`);
  }
};

const headers = async (): Promise<void> => {
  const error = firstHeaderError(await headersFromStdin());
  if (error !== undefined) {
    fail(error);
  }
};

const tag = (): void => {
  const name = `v${versionIn(readFileSync(VERSION_FILE, "utf-8"))}`;
  const head = run(["git", "rev-parse", "HEAD"]);
  const taggedAt =
    run(["git", "ls-remote", "--tags", "origin", `refs/tags/${name}`]).split(
      /\s/u
    )[0] ?? "";
  if (taggedAt === "") {
    console.log(
      `release: ${run(["gh", "release", "create", name, "--target", head, "--title", name, "--generate-notes"])}`
    );
    return;
  }
  const subject = run(["git", "log", "-1", "--format=%s", "HEAD"]);
  if (missedRelease(subject, taggedAt, head)) {
    throw new Error(
      `release: "${subject}" merged with version ${name}, which was already released at ${taggedAt}; its PR checked against an older main. Open a \`fix:\` PR that sets the next patch version.`
    );
  }
  console.log(`release: ${name} already released`);
};

if (import.meta.main) {
  const [mode, baseRef] = process.argv.slice(2);
  if (mode === "check" && baseRef !== undefined) {
    await check(baseRef);
  } else if (mode === "headers") {
    await headers();
  } else if (mode === "tag") {
    tag();
  } else {
    throw new Error(
      "usage: <headers, one per line> | release.ts check <base ref>; <headers> | release.ts headers; release.ts tag"
    );
  }
}
