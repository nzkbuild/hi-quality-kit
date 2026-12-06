// Checks every pin in versions.json against the newest stable release, so the kit never builds on parts that
// fell behind. Exit 1 when any pin is a major version behind; minor and patch gaps are reported.
// Usage: bun scripts/freshness.ts   (needs network, `npm` and an authenticated `gh`)
import { run, versions } from "./lib";

type Row = { name: string; pinned: string; latest: string; gap: string };

const STABLE = /^v?\d+\.\d+\.\d+$/u;

const parseVersion = (text: string): number[] => text.replace(/^v/u, "").split(".").map(Number);

/** How far `pinned` trails `latest`: none, patch, minor, major (or unknown when either is not semver). */
export const gap = (pinned: string, latest: string): string => {
  if (!STABLE.test(pinned) || !STABLE.test(latest)) {
    return pinned === latest ? "none" : "unknown";
  }
  const [a, b] = [parseVersion(pinned), parseVersion(latest)];
  const level = ["major", "minor", "patch"].find((_, index) => (a[index] ?? 0) !== (b[index] ?? 0));
  if (level === undefined) {
    return "none";
  }
  const index = ["major", "minor", "patch"].indexOf(level);
  return (a[index] ?? 0) > (b[index] ?? 0) ? "ahead" : level;
};

const npmLatest = (name: string): string => run(["npm", "view", name, "version"]).stdout.trim();
const ghLatest = (repo: string): string =>
  run(["gh", "api", `repos/${repo}/releases/latest`, "-q", ".tag_name"])
    .stdout.trim()
    .replace(/^v/u, "");
/** Newest stable release whose tag starts like the pinned ref (`skill-v4.13.2` -> `skill-v*`). */
const ghLatestLike = (repo: string, ref: string): string => {
  const prefix = /^(.*?)\d/u.exec(ref)?.[1] ?? "";
  const tags = run([
    "gh",
    "api",
    `repos/${repo}/releases?per_page=50`,
    "-q",
    ".[] | select(.prerelease | not) | .tag_name",
  ]).stdout;
  const match = tags
    .split("\n")
    .find((tag) => tag.startsWith(prefix) && STABLE.test(tag.slice(prefix.length)));
  return match === undefined ? "" : match.slice(prefix.length).replace(/^v/u, "");
};
const ghHead = (repo: string): string =>
  run(["gh", "api", `repos/${repo}/commits/HEAD`, "-q", ".sha[0:7]"]).stdout.trim();

const main = (): void => {
  const rows: Row[] = [];
  const add = (name: string, pinned: string, latest: string): void => {
    rows.push({
      name,
      pinned,
      latest: latest === "" ? "?" : latest,
      gap: latest === "" ? "unknown" : gap(pinned, latest),
    });
  };

  add("omp", versions.omp.version, npmLatest(versions.omp.package));
  add("bun", versions.runtime.bun, ghLatest("oven-sh/bun").replace(/^bun-v/u, ""));
  for (const [name, version] of Object.entries(versions.devDependencies)) {
    add(name, version, npmLatest(name));
  }
  for (const [name, pin] of Object.entries(versions.plugins)) {
    // A plugin without releases is pinned to a commit: compare with the head of its default branch.
    const stable = STABLE.test(pin.version);
    add(
      `plugin ${name}`,
      stable ? pin.version : pin.sha.slice(0, 7),
      stable ? ghLatestLike(pin.repo, pin.ref) : ghHead(pin.repo),
    );
  }
  add(
    "caveman",
    versions.caveman.version,
    ghLatestLike(versions.caveman.repo, versions.caveman.ref),
  );
  for (const [name, pin] of Object.entries(versions.binaries)) {
    const repo = /github\.com\/([^/]+\/[^/]+)\//u.exec(pin.url)?.[1] ?? "";
    add(name, pin.version, repo === "" ? "" : ghLatest(repo));
  }

  const MARKS: Record<string, string> = { none: "ok  ", ahead: "ok  ", major: "OLD " };
  for (const row of rows) {
    const mark = MARKS[row.gap] ?? "note";
    console.log(`${mark} ${row.name}: pinned ${row.pinned}, latest ${row.latest} (${row.gap})`);
  }
  const old = rows.filter((row) => row.gap === "major").length;
  const behind = rows.filter(
    (row) => row.gap === "minor" || row.gap === "patch" || row.gap === "unknown",
  ).length;
  console.log(
    `\n${old} a major version behind, ${behind} minor/patch behind or unknown, ${rows.length} pins checked.`,
  );
  process.exitCode = old === 0 ? 0 : 1;
};

if (import.meta.main) {
  main();
}
