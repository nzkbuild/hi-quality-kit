[pi-9router-ext] startup model discovery skipped: fetch() URL is invalid
Working...
Review ran inline on `ea1d975..HEAD`, 3 commits, 12 files.

**Checks run**
- `bun test tests/templates-deploy.test.ts tests/pins.test.ts tests/gate-ratchet.test.ts`: 84 pass, 0 fail.
- `bun run check`: all green (lint:kit, lint:tpl, fmt, tsc, jscpd).
- In an empty project with no scripts: `bun run --if-present rollback` exits 0, `bun run --if-present verify:live` exits 0, `bun run deploy` fails with `error: Script not found "deploy"` and exits 1.
- `gh auth status` in this agent session: logged in as `nzkbuild` with `repo` and `workflow` scopes.

## Blockers

**1. `METHOD.md:83`, also `skills/kit-setup/SKILL.md:26`. Security hole: the agent becomes the production approver.**
- **Problem:** `ID=$(gh api user --jq .id)` makes whoever runs the command the required reviewer. The agent runs that command during `kit-setup`, so the agent can approve its own L2 deploys. The "owner's one-click approval" gate does nothing.
- **Repro:** in this session `gh api user` returns `nzkbuild`, a token with `repo` scope. After the setup command, that identity is the only reviewer. It can then call `gh api -X POST repos/{owner}/{repo}/actions/runs/<run>/pending_deployments -f state=approved -f comment=ok -F 'environment_ids[]=<production env id>'` and approve the deploy that its own merge started. `prevent_self_review` is not set either.
- **Fix:** take the reviewer from the owner by login (`gh api users/<owner-login> --jq .id`, asked in the `kit-setup` form). Set `"prevent_self_review":true`. State in §6 that the agent's token must not be the reviewer's identity.

**2. `templates/.github/workflows/check.yml:78,81`. Wrong behaviour: the live check and the L3 rollback can silently do nothing.**
- **Problem:** both steps use `--if-present`. No template and no init step creates a `verify:live` or `rollback` script, so the deploy job goes green without driving the live app. At L3 a failed drive "rolls back" by doing nothing. D131 and METHOD step 6 promise a live drive and an L3 auto-rollback.
- **Repro:** the empty-project run above: both commands exit 0 with no script present. Any fresh project therefore deploys green with no live drive. Set `vars.AUTONOMY_LEVEL=L3` with a failing `verify:live` and no `rollback` script: the job goes red and nothing is rolled back.
- **Fix:** drop `--if-present` from both steps so a missing script fails, the same way `bun run deploy` already does. Update the assertion in `tests/templates-deploy.test.ts:30`.

**3. `templates/.github/workflows/check.yml:62-75`. Wrong behaviour: the deploy step gets no secrets.**
- **Problem:** the deploy job passes no `env:`, and GitHub does not hand environment secrets to steps unless they are named as `${{ secrets.X }}`. So `bun run deploy` has no credentials for any host.
- **Repro:** a project with `"deploy": "vercel deploy --prod --token=$VERCEL_TOKEN"` and the secret `VERCEL_TOKEN` stored on `production` gets an empty `$VERCEL_TOKEN` in the job, and the deploy fails. Adding the `env:` to `check.yml` counts as a gate loosening (`templates/.omp/scripts/loosenings.ts:347`, "every .github file including workflows … needs an owner row"). So every project needs an owner DECISIONS row before its first deploy can work, and METHOD does not mention this.
- **Fix:** pass the deploy secret through in the template, for example `env: DEPLOY_TOKEN: ${{ secrets.DEPLOY_TOKEN }}` with the name matching TRD §5e "Secrets". Or say in METHOD §6 that the project adds this mapping with an owner row at setup.

## Notes (for the PR body, not blocking)
- If the METHOD §6 environment command never runs, GitHub creates `production` automatically on the first deploy, with no reviewers. An L2 project would then deploy without approval. A setup check (doctor or e2e) that the environment exists with reviewers would close this.
- Private repos on GitHub Free cannot have required reviewers; the `PUT environments/production` call returns 422 there. Worth a line in `kit-setup`.
- Rollback runs only when the live drive fails. A deploy that fails halfway at L3 gets no rollback. This is consistent with D131, but worth stating.
- `docs/LESSONS.md`: the new line hardcodes `/root/hi-quality-kit` and `dock`, which are machine-specific.
- `METHOD.md` step 6 no longer says "save the evidence" for the live drive. Nothing in the deploy job writes `.omp/evidence/`.
- Not checked: `bench/results/*`; I did not run a real Actions run or a real environment approval.

Reviewed: 83bc8e4ccd35d6375acbdf0fd9061609ca3166c5
Verdict: blocked
