---
description: Code comments explain why, never restate the code or narrate the change
question: "Does this code change add comments that restate what the next line obviously does, narrate the edit ('added', 'updated', 'now we', 'fixed'), leave TODO/FIXME placeholders, or keep commented-out code?"
scope: "tool:edit(*.ts), tool:write(*.ts), tool:edit(*.tsx), tool:write(*.tsx), tool:edit(*.js), tool:write(*.js), tool:edit(*.py), tool:write(*.py)"
repeatMode: after-gap
---
Remove comments that restate code, narrate the change, or hold dead code; finish or delete TODOs. Keep only comments that explain why something non-obvious is done. `skill://antislop-code` has the rules.
