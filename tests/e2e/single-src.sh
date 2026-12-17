#!/usr/bin/env bash
# End-to-end proof on a throwaway single-package project (slow: installs packages).
# Usage: bash tests/e2e/single-src.sh <empty temp dir>
set -u
# The fixture is its own repo: a CI base ref would make the ratchet compare against nothing.
unset GITHUB_BASE_REF GATE_BASE
KIT="$(cd "$(dirname "$0")/../.." && pwd)"
P="${1:?temp dir}"
rm -rf "$P" && mkdir -p "$P/src" && cd "$P" || exit 1
fail=0
expect() { # expect <name> <want: 0|nonzero> <cmd...>
  local name="$1" want="$2"; shift 2
  "$@" > "$P.$name.log" 2>&1; local got=$?
  if { [ "$want" = 0 ] && [ $got -eq 0 ]; } || { [ "$want" != 0 ] && [ $got -ne 0 ]; }; then
    echo "ok   $name (exit $got)"
  else
    echo "FAIL $name (exit $got, want $want; log $P.$name.log)"; fail=1
  fi
}
commit() { git -c user.email=t@t -c user.name=t commit -q "$@"; }

git init -q -b staging
printf '{\n  "name": "demo",\n  "private": true,\n  "type": "module"\n}\n' > package.json
printf '{\n  "extends": "./tsconfig.base.json",\n  "compilerOptions": { "noEmit": true, "types": [], "paths": { "@/*": ["./src/*"] } },\n  "include": ["src"]\n}\n' > tsconfig.json
printf 'import { add } from "./add";\n\nexport const twice = (a: number): number => add(a, a);\n' > src/index.ts
printf 'export const add = (a: number, b: number): number => a + b;\n' > src/add.ts
printf 'pre-commit:\n  jobs:\n    - run: echo scaffold-hook\n' > lefthook.yml
# METHOD step 2 writes the docs before init (init never adds them).
mkdir -p docs && cp "$KIT"/templates/docs/*.md docs/
git add -A && commit -m "chore: scaffold" --no-verify

expect init 0 bun "$KIT/scripts/init-project.ts" .
[ ! -e lefthook.yml ] && grep -q scaffold-hook lefthook.yml.bak && [ -x .githooks/pre-commit ] && echo "ok   scaffold hook file retired, kit hooks added" || { echo "FAIL scaffold hook file not retired"; fail=1; }
# A re-run must not overwrite the scaffold's original kept in the .bak.
expect init-rerun 0 bun "$KIT/scripts/init-project.ts" .
grep -q scaffold-hook lefthook.yml.bak && echo "ok   rerun keeps scaffold .bak" || { echo "FAIL rerun overwrote the .bak"; fail=1; }
# init writes package.json in oxfmt form, so a kit upgrade (init re-run) never starts with a red check.
expect init-rerun-formatted 0 bun x oxfmt --check package.json knip.json
# A project's own vitest stays in its devDependencies (its tests need it); the scaffold's lefthook goes.
rm -rf /tmp/hqk-init-vitest && mkdir -p /tmp/hqk-init-vitest/src && printf '{"name":"x","devDependencies":{"vitest":"3.2.4","@vitest/coverage-v8":"3.2.4","lefthook":"1.0.0"}}' > /tmp/hqk-init-vitest/package.json && bun "$KIT/scripts/init-project.ts" /tmp/hqk-init-vitest > /dev/null 2>&1; [ "$(jq -r '.devDependencies | [has("vitest"), has("@vitest/coverage-v8"), has("lefthook")] | @csv' /tmp/hqk-init-vitest/package.json)" = "true,true,false" ] && echo "ok   init keeps project vitest" || { echo "FAIL init dropped project vitest"; fail=1; }; rm -rf /tmp/hqk-init-vitest
rm -rf /tmp/hqk-init-docs && mkdir -p /tmp/hqk-init-docs && printf '{"name":"x"}' > /tmp/hqk-init-docs/package.json && mkdir /tmp/hqk-init-docs/src && bun "$KIT/scripts/init-project.ts" /tmp/hqk-init-docs > /dev/null 2>&1; [ ! -e /tmp/hqk-init-docs/docs ] && echo "ok   init adds no docs" || { echo "FAIL init added docs"; fail=1; }; rm -rf /tmp/hqk-init-docs
# The project names its own entry point (IPD 0.2).
bun -e 'const f="knip.json";const k=JSON.parse(await Bun.file(f).text());k.workspaces["."].entry.push("src/index.ts");k.workspaces["."].project.push("src/**/*.ts");await Bun.write(f,JSON.stringify(k,null,2)+"\n")'
bun x oxfmt --write . > /dev/null 2>&1
git add -A
expect kit-commit 0 commit -m "chore: add hi-quality-kit"
expect check-clean 0 bun run check
[ "$(jq -c .frameworks oxlint.project.json)" = '["jest"]' ] && echo "ok   frameworks picked from the dependencies" || { echo "FAIL frameworks"; fail=1; }
expect ultracite-doctor 0 bun x ultracite doctor
# The project's own cruiser rules live in .dependency-cruiser.project.mjs and are enforced; init never overwrites it.
cp .dependency-cruiser.project.mjs /tmp/hqk-e2e-project.mjs
printf 'export default [{ name: "index-not-to-add", severity: "error", from: { path: "^src/index[.]ts$" }, to: { path: "^src/add[.]ts$" } }];\n' > .dependency-cruiser.project.mjs
expect project-rule-enforced 1 bun .omp/scripts/depcruise.ts
grep -q "index-not-to-add" "$P.project-rule-enforced.log" && echo "ok   project rule named in output" || { echo "FAIL project rule not reported"; fail=1; }
expect init-keeps-project-rules 0 bun "$KIT/scripts/init-project.ts" .
grep -q index-not-to-add .dependency-cruiser.project.mjs && echo "ok   init kept project rules" || { echo "FAIL init overwrote project rules"; fail=1; }
cp /tmp/hqk-e2e-project.mjs .dependency-cruiser.project.mjs && rm /tmp/hqk-e2e-project.mjs
expect depcruise-no-baseline-warning 0 sh -c '! bun .omp/scripts/depcruise.ts 2>&1 | grep -q "does not exist"'
# A tracked, generated route tree is ignored by lint and format, not by git.
mkdir -p src/routes && printf '// generated\nexport const routeTree = 1\n' > src/routeTree.gen.ts
expect routetree-format-ignored 0 bun x oxfmt --check --no-error-on-unmatched-pattern src/routeTree.gen.ts
rm -r src/routes src/routeTree.gen.ts

