/** Property tests for the CI gates: the ratchet, the size cap, required reviews, verdict lines and upgrade cleanup. */
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import * as fc from "fast-check";
import { removeRetired } from "../scripts/project-setup";
import { gateFiles, loosenings } from "../templates/.omp/scripts/gate-ratchet";
import * as gates from "../templates/.omp/scripts/gates";
import { verdictSha } from "../templates/.omp/scripts/reviews";
import { repoDir } from "./arb";

const json = (value: unknown): string => JSON.stringify(value);
const SEVERITY = ["off", "warn", "error"];
const level = (value: unknown): number => SEVERITY.indexOf(String(value));
const severity = fc.constantFrom(...SEVERITY);
type Pair<T> = [T | undefined, T | undefined];
/** `n` slots, each a base and a now value, maybe unset; now repeats base half the time. */
const slots = <T>(arb: fc.Arbitrary<T>, n: number): fc.Arbitrary<Array<Pair<T>>> => {
  const value = fc.option(arb, { nil: undefined });
  const pair = fc
    .tuple(value, value, fc.boolean())
    .map(([base, now, same]): Pair<T> => [base, same ? base : now]);
  return fc.array(pair, { minLength: n, maxLength: n });
};
const side = (keys: string[], list: Array<Pair<unknown>>, s: 0 | 1) =>
  Object.fromEntries(
    keys.flatMap((key, i) => (list[i]?.[s] === undefined ? [] : [[key, list[i]?.[s]]])),
  );

type Case = { file: string; base: string | undefined; now: string | undefined; loose: boolean };

/** Values at `path` (`under.key key`, or top-level keys); loose exactly when some value's rank drops. */
const ranked = <T>(file: string, path: string, arb: fc.Arbitrary<T>, rank: (v?: T) => number) => {
  const [under = "", keys = ""] = path.includes(".") ? path.split(".") : ["", path];
  return slots(arb, keys.split(" ").length).map((list): Case => {
    const at = (s: 0 | 1) => {
      const values = side(keys.split(" "), list, s);
      return json(under === "" ? values : { [under]: values });
    };
    const loose = list.some(([base, now]) => rank(now) < rank(base));
    return { file, base: at(0), now: at(1), loose };
  });
};
// A strict option ranks true, then unset (it inherits the strict base config), then anything else.
const strictRank = (v?: boolean): number => (v === undefined ? 1 : Number(v) * 2);
const tsconfig = ranked(
  "tsconfig.json",
  "compilerOptions.strict noUnusedLocals",
  fc.boolean(),
  strictRank,
);
// knip runs an unset rule as "error".
const knip = ranked("knip.json", "rules.files exports", severity, (v) => level(v ?? "error"));
const coverage = ranked(".omp/coverage.json", "lines", fc.nat(100), (v) => v ?? 0);

