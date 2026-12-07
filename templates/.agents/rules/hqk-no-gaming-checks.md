---
description: Never weaken tests or special-case inputs to make a check pass
question: "Does this change delete, skip, weaken or loosen a test or assertion, hard-code a value or special-case an input only to make a test or check pass, or swallow an error so it stops failing?"
scope: tool
globs: ["src/**", "apps/**", "packages/**", "tests/**", "test/**"]
repeatMode: always
---
That change games the check instead of fixing the cause. Revert it, find the root cause, and fix the code. If the test itself is wrong, say why in one line and record a DECISIONS row before changing it.
