// Checks every pin in versions.json against the newest stable release, so the kit never builds on parts that
// fell behind. Exit 1 when any pin is a major version behind or a lookup fails; minor and patch gaps are reported.
// Usage: bun scripts/freshness.ts [issue]   (needs network, `npm` and an authenticated `gh`;
// `issue` keeps one open "Freshness report" issue in $GITHUB_REPOSITORY, closed when nothing is behind)
import type { RunResult } from "./lib";
import { mustRun, run, versions } from "./lib";

export type Gap = "none" | "ahead" | "patch" | "minor" | "major" | "unknown";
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

/** A lookup's output; a failed lookup stops the run, so a broken query never passes as an unknown gap. */
export const lookedUp = (pin: string, result: RunResult): string => {
  if (result.code !== 0) {
    throw new Error(`${pin}: lookup failed (exit ${result.code}): ${result.stderr.trim()}`);
  }
  return result.stdout.trim();
};

const npmLatest = (pin: string, pkg: string): string =>
  lookedUp(pin, run(["npm", "view", pkg, "version"]));
const ghLatest = (pin: string, repo: string): string =>
  lookedUp(pin, run(["gh", "api", `repos/${repo}/releases/latest`, "-q", ".tag_name"])).replace(
    /^v/u,
    "",
  );
/** Newest stable release whose tag starts like the pinned ref (`skill-v4.13.2` -> `skill-v*`). */
const ghLatestLike = (pin: string, repo: string, ref: string): string => {
  const prefix = /^(.*?)\d/u.exec(ref)?.[1] ?? "";
  const tags = lookedUp(
    pin,
    run([
      "gh",
      "api",
      `repos/${repo}/releases?per_page=50`,
      "-q",
      ".[] | select(.prerelease | not) | .tag_name",
    ]),
  );
  const match = tags
    .split("\n")
    .find((tag) => tag.startsWith(prefix) && STABLE.test(tag.slice(prefix.length)));
  return match === undefined ? "" : match.slice(prefix.length).replace(/^v/u, "");
};
const ghHead = (pin: string, repo: string): string =>
  lookedUp(pin, run(["gh", "api", `repos/${repo}/commits/HEAD`, "-q", ".sha[0:7]"]));

const collect = (): Row[] => {
  const rows: Row[] = [];
  const add = (name: string, pinned: string, latest: string): void => {
    rows.push({
      name,
      pinned,
      latest: latest === "" ? "?" : latest,
      gap: latest === "" ? "unknown" : gap(pinned, latest),
    });
  };

  add("omp", versions.omp.version, npmLatest("omp", versions.omp.package));
  add("bun", versions.runtime.bun, ghLatest("bun", "oven-sh/bun").replace(/^bun-v/u, ""));
  for (const [name, version] of Object.entries(versions.devDependencies)) {
    add(name, version, npmLatest(name, name));
  }
  for (const [name, pin] of Object.entries(versions.plugins)) {
    // A plugin without releases is pinned to a commit: compare with the head of its default branch.
    const stable = STABLE.test(pin.version);
    add(
      `plugin ${name}`,
      stable ? pin.version : pin.sha.slice(0, 7),
      stable
        ? ghLatestLike(`plugin ${name}`, pin.repo, pin.ref)
        : ghHead(`plugin ${name}`, pin.repo),
    );
  }
  add(
    "caveman",
    versions.caveman.version,
    ghLatestLike("caveman", versions.caveman.repo, versions.caveman.ref),
  );
  for (const [name, pin] of Object.entries(versions.binaries)) {
    const repo = /github\.com\/([^/]+\/[^/]+)\//u.exec(pin.url)?.[1] ?? "";
    add(name, pin.version, repo === "" ? "" : ghLatest(name, repo));
  }
  return rows;
};

const isBehind = (row: Row): boolean => row.gap !== "none" && row.gap !== "ahead";

const markOf = (row: Row): string => {
  if (!isBehind(row)) {
    return "ok  ";
  }
  return row.gap === "major" ? "OLD " : "note";
};

const line = (row: Row): string =>
  `${markOf(row)} ${row.name}: pinned ${row.pinned}, latest ${row.latest} (${row.gap})`;

/** The "Freshness report" issue body, or undefined when no pin is behind. */
export const reportBody = (rows: Row[], date: string): string | undefined => {
  const behind = rows.filter((row) => isBehind(row));
  if (behind.length === 0) {
    return undefined;
  }
  return `Pins behind their newest release on ${date}. Bump them in a PR (README "Updating a pin"); \`OLD\` is a major version behind.\n\n\`\`\`\n${behind.map((row) => line(row)).join("\n")}\n\`\`\``;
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
  const behind = rows.filter((row) => isBehind(row));
  const old = behind.filter((row) => row.gap === "major").length;
  console.log(
    `\n${old} a major version behind, ${behind.length - old} minor/patch behind or unknown, ${rows.length} pins checked.`,
  );
  if (mode === "issue") {
    upsertIssue(rows);
  }
  process.exitCode = old === 0 ? 0 : 1;
};

if (import.meta.main) {
  main(process.argv[2]);
}