// oxlint's rule list: each listed rule and its category.
const CATEGORY: Record<string, string> = {
  "eslint/a": "correctness",
  "typescript/b": "pedantic",
  "eslint/c": "style",
};
// Each rule's listed name and an alias oxlint also accepts (a bare plugin rule resolves to its plugin).
const RULES = [
  ["eslint/a", "a"],
  ["typescript/b", "b"],
  ["eslint/c", "typescript-eslint/c"],
];
// oxlint 1.96 runs the correctness category at warn when a config leaves it unset.
const UNSET: Record<string, string> = { correctness: "warn" };
type Rule = string | [string, { max: number }];
const ruleValue: fc.Arbitrary<Rule> = fc.oneof(
  severity,
  fc.tuple(severity, fc.nat(2)).map(([on, max]): Rule => [on, { max }]),
);
const sev = (value?: Rule): number => level(Array.isArray(value) ? value[0] : value);
const oxlint = fc
  .tuple(
    slots(severity, 2),
    slots(ruleValue, 3),
    slots(fc.boolean(), 3),
    slots(fc.subarray(["jest"]), 1),
  )
  .map(([categories, rules, aliased, plugins]): Case => {
    const config = (s: 0 | 1) => ({
      categories: side(["correctness", "pedantic"], categories, s),
      rules: Object.fromEntries(
        RULES.flatMap(([name = "", alias], i) => {
          const value = rules[i]?.[s];
          return value === undefined ? [] : [[aliased[i]?.[s] === true ? alias : name, value]];
        }),
      ),
      plugins: plugins[0]?.[s] ?? [],
    });
    const category = (s: 0 | 1, key = ""): string =>
      categories[["correctness", "pedantic"].indexOf(key)]?.[s] ?? UNSET[key] ?? "off";
    const listed = (s: 0 | 1, i: number): Rule | undefined =>
      aliased[i]?.[s] === true ? undefined : rules[i]?.[s];
    // An unset rule runs at its category's level.
    const runs = (s: 0 | 1, i: number): number =>
      sev(listed(s, i) ?? category(s, CATEGORY[RULES[i]?.[0] ?? ""]));
    const optionsGone = (i: number): boolean => {
      const [was, is] = [listed(0, i), listed(1, i)];
      return Array.isArray(was) && sev(was) > 0 && (!Array.isArray(is) || is[1].max !== was[1].max);
    };
    // An alias may stand for any rule, so a new or changed one below error or with options counts. Unset, it
    // runs nothing, so it also loosens like a rule of its own: a lower level, or options that change.
    const alias = (i: number): boolean => {
      const value = (s: 0 | 1): Rule | undefined =>
        aliased[i]?.[s] === true ? rules[i]?.[s] : undefined;
      const [was, is] = [value(0), value(1)];
      const lowered =
        sev(is ?? "off") < sev(was ?? "off") ||
        (Array.isArray(was) &&
          sev(was) > 0 &&
          json(was[1]) !== json(Array.isArray(is) ? is[1] : undefined));
      return (
        lowered ||
        (is !== undefined && (sev(is) < 2 || Array.isArray(is)) && json(is) !== json(was))
      );
    };
    const loose =
      ["correctness", "pedantic"].some(
        (key) => level(category(1, key)) < level(category(0, key)),
      ) ||
      RULES.some((_, i) => runs(1, i) < runs(0, i) || optionsGone(i) || alias(i)) ||
      (plugins[0]?.[0] ?? []).some((plugin) => !(plugins[0]?.[1] ?? []).includes(plugin));
    return { file: ".oxlintrc.json", base: json(config(0)), now: json(config(1)), loose };
  });

// Baseline counts and known dependency-cruiser edges per file; when the files move, their entries follow them.
const FILES = ["src/a.ts", "src/b.ts", "lib/c.ts"];
const moved = (
  file: fc.Arbitrary<string>,
  arb: fc.Arbitrary<number | boolean>,
  entries: (list: Array<Pair<unknown>>, name: (f: string, s: 0 | 1) => string, s: 0 | 1) => unknown,
) =>
  fc.tuple(file, slots(arb, 3), fc.boolean()).map(([path, list, move]) => {
    const name = (f: string, s: 0 | 1): string => (move && s === 1 ? `${f}.moved` : f);
    return {
      file: path,
      base: json(entries(list, name, 0)),
      now: json(entries(list, name, 1)),
      renames: FILES.map((f): [string, string] => [f, name(f, 1)]),
      loose: list.some(([base, now]) => Number(now ?? 0) > Number(base ?? 0)),
    };
  });
const baseline = moved(
  fc.constantFrom(".omp/baseline.json", ".omp/jscpd-baseline.json"),
  fc.nat(5),
  (list, name, s) =>
    Object.fromEntries(
      FILES.map((f, i) => [name(f, s), side(["max-lines"], list.slice(i, i + 1), s)]),
    ),
);
const depcruise = moved(
  fc.constant(".omp/depcruise-known.json"),
  fc.constant(true),
  (list, name, s) =>
    FILES.flatMap((from, i) => (list[i]?.[s] === true ? [{ from: name(from, s), to: "x" }] : [])),
);

