#!/usr/bin/env bash
# End-to-end proof on a throwaway single-package project (slow: installs packages).
# Usage: bash tests/e2e/single-src.sh <empty temp dir>
set -u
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
printf '{\n  "extends": "./tsconfig.base.json",\n  "compilerOptions": { "noEmit": true, "types": [] },\n  "include": ["src"]\n}\n' > tsconfig.json
printf 'import { add } from "./add";\n\nexport const twice = (a: number): number => add(a, a);\n' > src/index.ts
printf 'export const add = (a: number, b: number): number => a + b;\n' > src/add.ts
printf 'pre-commit:\n  jobs:\n    - run: echo scaffold-hook\n' > lefthook.yml
git add -A && commit -m "chore: scaffold" --no-verify

expect init 0 bun "$KIT/scripts/init-project.ts" .
grep -q gitleaks lefthook.yml && echo "ok   scaffold lefthook replaced" || { echo "FAIL lefthook not replaced"; fail=1; }
# A re-run must not overwrite the scaffold's original kept in lefthook.yml.bak.
expect init-rerun 0 bun "$KIT/scripts/init-project.ts" .
grep -q scaffold-hook lefthook.yml.bak && echo "ok   rerun keeps scaffold .bak" || { echo "FAIL rerun overwrote lefthook.yml.bak"; fail=1; }
# The project names its own entry point (IPD 0.2).
bun -e 'const f="knip.json";const k=JSON.parse(await Bun.file(f).text());k.workspaces["."].entry.push("src/index.ts");k.workspaces["."].project.push("src/**/*.ts");await Bun.write(f,JSON.stringify(k,null,2)+"\n")'
bun x oxfmt --write . > /dev/null 2>&1
git add -A
expect kit-commit 0 commit -m "chore: add hi-quality-kit"
expect check-clean 0 bun run check

printf 'export const bad = (x: any): unknown => { if (x == 1) { return x!; } return 0; };\n' > src/bad.ts
expect check-bad-code nonzero bun run check
rm src/bad.ts

mkdir -p src/cyc
printf 'import { b } from "./b";\n\nexport const a = (): number => b() + 1;\n' > src/cyc/a.ts
printf 'import { a } from "./a";\n\nexport const b = (): number => (a.length > 9 ? 0 : 1);\n' > src/cyc/b.ts
printf 'import { twice } from "./index";\nimport { a } from "./cyc/a";\n\nexport const z = (): number => a() + twice(1);\n' > src/z.ts
expect depcruise-cycle nonzero bun .omp/scripts/depcruise.ts
rm -rf src/cyc src/z.ts

TOKEN="ghp_$(bun -e 'process.stdout.write([...crypto.getRandomValues(new Uint8Array(36))].map(b=>"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[b%62]).join(""))')"
printf 'export const token = "%s";\n' "$TOKEN" > src/leak.ts
git add src/leak.ts
expect commit-with-secret nonzero commit -m "feat: leak"
git reset -q src/leak.ts && rm src/leak.ts

expect bad-commit-message nonzero commit --allow-empty -m "bad message"
expect good-commit-message 0 commit --allow-empty -m "chore: empty"

exit $fail
