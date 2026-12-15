// Checks every pin in versions.json against the newest stable release, so the kit never builds on parts that

// Usage: bun scripts/freshness.ts [issue]   (needs network, `npm` and an authenticated `gh`;
// `issue` keeps one open "Freshness report" issue in $GITHUB_REPOSITORY, closed when nothing is behind)
import { z } from "zod";
import { mustRun, versions } from "./lib";

export type Gap = "none" | "ahead" | "patch" | "minor" | "major" | "unknown" | "failed";
export type Row = { name: string; pinned: string; latest: string; gap: Gap };

const STABLE = /^v?\d+\.\d+\.\d+$/u;
const LEVELS = ["major", "minor", "patch"] as const;

const parseVersion = (text: string): number[] => text.replace(/^v/u, "").split(".").map(Number);

/** How far `pinned` trails `latest`: none, patch, minor, major (or unknown when either is not semver). */
export const gap = (pinned: string, latest: string): Gap => {
  if (!STABLE.test(pinned) || !STABLE.test(latest)) {
    return pinned === latest ? "none" : "unknown";
  }
  const [a, b] = [parseVersion(pinned), parseVersion(latest)];
  const index = LEVELS.findIndex((_, at) => (a[at] ?? 0) !== (b[at] ?? 0));
  const level = LEVELS[index];
  if (level === undefined) {
    return "none";
  }
  return (a[index] ?? 0) > (b[index] ?? 0) ? "ahead" : level;
};

const npmLatest = (pkg: string): string => mustRun(["bun", "info", pkg, "version"]).trim();
const ghLatest = (repo: string): string =>
  mustRun(["gh", "api", `repos/${repo}/releases/latest`, "-q", ".tag_name"])
    .trim()
    .replace(/^v/u, "");
/** Newest stable release whose tag starts like the pinned ref (`skill-v4.13.2` -> `skill-v*`). */
const ghLatestLike = (repo: string, ref: string): string => {
  const prefix = /^(.*?)\d/u.exec(ref)?.[1] ?? "";
  const tags = mustRun([
    "gh",
    "api",
    `repos/${repo}/releases?per_page=50`,
    "-q",
    ".[] | select(.prerelease | not) | .tag_name",
  ]);
  const match = tags
    .split("\n")
    .find((tag) => tag.startsWith(prefix) && STABLE.test(tag.slice(prefix.length)));
  return match === undefined ? "" : match.slice(prefix.length).replace(/^v/u, "");
};
/** The version in a file at a repo's default branch: pstack's upstream manifest in cursor/plugins. */
const ghFileVersion = (repo: string, path: string): string =>
  z
    .object({ version: z.string() })
    .parse(
      JSON.parse(
        mustRun([
          "gh",
          "api",
          "-H",
          "Accept: application/vnd.github.raw",
          `repos/${repo}/contents/${path}`,
        ]),
      ),
    ).version;
const ghHead = (repo: string, path?: string): string =>
  mustRun([
    "gh",
    "api",
    path === undefined
      ? `repos/${repo}/commits/HEAD`
      : `repos/${repo}/commits?path=${path}&per_page=1`,
    "-q",
    path === undefined ? ".sha[0:7]" : ".[0].sha[0:7]",
  ]).trim();