const RUNS = ["run: bun run check", "run: gitleaks git", "run: commitlint --edit"];
const NARROWS = ["skip: true", 'glob: "*.ts"', "only: [ci]"];
const lefthook = fc
  .tuple(slots(fc.subarray(RUNS), 1), slots(fc.subarray(NARROWS), 1))
  .map(([[runs], [narrows]]): Case => {
    const run = (s: 0 | 1): string[] => runs?.[s] ?? [];
    const narrow = (s: 0 | 1): string[] => narrows?.[s] ?? [];
    const text = (s: 0 | 1): string =>
      [
        "pre-commit:",
        "  jobs:",
        ...run(s).map((line) => `    - ${line}`),
        ...narrow(s).map((line) => `      ${line}`),
      ].join("\n");
    const loose =
      run(0).some((line) => !run(1).includes(line)) ||
      narrow(1).some((line) => !narrow(0).includes(line));
    return { file: "lefthook.yml", base: text(0), now: text(1), loose };
  });

const ratchet = (gate: Case & { renames?: Array<[string, string]> }): string[] =>
  loosenings({ ...gate, category: (rule) => CATEGORY[rule], plugins: [] });

describe("gate ratchet", () => {
  test("any oxlint rule key not in oxlint's rule list, set below error at the top or in an override, is a finding", () => {
    const below = fc.oneof(
      fc.constantFrom("off", "warn", 0, 1),
      fc.nat(3).map((max) => ["warn", { max }]),
    );
    const key = fc.constantFrom(
      "b",
      "no-cycle",
      "typescript-eslint/b",
      "eslint-plugin-import/no-cycle",
    );
    fc.assert(
      fc.property(key, below, fc.boolean(), (rule, value, override) => {
        const base = { rules: { "typescript/b": "error" } };
        const set = override ? { overrides: [{ files: ["*.ts"], rules: { [rule]: value } }] } : {};
        const now = override ? { ...base, ...set } : { rules: { ...base.rules, [rule]: value } };
        expect(
          ratchet({ file: ".oxlintrc.json", base: json(base), now: json(now), loose: true }),
        ).not.toEqual([]);
      }),
    );
  });
  test("an oxlint rule on with options loosens when its options change, at any category level", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("warn", "error"),
        severity,
        fc.nat(3),
        fc.option(fc.nat(3)),
        (on, cat, max, next) => {
          const config = (rules: object) => json({ categories: { pedantic: cat }, rules });
          const now = next === null ? {} : { "typescript/b": [on, { max: next }] };
          const gate = {
            file: ".oxlintrc.json",
            base: config({ "typescript/b": [on, { max }] }),
            now: config(now),
          };
          expect(ratchet({ ...gate, loose: true }).length > 0).toBe(next !== max);
        },
      ),
    );
  });
  test("a finding exactly when a config goes from strict to loose; unchanged or stricter is clean", () => {
    fc.assert(
      fc.property(
        fc.oneof(oxlint, tsconfig, knip, baseline, depcruise, coverage, lefthook),
        (gate) => {
          expect(ratchet(gate).length > 0).toBe(gate.loose);
        },
      ),
    );
  });

  // Baselines, known edges and the coverage floor are data the property above judges.
  const configs = gateFiles(
    ".github/x.yml apps/w/package.json src/.oxlintrc.json a/.env .gitattributes src/.gitattributes".split(
      " ",
    ),
  ).filter(
    (file) => !/^\.omp\/(?:baseline|jscpd-baseline|depcruise-known|coverage)\.json$/u.test(file),
  );
  const judgedOnCreation = /(?:^|\/)(?:package|tsconfig[^/]*)\.json$/u;
  const judged =
    /(?:^|\/)(?:\.oxlintrc\.json|package\.json|bun\.lock|tsconfig[^/]*\.json|knip\.json|\.jscpd\.json|lefthook\.yml|\.omp\/config\.yml)$/u;
  test("deleting any gate file is a finding; so is creating one not judged against `{}`, or changing one whose direction cannot be checked", () => {
    fc.assert(
      fc.property(fc.constantFrom(...configs), fc.string(), fc.string(), (file, base, now) => {
        expect(ratchet({ file, base, now: undefined, loose: true })).toEqual([`${file} deleted`]);
        if (!judgedOnCreation.test(file)) {
          expect(ratchet({ file, base: undefined, now, loose: true })).toEqual([
            `${file} created (direction cannot be checked)`,
          ]);
        }
        if (!judged.test(file)) {
          expect(ratchet({ file, base, now, loose: true }).length > 0).toBe(base !== now);
        }
      }),
    );
  });
});

