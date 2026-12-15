import * as fc from "fast-check";

// One fixed seed keeps CI deterministic; set HQK_FC_SEED to explore other cases locally.
fc.configureGlobal({
  seed: Number(Bun.env["HQK_FC_SEED"] ?? 20_261_213),
  numRuns: 200,
});

/** One shell word in any quoting: bare, single, double, partly quoted or backslash-escaped. */
export const quoted = (word: string): fc.Arbitrary<string> =>
  fc.constantFrom(
    word,
    `'${word}'`,
    `"${word}"`,
    `${word.slice(0, 1)}'${word.slice(1)}'`,
    `\\${word}`
  );

export const sep = fc.constantFrom(
  " && ",
  "; ",
  ";",
  "&&",
  " || ",
  "\n",
  " | ",
  "|"
);

/** Commands that run first or after and write nothing. */
export const sibling = fc.constantFrom(
  "echo ok",
  "git status",
  "cd tests",
  "true",
  "bun test"
);

/** 0-2 programs that run the next word as a command. */
export const wrappers = fc
  .array(
    fc.constantFrom(
      ..."env |env FOO=1 |env -u HOME |command |sudo |sudo -u root |time |nohup |nice -n 5 |timeout 60 |xargs |xargs -I{} |exec ".split(
        "|"
      )
    ),
    { maxLength: 2 }
  )
  .map((list) => list.join(""));

// Double quotes for `sh -c` and eval text; real newlines stay newlines.
const dq = (command: string): string =>
  `"${command.replaceAll(/["\\$`]/gu, "\\$&")}"`;

/** A command run some other way: in a subshell, a group, or as `sh -c` / `bash -c` / `eval` text. */
const shellText = fc.constantFrom(
  (command: string) => command,
  (command: string) => `(${command})`,
  (command: string) => `{ ${command}; }`,
  (command: string) => `sh -c ${dq(command)}`,
  (command: string) => `bash -c ${dq(command)}`,
  (command: string) => `eval ${dq(command)}`
);

/** `command` behind wrappers, run as shell text, with harmless commands around it. */
export const inLine = (command: fc.Arbitrary<string>): fc.Arbitrary<string> =>
  fc
    .tuple(
      command,
      wrappers,
      shellText,
      fc.option(fc.tuple(sibling, sep)),
      fc.option(fc.tuple(sep, sibling))
    )
    .map(
      ([text, wrap, run, before, after]) =>
        `${before?.join("") ?? ""}${run(wrap + text)}${after?.join("") ?? ""}`
    );

/** 0-2 global options before the git subcommand that change nothing it is judged on. */
const gitGlobals = fc
  .array(
    fc.constantFrom(
      ..."-C .|-C ../app|-c color.ui=never|--no-pager|--git-dir=.git|--work-tree .|-p".split(
        "|"
      )
    ),
    { maxLength: 2 }
  )
  .map((list) => list.join(" "));

/**
 * `git <globals> <sub> <args>` from a spec such as `push -f origin feat/x`, each word in any quoting. Only words
 * that are not options change places, so an option keeps its value; specs spell option order themselves.
 */
export const git = (
  spec: string,
  globals = gitGlobals
): fc.Arbitrary<string> => {
  const [sub = "", ...args] = spec.split(" ");
  const plain = args.filter((arg) => !arg.startsWith("-"));
  const shuffled = fc
    .shuffledSubarray(plain, {
      minLength: plain.length,
      maxLength: plain.length,
    })
    .map((order) => {
      let next = 0;
      return args.map((arg) => {
        if (arg.startsWith("-")) {
          return arg;
        }
        const pick = order[next] ?? arg;
        next += 1;
        return pick;
      });
    });
  return fc
    .tuple(
      fc.constantFrom("git", "/usr/bin/git", '"git"', "\\git", "g'i't"),
      globals,
      shuffled.chain((list) => fc.tuple(...list.map((word) => quoted(word))))
    )
    .map(([word, global, rest]) =>
      [word, global, sub, ...rest].filter((part) => part !== "").join(" ")
    );
};

/** Spellings of `docs/DECISIONS.md` in any quoting, with the `cd` a relative spelling needs. */
export const decisionsPath = (
  cwd: string
): fc.Arbitrary<{ cd: string; path: string }> =>
  fc
    .constantFrom(
      ["", "docs/DECISIONS.md"],
      ["", "./docs/DECISIONS.md"],
      ["", "docs//DECISIONS.md"],
      ["", "docs/../docs/DECISIONS.md"],
      ["", `${cwd}/docs/DECISIONS.md`],
      ["cd docs && ", "DECISIONS.md"],
      ["cd src; ", "../docs/DECISIONS.md"]
    )
    .chain(([cd = "", path = ""]) =>
      fc
        .constantFrom(path, `'${path}'`, `"${path}"`)
        .map((spelled) => ({ cd, path: spelled }))
    );

/** Repo directories, from the root to a nested workspace. */
export const repoDir = fc.constantFrom(
  ..."src|apps/web|packages/x|docs|.omp/notes|tests/e2e".split("|")
);
