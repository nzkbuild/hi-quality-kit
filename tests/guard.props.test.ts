/**
 * Property tests for the guard's git rules and its false blocks. The guard is a speed bump for honest agents, not
 * a sandbox. Out of reach by design, so not generated here: git aliases set outside the command, `eval` or
 * `sh -c` of a variable, arguments fed through xargs (`echo -f | xargs git push`), `$'…'` escapes, a push from
 * another worktree (`git -C ../wt push`), `push.default` upstreams, `gh api`, argv arrays in eval cells,
 * delegated agents and MCP tools. A GitHub ruleset on main and staging is the real guarantee.
 */
import { describe, expect, test } from "bun:test";
import * as fc from "fast-check";
import { gitViolation } from "../templates/.omp/hooks/pre/guard";
import { unseenWrite, writtenPaths } from "../templates/.omp/scripts/writes";
import { git, inLine, quoted, repoDir, sep, sibling } from "./arb";

// One row per git run the guard blocks: force push, release push, hard reset, history rewrite, hook bypass.
const BLOCKED = [
  "push -f origin feat/x",
  "push -uf origin feat/x",
  "push -vf origin feat/x",
  "push --forc origin feat/x",
  "push --force-with-lease=feat/x origin",
  "push --force-if-includes origin",
  "push --mirror origin",
  "push origin +HEAD:feat/x",
  "push -u origin main",
  "push origin HEAD:main",
  "push origin :main",
  "push origin HEAD:refs/heads/staging",
  "reset -q --hard HEAD~3",
  "reset --har HEAD~3",
  "rebase -i HEAD~3",
  "pull -r origin staging",
  "pull --rebase origin staging",
  "filter-branch",
  "commit --no-verif -m wip",
  "commit -anm wip",
  "push --no-verify origin feat/x",
  "merge --no-verify feat/x",
  "config core.hooksPath /dev/null",
];
const blocked = fc.oneof(
  fc.constantFrom(...BLOCKED).chain((spec) => git(spec)),
  fc
    .constantFrom("remote.origin.push=+HEAD:refs/heads/main", "CORE.HOOKSPATH=x", "alias.p=push")
    .chain((key) => git("push origin", fc.constant(`-c ${key}`))),
  git("commit -m x").map((commit) => `LEFTHOOK=0 ${commit}`),
  fc
    .tuple(
      fc.constantFrom("checkout main", "switch -q staging", "checkout -", "checkout @{-1}"),
      sep,
    )
    .chain(([to, op]) =>
      git(to).chain((switched) => git("push origin feat/x").map((push) => switched + op + push)),
    ),
);

describe("gitViolation over shell spellings", () => {
  test("no spelling of a force push, release push, hard reset, rebase or hook bypass passes", () => {
    fc.assert(
      fc.property(inLine(blocked), (command) => gitViolation(command, "feat/x") !== undefined),
    );
  });
  test("dry runs and look-alike branch names pass", () => {
    const safe = fc.oneof(
      fc
        .constantFrom("push -n", "push --dry-run", "push -un", "merge -n", "push feat/main-menu")
        .chain((spec) => git(`${spec} origin feat/x`)),
      fc
        .constantFrom("fix/maintenance", "feat/a+b", "mainline")
        .chain((ref) => git(`push origin ${ref}`)),
      fc.constant("git checkout main -- src/a.ts && git push origin feat/x"),
    );
    fc.assert(
      fc.property(inLine(safe), (command) => gitViolation(command, "feat/x") === undefined),
    );
  });
});

describe("false blocks and package edits (X01-X03)", () => {
  test("X01: grep with a flag bundle over a glob, beside any command, writes nothing", () => {
    const grep = fc
      .tuple(fc.constantFrom("-ln", "-rln", "-cl", "-nl", "-lv"), quoted("deslop"))
      .map(([flags, word]) => `grep ${flags} ${word} tests/*.ts`);
    fc.assert(
      fc.property(fc.tuple(sibling, sep, grep), ([before, op, read]) => {
        const command = before + op + read;
        return (
          unseenWrite(command, "/repo") === undefined && writtenPaths(command, "/repo").length === 0
        );
      }),
    );
  });
  test("X02: a package edit after cd writes that workspace's package.json", () => {
    const edit = fc.tuple(repoDir, fc.constantFrom("npm pkg set x=y", "bun pm pkg delete x"));
    fc.assert(
      fc.property(edit, ([dir, change]) =>
        writtenPaths(`cd ${dir} && ${change}`, "/repo").includes(`${dir}/package.json`),
      ),
    );
  });
  test("X03: a quoted heredoc body written to a file outside the repo is data, not commands", () => {
    const prose = fc.array(
      fc.constantFrom(
        "sed -i s/a/b/ src/a.ts",
        "echo x > src/a.ts",
        "git apply fix.diff",
        "git push --force",
        "| D9 | x | owner |",
        "cp /tmp/a.ts src/a.ts",
      ),
      { minLength: 1, maxLength: 4 },
    );
    const opener = fc.constantFrom(
      "cat > /tmp/notes.md <<'EOF'",
      'cat <<"EOF" > /tmp/notes.md',
      String.raw`tee /tmp/notes.md <<\EOF`,
      "cd docs && cat >/tmp/n.md <<-'EOF'",
    );
    fc.assert(
      fc.property(opener, prose, (open, body) => {
        const command = [open, ...body, "EOF"].join("\n");
        return unseenWrite(command, "/repo") === undefined && gitViolation(command) === undefined;
      }),
    );
  });
  test.each([
    "bash <<'EOF'\nsed -i s/a/b/ src/a.ts\nEOF",
    "cat <<'EOF' | sh\nsed -i s/a/b/ src/a.ts\nEOF",
    "cat > /tmp/n.md <<EOF\n$(sed -i s/a/b/ src/a.ts)\nEOF",
  ])("X03: a heredoc that runs as shell is still judged: %s", (command) => {
    expect(unseenWrite(command, "/repo")).toEqual({ path: "src/a.ts" });
  });
});