# Doc rules run inside `bun run check`; the fresh templates pass them.
for s in docs-check gate-ratchet; do
  [ -f ".omp/scripts/$s.ts" ] && grep -q "$s.ts" package.json && echo "ok   $s in check" || { echo "FAIL $s missing from check"; fail=1; }
done
expect docs-check-clean 0 bun .omp/scripts/docs-check.ts
# Releases: init sets a version and ships the release script and workflow.
[ -f .omp/scripts/release.ts ] && [ -f .github/workflows/version.yml ] && [ "$(jq -r .version package.json)" = 0.1.0 ] && echo "ok   release ready" || { echo "FAIL release not set up"; fail=1; }
expect release-headers-bad 1 sh -c 'printf "added stuff\n" | bun .omp/scripts/release.ts headers'
expect release-headers-ok 0 sh -c 'printf "feat(app): add login\n" | bun .omp/scripts/release.ts headers'
# expect_rule <name> <text>: `bun run check` fails, and its log names the reason.
expect_rule() {
  expect "$1" nonzero bun run check
  grep -q "$2" "$P.$1.log" && echo "ok   $1 names $2" || { echo "FAIL $1 log lacks $2"; fail=1; }
}
printf '| D1 | 2026-01-01 | Use Bun | Node | Speed | agent |\n' >> docs/DECISIONS.md
git add docs/DECISIONS.md
expect decision-commit 0 commit -m "docs: record D1"
sed -i 's/Use Bun/Use Deno/' docs/DECISIONS.md
expect_rule check-edited-decision decisions-append-only
git checkout -q docs/DECISIONS.md
bun -e 'const f="package.json";const p=JSON.parse(await Bun.file(f).text());p.dependencies={"left-pad":"^1.0.0"};await Bun.write(f,JSON.stringify(p,null,2)+"\n")'
bun x oxfmt --write package.json > /dev/null 2>&1
expect_rule check-range-dependency exact-version
git checkout -q package.json
# The ratchet judges commits (CI judges the PR's commits), so each gate case commits its change, checks it
# against the commit before, then drops it.
gate_commit() { git add -A && commit -m "chore: gate case" --no-verify; }
export GATE_BASE=HEAD~1
printf '// local edit\n' >> .omp/hooks/pre/guard.ts
gate_commit
expect_rule check-edited-guard "differs from .omp/kit-lock.json"
git reset -q --hard HEAD~1
git rm -q .omp/kit-lock.json
gate_commit
expect_rule check-deleted-lock "kit-lock.json deleted"
git reset -q --hard HEAD~1
# Kit upgrade: a new kit SHA fails until an agent DECISIONS row names kit-lock.json, then passes.
sed -i -E 's/"kit": "[0-9a-f]+"/"kit": "deadbeef"/' .omp/kit-lock.json
gate_commit
expect_rule check-lock-no-row "kit-lock.json changed"
printf '| D99 | 2026-01-01 | kit 1.9.0 kit-lock.json deadbeef | recorded upgrade | agent |\n' >> docs/DECISIONS.md
git add -A && commit --amend -q --no-edit --no-verify
expect check-lock-agent-row 0 bun .omp/scripts/gate-ratchet.ts
git reset -q --hard HEAD~1
# Gate config only gets stricter: demoting a rule fails even with an agent-written DECISIONS row.
sed -i 's/pedantic: "error"/pedantic: "off"/' oxlint.config.ts
gate_commit
expect_rule check-loosened-lint "oxlint.config.ts changed"
git reset -q --hard HEAD~1
printf '{\n  "frameworks": ["jest"],\n  "ignorePatterns": [],\n  "jsPlugins": [],\n  "rules": { "eslint/no-console": ["error", { "allow": ["log", "warn", "error"] }] },\n  "overrides": []\n}\n' > oxlint.project.json
bun x oxfmt --write oxlint.project.json > /dev/null 2>&1
gate_commit
expect_rule check-loosened-project-rule "oxlint.project.json: rule eslint/no-console"
git reset -q --hard HEAD~1
sed -i 's/"ultracite": "[0-9.]*"/"ultracite": "0.0.1"/' package.json
gate_commit
expect_rule check-changed-ultracite "checker package ultracite changed"
git reset -q --hard HEAD~1
unset GATE_BASE

