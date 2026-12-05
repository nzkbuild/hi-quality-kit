# hi-quality-kit

The method we use to build software with OMP (oh-my-pi) agents, at high quality and with nothing left to chance: docs before design, design before code, every version pinned, lint as law, and an audit before every phase. **OMP only.**

## Point your agent here
Tell your OMP agent:

> Read https://github.com/nzkbuild/hi-quality-kit `AGENTS.md` and follow it exactly.

The agent checks the harness, installs or verifies the kit, and follows `METHOD.md`.

## Set up a machine
```sh
bun install -g @oh-my-pi/pi-coding-agent@19.4.3   # needs Bun 1.4.5
git clone https://github.com/nzkbuild/hi-quality-kit
cd hi-quality-kit
bun install --frozen-lockfile   # the scripts' own dependency (zod), pinned in bun.lock
bun scripts/install.ts    # pinned plugins, caveman, codebase-memory-mcp, gitleaks, MCP servers, settings
bun scripts/doctor.ts     # every line must say ok
```
Then start `omp`, pick your models (`/model`, including the advisor role), and run any Doop and Mobbin tool once to sign in.

## Add it to a project
```sh
bun ~/hi-quality-kit/scripts/init-project.ts <project dir>
```
Copies the lint config, guard hook, OMP project settings, lefthook, commitlint, CI and doc templates; pins the dev tools; adds `bun run check`; installs `modern-web-guidance`. Files the gates depend on (`lefthook.yml`, `knip.json`, `.oxlintrc.json`, `.oxfmtrc.json`, `.dependency-cruiser.mjs`, `.gitleaks.toml`) replace a scaffold's own copy, which is kept as `<name>.bak` for you to merge back; `.gitignore` gets the missing lines; every other existing file is left alone.

## What is in here
| Path | What |
|---|---|
| `AGENTS.md` | The rules the agent follows, and which skill to load when |
| `METHOD.md` | The full method: pipeline, docs set, Doop protocol, gates, audit, OMP setup |
| `LINT-PLAYBOOK.md` | How the lint stack was built and how to build one for a new language |
| `versions.json` | Every pinned version, commit and checksum |
| `.omp-plugin/` | OMP marketplace: this kit's skills plus every plugin, pinned to a commit |
| `skills/` | `product-spec`, `ux-ui`, `ux-motion` |
| `templates/` | What `init-project.ts` copies into a project |
| `scripts/` | `install.ts`, `doctor.ts`, `init-project.ts` |

## Updating a pin
Change `versions.json` and `.omp-plugin/marketplace.json` together (a test fails when they disagree), run `bun test`, then `bun scripts/install.ts` and `bun scripts/doctor.ts`.

## Credits
Plugins are pulled from their authors' repos at pinned commits: [ponytail](https://github.com/DietrichGebert/ponytail), [mattpocock/skills](https://github.com/mattpocock/skills), [taste-skill](https://github.com/Leonxlnx/taste-skill), [anti-slop](https://github.com/miqdadbadjuber/anti-slop), [impeccable](https://github.com/pbakaus/impeccable), [security-audit-skill](https://github.com/cloudflare/security-audit-skill), [caveman](https://github.com/JuliusBrussee/caveman), [codebase-memory-mcp](https://github.com/DeusData/codebase-memory-mcp), [modern-web-guidance](https://developer.chrome.com/docs/modern-web-guidance). Each keeps its own license.
