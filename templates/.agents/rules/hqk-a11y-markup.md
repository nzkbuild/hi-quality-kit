---
description: Every interactive element and image in UI code is usable by keyboard and screen reader
question: "Does this UI change add a button, link, input, select or clickable element with no accessible name (no visible text, label, aria-label or aria-labelledby), an image without alt text, a click handler on a div or span with no role, tabIndex and key handler, or a form field with no associated label?"
scope: "tool:edit(*.tsx), tool:write(*.tsx), tool:edit(*.jsx), tool:write(*.jsx), tool:edit(*.html), tool:write(*.html), tool:edit(*.vue), tool:write(*.vue), tool:edit(*.svelte), tool:write(*.svelte)"
repeatMode: always
---
That markup locks out keyboard or screen-reader users. Give every control an accessible name, every meaningful image `alt` text (decorative images `alt=""`), use a real `<button>` or `<a>` instead of a clickable `div`, and tie every field to a `<label>`. `skill://better-accessibility` has the rules.
