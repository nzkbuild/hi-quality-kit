---
description: Load the UI job profile before building or changing user-facing screens
condition: ".*"
scope: "tool:edit(*.tsx), tool:write(*.tsx), tool:edit(*.jsx), tool:write(*.jsx), tool:edit(*.css), tool:write(*.css), tool:edit(*.html), tool:write(*.html), tool:edit(*.vue), tool:write(*.vue), tool:edit(*.svelte), tool:write(*.svelte)"
interruptMode: never
repeatMode: once
---
You are changing user-facing UI. Follow the kit's UI job profile (AGENTS.md §4) now, before more edits: read `skill://ux-ui` (lead) and search `modern-web-guidance` for the web-platform pattern you are using. The screen must follow its `ready_for_dev` frame, cover every state (empty, loading, error, disabled with a reason), and pass the stand-in gates in `docs/VERIFICATION.md` at 390 and 1440 wide.