test("sizeGate counts added lines of text rows only; deletions never count; binary code is never approvable", async () => {
  const row = fc.record({
    binary: fc.boolean(),
    added: fc.nat(300),
    deleted: fc.nat(5000),
    file: fc.constantFrom("a.ts", "b.tsx", "c.css", "d.md", "e.png", "f.dat"),
  });
  await fc.assert(
    fc.asyncProperty(
      fc.array(row, { maxLength: 8 }),
      fc.constantFrom("feat/x", "HEAD"),
      fc.boolean(),
      async (rows, branch, named) => {
        const numstat = rows
          .map(({ binary, added, deleted, file }) =>
            binary ? `-\t-\t${file}` : `${added}\t${deleted}\t${file}`,
          )
          .join("\n");
        const decisions = named ? `+| D7 | 2026-12-07 | \`${branch}\` | x | agent |\n` : "";
        const exec = (_cmd: string, args: string[]) =>
          Promise.resolve({
            code: 0,
            stdout: args[0] === "--attr-source=staging" ? numstat : decisions,
          });
        const sum = rows.reduce((total, { binary, added }) => total + (binary ? 0 : added), 0);
        expect(gates.addedLines(numstat)).toBe(sum);
        const approved = named && branch !== "HEAD";
        const binary = rows.flatMap((item) =>
          item.binary && item.file !== "e.png" ? [item.file] : [],
        );
        const problem = await gates.sizeGate(exec, { base: "staging", branch, head: "HEAD" });
        if (binary.some((file) => gates.CODE_FILE.test(file) || gates.UI_FILE.test(file))) {
          expect(problem).toContain("code must be text");
        } else if (binary.length > 0 && !approved) {
          expect(problem).toContain("cannot be counted");
        } else if (sum > gates.PR_MAX_LINES && !approved) {
          expect(problem).toContain(`adds ${sum} lines`);
        } else {
          expect(problem).toBeUndefined();
        }
      },
    ),
  );
});

test("requiredKinds of a union is the union of requiredKinds: more files never drop a review", () => {
  const path = fc
    .tuple(
      fc.oneof(repoDir, fc.constantFrom("app/auth", "lib", "design", "packages/x/src")),
      fc.constantFrom("index", "signIn", "billingPage", "authors", "tokenizer", "Home"),
      fc.constantFrom(...".ts .tsx .css .vue .py .md .json .test.ts .spec.tsx".split(" ")),
    )
    .map(([dir, name, ext]) => `${dir}/${name}${ext}`);
  fc.assert(
    fc.property(fc.array(path), fc.array(path), (left, right) => {
      const each = new Set([...gates.requiredKinds(left), ...gates.requiredKinds(right)]);
      expect(gates.requiredKinds([...left, ...right])).toEqual(
        gates.KINDS.filter((kind) => each.has(kind)),
      );
    }),
  );
});

const output = (lines: string[]): string =>
  `<task-result id="R" status="completed">\n<output>\n${lines.join("\n")}\n</output>\n</task-result>\n\nR is now idle.`;

