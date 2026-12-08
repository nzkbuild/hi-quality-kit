---
description: No dark patterns or unclear destructive actions in user-facing UI
question: "Does this UI change hide a cost or condition, pre-select consent or an upsell, make cancelling, deleting or opting out harder than the opposite, delete data without confirmation or undo, or show an error that does not say what happened and what to do next?"
scope: "tool:edit(*.tsx), tool:write(*.tsx), tool:edit(*.jsx), tool:write(*.jsx), tool:edit(*.html), tool:write(*.html), tool:edit(*.vue), tool:write(*.vue), tool:edit(*.svelte), tool:write(*.svelte)"
repeatMode: always
---
This UI change breaks the trust gate in `docs/VERIFICATION.md`. Make costs and conditions visible, leave consent unchecked, make leaving as easy as joining, confirm or allow undo for destructive actions, and write errors as: what happened, then what to do next.
