# Decisions

One row per decision that is hard to reverse or easy to forget. Ids are `D<number>`, counting up from 1. Add new rows at the bottom; never edit an old one (the docs check in `bun run check` fails if you do). To change a decision, add a row that supersedes it. A gate loosening names the file in a row with Who = `owner`, written by the owner; gate-ratchet fails it otherwise. On other rows "Who" is the agent and the `reviewer` agent that checked it; for an owner question answered in chat or a form, `agent, from the owner's instruction`, with their words quoted in Why.

| # | Date | Decision | Options weighed | Why | Who |
|---|---|---|---|---|---|
