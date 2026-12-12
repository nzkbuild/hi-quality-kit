# Runbook

Steps marked **`wizard`** can only be done by the owner (accounts, payments, legal agreements, store listings). The agent runs them as a guided `wizard` and does everything around them. Each section with a drill is run once before go-live and then at every phase exit; record the result in `VERIFICATION.md`.

## Local
`bun install` · `bun dev` · `bun run check` · `bun x vitest run`

## Branches
`~/hi-quality-kit/METHOD.md` §2 and §8.2: `staging` is the default and deploys on each merge; `main` is production and takes only release PRs. Every PR title is a conventional commit header (`type(scope)!: subject`); CI checks it.

## Provisioning
| Service | Purpose | Plan and monthly cost | Account holder | Set up by |
|---|---|---|---|---|
| <host> | <app, database, email, storage, domain> | <plan, cost> | owner | **`wizard`**: create the account and add payment; agent: everything after |

Secrets go into the host's secret store, never the repo. List each secret's name (not its value) here.

## Deploy
- Staging: every merge into `staging` deploys automatically.
- Production: the release below. Write the exact deploy command or pipeline here.

## Release
No host account yet (an owner `wizard` step): still release. Merge the release PR into `main`; CI tags `vX.Y.Z` and publishes the GitHub release; attach the built bundle (`gh release upload vX.Y.Z <file>`), so the owner can deploy it the moment the account exists. Tell the owner the one step left in plain words.
1. The phase's IPD tasks are done, CI is green, and every stand-in gate in `VERIFICATION.md` passed on staging.
2. The agent sends the owner a plain summary (what is new, what it costs, anything risky). Default is go ahead unless the owner said to wait.
3. Version: `git log --no-merges --format=%s origin/main..origin/staging | bun .omp/scripts/release.ts check origin/main` names it; set it in `package.json` through a `chore(release): vX.Y.Z` PR into `staging`.
4. Release PR `staging` → `main`; on merge CI tags and publishes the release. Never tag or release by hand.
5. Check production with the main flows; watch alerts for one hour.

## Monitoring and alerts
| Signal | Threshold (TRD §5c) | Alert goes to | First step |
|---|---|---|---|
| Uptime | | | |
| Error rate | | | |
| Slow pages (Core Web Vitals) | | | |
| Failed backups | | | |

Drill: trigger one test alert and confirm it arrives.

## Backups and restore
- What is backed up, how often, how long kept, where.
- Drill: restore the latest backup into a scratch database, run the main flows' tests against it, record the time it took.

## Keep dependencies current
At every phase exit run `bun outdated`. Update anything a major version behind as its own task (read the changelog, run `bun run check` and the tests); record the update in DECISIONS when behaviour changes. Never pin a pre-release.

## Rollback
## Privacy and legal pages
- Privacy policy, terms, and cookie notice where the privacy law in PRD §3c needs one. The agent drafts them from SECURITY §1 and §4.
- **`wizard`**: the owner reads and accepts the final text, or has a lawyer do so. The agent does not sign or publish legal text alone.
- Data requests (access, export, deletion): who handles them and how fast.

## App-store release (mobile only)
- **`wizard`**: developer accounts (Apple, Google), payment, tax and banking forms, store listing approval.
- Agent: builds, screenshots per store size, listing text, privacy labels, review notes, submission.
- Record each review result and rejection reason here.

## When something breaks
## Rotate secrets
## Contacts