/** One pin's row; a lookup that throws gives a `failed` row with the error, so one outage skips no other pin. */
export const pinRow = (name: string, pinned: string, lookup: () => string): Row => {
  try {
    const latest = lookup();
    return {
      name,
      pinned,
      latest: latest === "" ? "?" : latest,
      gap: latest === "" ? "unknown" : gap(pinned, latest),
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return {
      name,
      pinned,
      latest: `lookup failed: ${reason.replaceAll(/\s+/gu, " ").trim()}`,
      gap: "failed",
    };
  }
};

const repoOf = (url: string): string => /github\.com\/([^/]+\/[^/]+)\//u.exec(url)?.[1] ?? "";

const collect = (): Row[] => [
  pinRow("omp", versions.omp.version, () => npmLatest(versions.omp.package)),
  pinRow("bun", versions.runtime.bun, () => ghLatest("oven-sh/bun").replace(/^bun-v/u, "")),
  ...Object.entries(versions.devDependencies).map(([name, version]) =>
    pinRow(name, version, () => npmLatest(name)),
  ),
  ...Object.entries(versions.plugins).flatMap(([name, pin]) => {
    // A plugin without releases is pinned to a commit: compare with the head of its default branch.
    const stable = STABLE.test(pin.version);
    const row = pinRow(`plugin ${name}`, stable ? pin.version : pin.sha.slice(0, 7), () =>
      stable ? ghLatestLike(pin.repo, pin.ref) : ghHead(pin.repo, pin.path),
    );
    // The pstack mirror lags its upstream manifest; the gap shows as a row, not a failure of the pin.
    return name === "pstack"
      ? [
          row,
          pinRow("plugin pstack upstream (cursor/plugins)", pin.version, () =>
            ghFileVersion("cursor/plugins", "pstack/plugin.json"),
          ),
        ]
      : [row];
  }),
  ...Object.entries(versions.binaries).map(([name, pin]) => {
    const repo = repoOf(pin.url);
    return pinRow(name, pin.version, () => (repo === "" ? "" : ghLatest(repo)));
  }),
];

const isBehind = (row: Row): boolean => row.gap !== "none" && row.gap !== "ahead";

const MARKS: Partial<Record<Gap, string>> = { major: "OLD ", failed: "FAIL" };
const markOf = (row: Row): string => (isBehind(row) ? (MARKS[row.gap] ?? "note") : "ok  ");

const line = (row: Row): string =>
  `${markOf(row)} ${row.name}: pinned ${row.pinned}, latest ${row.latest} (${row.gap})`;

/** The "Freshness report" issue body, or undefined when no pin is behind. */
export const reportBody = (rows: Row[], date: string): string | undefined => {
  const behind = rows.filter((row) => isBehind(row));
  if (behind.length === 0) {
    return undefined;
  }
  return `Pins behind their newest release on ${date}. Bump them in a PR (README "Updating a pin"); \`OLD\` is a major version behind, \`FAIL\` a lookup that failed.\n\n\`\`\`\n${behind.map((row) => line(row)).join("\n")}\n\`\`\``;
};

const TITLE = "Freshness report";

const upsertIssue = (rows: Row[]): void => {
  const open = mustRun([
    "gh",
    "issue",
    "list",
    "--state",
    "open",
    "--search",
    `in:title "${TITLE}"`,
    "--json",
    "number,title",
    "-q",
    `[.[] | select(.title == "${TITLE}")][0].number // empty`,
  ]).trim();
  const date = new Date().toISOString().slice(0, 10);
  const body = reportBody(rows, date);
  if (body === undefined) {
    if (open !== "") {
      mustRun(["gh", "issue", "close", open, "--comment", `All pins current on ${date}.`]);
      console.log(`closed #${open}`);
    }
    return;
  }
  if (open === "") {
    console.log(mustRun(["gh", "issue", "create", "--title", TITLE, "--body", body]).trim());
  } else {
    console.log(mustRun(["gh", "issue", "edit", open, "--body", body]).trim());
  }
};

const main = (mode: string | undefined): void => {
  if (mode !== undefined && mode !== "issue") {
    throw new Error("usage: bun scripts/freshness.ts [issue]");
  }
  const rows = collect();
  for (const row of rows) {
    console.log(line(row));
  }
  const old = rows.filter((row) => row.gap === "major").length;
  const failed = rows.filter((row) => row.gap === "failed").length;
  const behind = rows.filter((row) => isBehind(row)).length;
  console.log(
    `\n${old} a major version behind, ${failed} lookup(s) failed, ${behind - old - failed} minor/patch behind or unknown, ${rows.length} pins checked.`,
  );
  if (mode === "issue") {
    upsertIssue(rows);
  }
  process.exitCode = old + failed === 0 ? 0 : 1;
};

if (import.meta.main) {
  main(process.argv[2]);
}
