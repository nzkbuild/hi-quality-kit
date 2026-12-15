#!/usr/bin/env bash
# End-to-end proof that re-running init-project on a project with the old JSON lint and format configs upgrades it
# to Ultracite (slow: installs packages).
# Usage: bash tests/e2e/upgrade.sh <empty temp dir>
set -u
unset GITHUB_BASE_REF GATE_BASE
KIT="$(cd "$(dirname "$0")/../.." && pwd)"
OLD="$KIT/tests/fixtures/old-configs"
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
has() { # has <name> <file> <text>
  grep -q -- "$3" "$2" && echo "ok   $1" || { echo "FAIL $1 ($2 lacks $3)"; fail=1; }
}
commit() { git -c user.email=t@t -c user.name=t commit -q "$@"; }

# A project the old kit set up: JSON configs, an old tsconfig.base.json, and a kit lock.
git init -q -b staging
# The old kit's dev tools: every pin but ultracite.
DEV="$(jq -c '.devDependencies | del(.ultracite)' "$KIT/versions.json")"
printf '{"name":"demo","private":true,"type":"module","scripts":{"prepare":"git config core.hooksPath .githooks"},"dependencies":{"react":"19.0.0"},"devDependencies":%s}\n' "$DEV" > package.json
cp "$OLD/oxlintrc.json" .oxlintrc.json && cp "$OLD/oxfmtrc.json" .oxfmtrc.json && cp "$OLD/tsconfig.base.json" tsconfig.base.json
printf '{\n  "extends": "./tsconfig.base.json",\n  "include": ["src"]\n}\n' > tsconfig.json
printf 'import { add } from "./add";\n\nexport const twice = (a: number): number => add(a, a);\n' > src/index.ts
printf 'import { version } from "react";\n\nexport const add = (a: number, b: number): number => a + b + version.length;\n' > src/add.ts
mkdir -p .omp docs && printf '{"kit":"old","files":{},"added":{},"devDependencies":{}}\n' > .omp/kit-lock.json
cp "$KIT"/templates/docs/*.md docs/
bun install > /dev/null 2>&1
git add -A && commit -m "chore: old kit" --no-verify

expect init 0 bun "$KIT/scripts/init-project.ts" .
has "old configs kept as .bak" .oxlintrc.json.bak '"jsPlugins"'
[ ! -e .oxlintrc.json ] && [ ! -e .oxfmtrc.json ] && [ -f .oxfmtrc.json.bak ] && echo "ok   old JSON configs retired" || { echo "FAIL old JSON configs still there"; fail=1; }
has "TS configs written" oxlint.config.ts "ultracite/oxlint/core"
has "kit lock pins the TS configs" .omp/kit-lock.json '"oxlint.config.ts"'
has "tsconfig.base.json allows .ts imports" tsconfig.base.json allowImportingTsExtensions
has "frameworks come from the dependencies" oxlint.project.json '"react"'
has "init compared the effective rules" "$P.init.log" "rules:\|CHANGED"
has "ultracite is a pinned devDependency" package.json '"ultracite": "'"$(jq -r .devDependencies.ultracite "$KIT/versions.json")"'"'

# The project names its own entry point (IPD 0.2).
bun -e 'const f="knip.json";const k=JSON.parse(await Bun.file(f).text());k.workspaces["."].entry.push("src/index.ts");k.workspaces["."].project.push("src/**/*.ts");await Bun.write(f,JSON.stringify(k,null,2)+"\n")'
# The Next steps init prints: the format pass, then the lint baseline re-init.
bun x oxfmt --write . > /dev/null 2>&1
bun x oxlint --type-aware --type-check -f json | bun .omp/scripts/baseline.ts --init > /dev/null
bun .omp/scripts/depcruise.ts --baseline > /dev/null 2>&1
bun x ultracite doctor > "$P.doctor.log" 2>&1 && echo "ok   ultracite doctor" || { echo "FAIL ultracite doctor"; fail=1; }
git add -A && commit -m "chore: upgrade the kit" --no-verify

# The old kit's lock is the base: the upgrade drops and adds gate files, so the ratchet wants the owner.
expect upgrade-needs-owner nonzero bun run check
has "the old JSON config's removal is a finding" "$P.upgrade-needs-owner.log" ".oxlintrc.json deleted"
# The owner approves every gate file the ratchet names, one row each; a new gate file is never blessed by an agent row.
id=90
for file in $(sed -nE 's/^gate-ratchet: ([^ :]+):.*/\1/p' "$P.upgrade-needs-owner.log" | sort -u); do
  printf '| D%s | 2026-01-01 | kit upgrade %s | - | - | owner |\n' "$id" "$(basename "$file")" >> docs/DECISIONS.md
  id=$((id + 1))
done
printf '| D%s | 2026-01-01 | kit 3.13.0 kit-lock.json | recorded upgrade | - | agent |\n' "$id" >> docs/DECISIONS.md
git add -A && commit -m "docs: record the upgrade" --no-verify
expect upgrade-with-owner-rows 0 bun run check
exit $fail