printf 'export const bad = (x: any): unknown => { if (x == 1) { return x!; } return 0; };\n' > src/bad.ts
expect check-bad-code nonzero bun run check
rm src/bad.ts
# Cloudflare-parity rules load through jsPlugins and fail check.
printf 'export const parse = (text: string): unknown => JSON.parse(text);\n' > src/parse.ts
expect_rule check-quality-plugin "no-unknown-returns"
rm src/parse.ts
printf 'export const isMap = (value: object): boolean => value instanceof Map;\n' > src/kind.ts
expect_rule check-nkzw-plugin "no-instanceof"
rm src/kind.ts
printf 'import { test } from "bun:test";\n\ntest.only("x", () => {});\n' > src/only.test.ts
expect_rule check-only-tests-plugin "no-only-tests"
rm src/only.test.ts

# Brownfield: old violations recorded in the baseline pass, new ones fail, a fix shrinks the baseline.
printf 'export const add = (a: number, b: number): number => {\n  var s = a + b;\n  return s;\n};\n' > src/add.ts
bun x oxfmt --write src > /dev/null 2>&1
expect_rule check-new-violation "baseline:"
bun x oxlint --type-aware --type-check -f json | bun .omp/scripts/baseline.ts --init > /dev/null
git add -A && commit -m "chore: record baseline" --no-verify
expect_rule check-baseline-added "raised to"
export GATE_BASE=HEAD
expect check-baseline-old-ok 0 bun run check
printf 'export const add = (a: number, b: number): number => {\n  var s = a + b;\n  var t = s;\n  return t;\n};\n' > src/add.ts
bun x oxfmt --write src > /dev/null 2>&1
expect_rule check-baseline-new-fails "new violations"
printf 'export const add = (a: number, b: number): number => a + b;\n' > src/add.ts
expect_rule check-baseline-lowered "updated"
grep -q '^{}$' .omp/baseline.json && echo "ok   baseline shrank to empty" || { echo "FAIL baseline not shrunk"; fail=1; }
expect_rule check-baseline-unstaged "staged copy"
git add .omp/baseline.json
expect check-baseline-cleared 0 bun run check
# A moved file keeps its baseline entries once git sees the move (HEAD holds the legacy add.ts and its baseline).
git checkout -q HEAD -- .omp/baseline.json src/add.ts
git mv src/add.ts src/sum.ts && sed -i 's#"./add"#"./sum"#' src/index.ts && git add -A
expect_rule check-baseline-moved "updated"
git add .omp/baseline.json
expect check-baseline-moved-ok 0 bun run check
unset GATE_BASE
git reset -q --hard HEAD~1

mkdir -p src/cyc
printf 'import { b } from "./b";\n\nexport const a = (): number => b() + 1;\n' > src/cyc/a.ts
printf 'import { a } from "./a";\n\nexport const b = (): number => (a.length > 9 ? 0 : 1);\n' > src/cyc/b.ts
printf 'import { twice } from "./index";\nimport { a } from "./cyc/a";\n\nexport const z = (): number => a() + twice(1);\n' > src/z.ts
expect depcruise-cycle nonzero bun .omp/scripts/depcruise.ts
rm -rf src/cyc src/z.ts

