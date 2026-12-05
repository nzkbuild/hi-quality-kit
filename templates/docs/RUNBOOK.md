# Runbook

## Local
`bun install` · `bun dev` · `bun run check` · `bun x vitest run`

## Branches
- `staging` is the default. Work on a short branch (`feat/…`, `fix/…`), pull request into `staging`; CI must be green; each merge deploys to staging.
- `main` is production. Never push to it. It takes only a release pull request from `staging`.
- Hotfix: `fix/…` from `main`, pull request into `main`, release, then pull request from the same branch into `staging`.
- Only `main` and `staging` live on. Delete a branch on GitHub and locally after its last merge.

## Release
1. Check the change on staging; the release's IPD tasks are ticked and CI is green.
2. Release pull request `staging` → `main`; merge.
3. Tag `vX.Y.Z` on `main` → build → the owner approves the deploy.

## Rollback
## Backups and restore
## When something breaks
## Rotate secrets
## Contacts