test("verdictSha: only an exact final `Reviewed: <sha>` then `Verdict: clean` counts", () => {
  const sha = fc.stringMatching(/^[0-9a-f]{7,40}$/u);
  const body = fc.array(fc.constantFrom("ok", "Reviewed: 1234567", "Verdict: clean", "```"), {
    maxLength: 4,
  });
  const text = fc
    .string({ minLength: 1 })
    .filter((line) => !/[\n<`]/u.test(line) && line.trim() !== "");
  // Each breaks the exact final pair: text after it or on either line, casing, order, or a malformed sha.
  const broken = (good: string) =>
    fc.oneof(
      text.map((tail) => [`Reviewed: ${good}`, "Verdict: clean", tail]),
      text.map((tail) => [`Reviewed: ${good}`, `Verdict: clean ${tail}`]),
      text.map((tail) => [`Reviewed: ${good} ${tail}`, "Verdict: clean"]),
      fc.constant(["Verdict: clean", `Reviewed: ${good}`]),
      fc
        .constantFrom("reviewed: ", "Reviewed:", "Reviewed: g", "Reviewed: A")
        .map((label) => [
          `${label}${label.endsWith("A") ? good.toUpperCase() : good}`,
          "Verdict: clean",
        ]),
      fc
        .constantFrom(good.slice(0, 6), good.padEnd(41, "0"))
        .map((wrong) => [`Reviewed: ${wrong}`, "Verdict: clean"]),
      fc
        .constantFrom("verdict: clean", "Verdict: Clean", "VERDICT: clean", "Verdict: blocked")
        .map((verdict) => [`Reviewed: ${good}`, verdict]),
    );
  fc.assert(
    fc.property(body, sha, sha.chain(broken), (lines, good, bad) => {
      expect(verdictSha(output([...lines, `Reviewed: ${good}`, "Verdict: clean"]))).toBe(good);
      expect(verdictSha(output([...lines, ...bad]))).toBeUndefined();
    }),
  );
});

const put = (dir: string, files: readonly string[]): void => {
  for (const file of files) {
    fs.mkdirSync(dirname(join(dir, file)), { recursive: true });
    fs.writeFileSync(join(dir, file), "x");
  }
};

test("removeRetired deletes only regular files under the kit prefixes, listed in the old lock and gone from the kit", () => {
  const KIT = [".omp/scripts/a.ts", ".omp/hooks/pre/b.ts", ".agents/rules/c.md"];
  const OTHER = ["docs/x.md", "src/a.ts", ".omp/notes.md", ".omp/scripts/kept.ts"];
  const outside = fs.mkdtempSync(join(tmpdir(), "hqk-outside-"));
  // Climbing out, absolute, through a symlinked folder, a folder, or below a file.
  const hostile = [
    `../${basename(outside)}/victim`,
    `${outside}/victim`,
    ".omp/scripts/../../../victim",
    ".agents/rules/link/victim",
    ".omp/scripts/dir",
    ".omp/scripts/a.ts/x",
  ];
  fc.assert(
    fc.property(
      fc.subarray([...KIT, ...OTHER]),
      fc.subarray([...KIT, ...OTHER, ...hostile]),
      fc.subarray(KIT),
      (tree, lock, shipped) => {
        put(outside, ["victim"]);
        const root = fs.mkdtempSync(join(tmpdir(), "hqk-retire-"));
        const kit = fs.mkdtempSync(join(tmpdir(), "hqk-kit-"));
        put(root, [...tree, ".omp/scripts/dir/x"]);
        put(join(kit, "templates"), [...shipped, ".omp/scripts/kept.ts"]);
        fs.mkdirSync(join(root, ".agents", "rules"), { recursive: true });
        fs.symlinkSync(outside, join(root, ".agents", "rules", "link"));
        fs.writeFileSync(
          join(root, ".omp", "kit-lock.json"),
          json({ files: Object.fromEntries(lock.map((key) => [key, "0"])) }),
        );
        const gone = lock.filter(
          (key) => KIT.includes(key) && tree.includes(key) && !shipped.includes(key),
        );
        expect(removeRetired(root, kit)).toEqual(
          gone.map((key) => `gone ${key} (no longer in the kit)`),
        );
        expect(tree.filter((file) => !fs.existsSync(join(root, file))).toSorted()).toEqual(
          gone.toSorted(),
        );
        expect(fs.readdirSync(outside)).toEqual(["victim"]);
        for (const dir of [root, kit]) {
          fs.rmSync(dir, { recursive: true });
        }
      },
    ),
    { numRuns: 50 },
  );
  fs.rmSync(outside, { recursive: true });
});
