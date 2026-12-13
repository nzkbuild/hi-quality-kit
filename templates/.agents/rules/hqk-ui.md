---
description: UI code is accessible, honest and written in plain sentences
question: "Does this UI change do any of these: add a control (button, link, input, select, clickable element) with no accessible name, an image with no alt attribute at all (an empty alt on a decorative image is fine), a click handler on a div or span with no role, tabIndex and key handler, or a form field with no label; hide a cost or condition, pre-select consent or an upsell, make cancelling, deleting or opting out harder than the opposite, delete data without confirmation or undo, or show an error that does not say what happened and what to do next; or write user-facing text in clipped telegraphic style (dropped articles, fragments, arrows or symbols in place of words)?"
scope: "tool:edit(*.tsx), tool:write(*.tsx), tool:edit(*.jsx), tool:write(*.jsx), tool:edit(*.html), tool:write(*.html), tool:edit(*.vue), tool:write(*.vue), tool:edit(*.svelte), tool:write(*.svelte)"
repeatMode: always
---
Fix the UI so everyone can use and trust it:
- Access: every control has an accessible name, every meaningful image `alt` text (decorative `alt=""`), a real `<button>` or `<a>` instead of a clickable `div`, every field a `<label>` (`skill://better-accessibility`).
- Honesty: costs and conditions visible, consent unchecked, leaving as easy as joining, destructive actions confirmed or undoable, errors that say what happened and what to do next (the trust gate in `docs/VERIFICATION.md`).
- Copy: plain, complete, friendly sentences a first-time user understands, at reading grade 8 or lower; never the terse style of chat replies.
