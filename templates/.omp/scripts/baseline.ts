// Lint and type baseline: existing code keeps its old violations, new ones fail.
// Reads oxlint's JSON report (type-aware, plus TypeScript diagnostics) on stdin and counts diagnostics per file
// and rule. Fails when a count is above .omp/baseline.json (no file means zero allowed). Lowers the baseline
// when code got cleaner; gate-ratchet fails any entry that grows, so the baseline only shrinks.
// Usage: oxlint --type-aware --type-check -f json | bun .omp/scripts/baseline.ts [--init]
//   (--init once, when the kit is added to existing code)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import { renamed } from "./gate-ratchet";
import { isObj as isRecord } from "./json";
import { gitRenames } from "./ratchet-git";

export type Counts = Record<string, Record<string, number>>;
export type Diagnostic = {
  file: string;
  rule: string;
  line: number;
  message: string;
};

const FILE = ".omp/baseline.json";

/** One entry of oxlint's `-f json` report, with its path relative to `root`. */
export const toDiagnostic = (
  raw: unknown,
  root: string
): Diagnostic | undefined => {
  if (!isRecord(raw) || typeof raw["filename"] !== "string") {
    return undefined;
  }
  const label: unknown = Array.isArray(raw["labels"])
    ? raw["labels"][0]
    : undefined;
  const span = isRecord(label) ? label["span"] : undefined;
  const line = isRecord(span) ? span["line"] : undefined;
  return {
    file: nodePath
      .relative(root, nodePath.resolve(root, raw["filename"]))
      .split("\\")
      .join("/"),
    rule: typeof raw["code"] === "string" ? raw["code"] : "unknown",
    line: typeof line === "number" ? line : 0,
    message: typeof raw["message"] === "string" ? raw["message"] : "",
  };
};

/** `{ file: { rule: count } }` with only numeric counts kept. */
export const toCounts = (value: unknown): Counts =>
  Object.fromEntries(
    Object.entries(isRecord(value) ? value : {}).map(([file, rules]) => [
      file,
      Object.fromEntries(
        Object.entries(isRecord(rules) ? rules : {}).filter(
          (entry): entry is [string, number] => typeof entry[1] === "number"
        )
      ),
    ])
  );

export const count = (diagnostics: Diagnostic[]): Counts => {
  const counts = new Map<string, Map<string, number>>();
  for (const { file, rule } of diagnostics) {
    const rules = counts.get(file) ?? new Map<string, number>();
    rules.set(rule, (rules.get(rule) ?? 0) + 1);
    counts.set(file, rules);
  }
  return Object.fromEntries(
    [...counts].map(([file, rules]) => [file, Object.fromEntries(rules)])
  );
};

/** `file rule` pairs whose count in `now` is above `allowed`. */
export const overBaseline = (now: Counts, allowed: Counts): Set<string> =>
  new Set(
    Object.entries(now).flatMap(([file, rules]) =>
      Object.entries(rules)
        .filter(([rule, n]) => n > (allowed[file]?.[rule] ?? 0))
        .map(([rule]) => `${file} ${rule}`)
    )
  );

const byKey = ([a]: [string, unknown], [b]: [string, unknown]): number =>
  Number(a > b) - Number(a < b);

/** `allowed` lowered to `now` where the code got cleaner, zeros dropped, keys sorted. */
export const shrink = (now: Counts, allowed: Counts): Counts =>
  Object.fromEntries(
    Object.entries(allowed)
      .toSorted(byKey)
      .flatMap(([file, rules]) => {
        const kept = Object.entries(rules)
          .toSorted(byKey)
          .flatMap(([rule, n]): Array<[string, number]> => {
            const left = Math.min(n, now[file]?.[rule] ?? 0);
            return left > 0 ? [[rule, left]] : [];
          });
        return kept.length > 0 ? [[file, Object.fromEntries(kept)]] : [];
      })
  );

export const total = (counts: Counts): number =>
  Object.values(counts).reduce(
    (sum, rules) => sum + Object.values(rules).reduce((a, b) => a + b, 0),
    0
  );

const lint = async (root: string): Promise<Diagnostic[]> => {
  const out = await Bun.stdin.text();
  const report: unknown = out.trimStart().startsWith("{")
    ? JSON.parse(out)
    : undefined;
  if (!isRecord(report) || !Array.isArray(report["diagnostics"])) {
    throw new Error(
      `no oxlint report on stdin; run: oxlint --type-aware --type-check -f json | bun .omp/scripts/baseline.ts\n${out}`
    );
  }
  return report["diagnostics"].flatMap(
    (raw: unknown) => toDiagnostic(raw, root) ?? []
  );
};

const write = (counts: Counts): void => {
  writeFileSync(FILE, `${JSON.stringify(counts, null, 2)}\n`);
};

/** A changed baseline only holds once committed; CI reads the committed file. */
const stale = (why: string): void => {
  console.error(
    `baseline: ${FILE} ${why}; \`git add ${FILE}\` and commit it with this change.`
  );
  process.exitCode = 1;
};

const fail = (over: Set<string>, diagnostics: Diagnostic[]): void => {
  for (const { file, rule, line, message } of diagnostics) {
    if (over.has(`${file} ${rule}`)) {
      console.error(`${file}:${line} ${rule} ${message}`);
    }
  }
  console.error(
    `baseline: ${over.size} file/rule pairs have new violations (listed with the old ones of the same pair). Fix the code; the baseline never grows. Moved a file? \`git add\` both paths so the move is seen.`
  );
  process.exitCode = 1;
};

const main = async (): Promise<void> => {
  const diagnostics = await lint(process.cwd());
  const now = count(diagnostics);
  if (process.argv.includes("--init")) {
    write(shrink(now, now));
    console.log(
      `baseline: recorded ${total(now)} existing violations in ${FILE}`
    );
    return;
  }
  const committed = toCounts(
    existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf-8")) : {}
  );
  const allowed = toCounts(renamed(committed, gitRenames("HEAD")));
  const over = overBaseline(now, allowed);
  if (over.size > 0) {
    fail(over, diagnostics);
    return;
  }
  const next = shrink(now, allowed);
  if (JSON.stringify(next) !== JSON.stringify(shrink(committed, committed))) {
    write(next);
    stale(
      `updated (old violations ${total(committed)} → ${total(next)}, moved files renamed)`
    );
    return;
  }
  const staged = Bun.spawnSync(["git", "show", `:${FILE}`], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (
    existsSync(FILE) &&
    staged.stdout.toString() !== readFileSync(FILE, "utf-8")
  ) {
    stale("differs from the staged copy");
    return;
  }
  const left = total(next);
  console.log(
    left === 0
      ? "baseline: clean"
      : `baseline: no new violations; ${left} old ones left`
  );
};

if (import.meta.main) {
  await main();
}
