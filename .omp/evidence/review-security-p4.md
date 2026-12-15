[pi-9router-ext] startup model discovery skipped: fetch() URL is invalid
Working...
I reviewed `ea1d975..HEAD` (3 commits) without editing anything and found 3 blockers in the deploy job and the production setup, so the verdict is blocked. The untracked `.omp/evidence/review-thermo-p4.md` reviews the same SHA and reports these 3 blockers too. I confirmed each one myself instead of copying it.

**What I ran**
- `gh auth status` in this agent session: signed in as `nzkbuild`, with scopes `repo`, `workflow` and `delete_repo`. That is the owner's own account, and it has admin rights on the owner's repos.
- `gh api user --jq .login` returns `nzkbuild`.
- In an empty project (`{"name":"x"}`), `bun run --if-present rollback` exits 0, and so does `bun run --if-present verify:live`.
- `printf '{"r":[]}\n' 5` prints the JSON once, so the L3 edit to the setup command (`"reviewers":[]` with a leftover `"$ID"`) still sends valid JSON.

**Checked by reading**
- The `deploy` job only runs on a push to `main`, after `release`, with `contents: read`.
- The two `gh api` commands set the branch policy safely: `custom_branch_policies:true` with no branches allows no deploys until the `main` policy is added.
- The rollback step's condition is correct. It runs only when the live drive itself failed. A failed deploy step leaves the live step skipped, so there is no rollback.
- `gh variable set/delete AUTONOMY_LEVEL` is correct.

**Not verified:** I did not do a real Actions run, approve a real environment deployment, or call the `pending_deployments` endpoint. I wrote no verdict file. `.omp/evidence/review-security-p4.md` is untracked and holds only startup noise.

**Notes for the PR body (not blocking)**
- If the METHOD §6 environment command never runs, GitHub creates `production` on the first deploy with no reviewers. The template's `Autonomy: L2` then deploys without approval. A doctor check that the environment exists and has reviewers would close this.
- The L3 rule ("an owner DECISIONS row") is enforced only by the agent, and the agent writes `docs/DECISIONS.md`. That is the kit's existing pattern, now applied to production.
- At L3, any user with write access can re-run an old `main` run's deploy job and put an older release live with no review.
- Private repos on GitHub Free cannot have required reviewers, so the `PUT environments/production` call fails there.

Now: review done, 3 blockers.
Next: fix commit, then one re-review.
Needs you: give the agent its own GitHub identity without admin rights; you stay the only production reviewer. My pick, because the agent's token today is your own admin account, so it can approve or remove the production gate itself. Risk: one more token for you to create and rotate.

**Blockers**

1. **`METHOD.md:83` and `skills/kit-setup/SKILL.md:26`: the agent can approve its own production deploys.**
   - **Problem:** `ID=$(gh api user --jq .id)` makes whoever runs the command the reviewer. `kit-setup` has the agent run it with the owner's admin token. The L2 approval gate then rests on the same identity it is meant to restrain. The same token can also turn the gate off. This also contradicts `METHOD.md:87`: "agents never work with one [admin token]".
   - **Repro:** in this session, `gh api user` returns `nzkbuild`, with admin scopes. After the setup command, `nzkbuild` is the only reviewer.
     - That identity can approve its own deploy with `gh api -X POST repos/{o}/{r}/actions/runs/<run>/pending_deployments -f state=approved -f comment=ok -F 'environment_ids[]=<id>'`.
     - Or it can remove the gate with `printf '{"reviewers":[]}' | gh api -X PUT repos/{o}/{r}/environments/production --input -`.
   - **Fix:** look up the reviewer by the owner's login, asked in the `kit-setup` form. The agent works with a separate identity without admin rights. Turning on `prevent_self_review` alone does not help here: the deploy run is started by the same identity that would approve it.

2. **`templates/.github/workflows/check.yml:78,81`: the live drive and the L3 rollback can do nothing and still pass.**
   - **Problem:** no template or init step creates a `verify:live` or `rollback` script. With `--if-present`, both steps exit 0 when the script is missing. At L3, a deploy with no human goes green without any live drive, and a "rollback" does nothing.
   - **Repro:** the empty-project run above: both commands exit 0.
   - **Fix:** remove `--if-present` from both steps, so a missing script fails the same way `bun run deploy` does. Update `tests/templates-deploy.test.ts:30`.

3. **`templates/.github/workflows/check.yml:58-81`: the deploy and rollback steps get no secrets.**
   - **Problem:** GitHub does not pass environment secrets to a step unless the step names them as `${{ secrets.X }}`. So `bun run deploy` and `bun run rollback` have no credentials for any host.
   - **Repro:** set `"deploy": "vercel deploy --prod --token=$VERCEL_TOKEN"` and store `VERCEL_TOKEN` on `production`. In the job, `$VERCEL_TOKEN` is empty and the deploy fails.
   - Adding the `env:` later is a gate loosening (`templates/.omp/scripts/loosenings.ts:347`: "every .github file including workflows"). So every project needs an owner row before its first deploy can work, and METHOD does not say so.
   - **Fix:** add `env: DEPLOY_TOKEN: ${{ secrets.DEPLOY_TOKEN }}` in the template, on the deploy and rollback steps only, with the name matching TRD §5e "Secrets".

Reviewed: 83bc8e4ccd35d6375acbdf0fd9061609ca3166c5
Verdict: blocked