# Folder convention: another module, or src/app, only through the module's index.ts; `@/` aliases too.
mkdir -p src/modules/a src/modules/b src/app
printf 'export const secret = 1;\n' > src/modules/a/internal.ts
printf 'export { secret } from "./internal";\n' > src/modules/a/index.ts
deep() { # deep <name> <file> <import>
  printf 'import { secret } from "%s";\n\nexport const v = (): number => secret;\n' "$3" > "$2"
  bun .omp/scripts/depcruise.ts > "$P.$1.log" 2>&1
  grep -q front-door "$P.$1.log" && echo "ok   $1 refused" || { echo "FAIL $1 allowed"; fail=1; }
}
deep deep-import src/modules/b/index.ts ../a/internal
deep alias-deep-import src/modules/b/index.ts @/modules/a/internal
deep app-deep-import src/app/main.ts ../modules/a/internal
printf 'import { secret } from "../a";\n\nexport const v = (): number => secret;\n' > src/modules/b/index.ts
rm src/app/main.ts
bun .omp/scripts/depcruise.ts > "$P.front-door.log" 2>&1
grep -q front-door "$P.front-door.log" && { echo "FAIL front-door import refused"; fail=1; } || echo "ok   front-door import allowed"
# Brownfield: known edges are recorded once and ignored; a new one still fails.
printf 'import { secret } from "../a/internal";\n\nexport const v = (): number => secret;\n' > src/modules/b/index.ts
bun .omp/scripts/depcruise.ts --baseline > /dev/null 2>&1
grep -q module-front-door .omp/depcruise-known.json && echo "ok   known edge recorded" || { echo "FAIL known edge not recorded"; fail=1; }
bun .omp/scripts/depcruise.ts > "$P.known.log" 2>&1
grep -q 'module-front-door' "$P.known.log" && { echo "FAIL known edge not ignored"; fail=1; } || echo "ok   known edge ignored"
deep new-edge-after-baseline src/app/main.ts ../modules/a/internal
rm src/app/main.ts
# A fixed known edge is pruned from the file, and check fails until the pruned file is committed.
printf 'import { secret } from "../a";\n\nexport const v = (): number => secret;\n' > src/modules/b/index.ts
bun .omp/scripts/depcruise.ts > "$P.prune.log" 2>&1 && { echo "FAIL fixed edge not reported"; fail=1; } || { grep -q pruned "$P.prune.log" && echo "ok   fixed edge pruned" || { echo "FAIL prune message missing"; fail=1; }; }
grep -q module-front-door .omp/depcruise-known.json && { echo "FAIL known file not pruned"; fail=1; } || echo "ok   known file shrank"
expect depcruise-after-prune 0 bun .omp/scripts/depcruise.ts
rm -rf src/modules src/app .omp/depcruise-known.json

TOKEN="ghp_$(bun -e 'process.stdout.write([...crypto.getRandomValues(new Uint8Array(36))].map(b=>"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[b%62]).join(""))')"
printf 'export const token = "%s";\n' "$TOKEN" > src/leak.ts
git add src/leak.ts
expect commit-with-secret nonzero commit -m "feat: leak"
git reset -q src/leak.ts && rm src/leak.ts

# Coverage floor: a gain raises the committed floor, a drop below it fails, a lowered floor fails the ratchet.
COV=(bun run coverage)
expect coverage-no-tests 0 "${COV[@]}"
printf 'import { expect, test } from "bun:test";\nimport { add } from "./add";\n\ntest("adds", () => {\n  expect(add(2, 3)).toBe(5);\n});\n' > src/add.test.ts
expect coverage-raise-needs-commit nonzero "${COV[@]}"
grep -q '"lines": 100' .omp/coverage.json && echo "ok   coverage floor raised to 100" || { echo "FAIL coverage floor not raised"; fail=1; }
git add src/add.test.ts .omp/coverage.json && commit -m "test: add" --no-verify
expect coverage-held 0 "${COV[@]}"
printf 'export const sub = (a: number, b: number): number => {\n  const d = a - b;\n  return d;\n};\n' >> src/add.ts
expect coverage-drop nonzero "${COV[@]}"
git checkout -q src/add.ts
printf '{\n  "lines": 50\n}\n' > .omp/coverage.json
git add .omp/coverage.json && commit -m "chore: lower floor" --no-verify
expect coverage-floor-lowered nonzero env GATE_BASE=HEAD~1 bun .omp/scripts/gate-ratchet.ts
git reset -q --hard HEAD~1
expect base-ratchet-from-copied-scripts 0 bash -c 'd="$(mktemp -d)" && cp -r .omp/scripts "$d/" && bun "$d/scripts/gate-ratchet.ts"'

expect bad-commit-message nonzero commit --allow-empty -m "bad message"
expect good-commit-message 0 commit --allow-empty -m "chore: empty"

exit $fail
