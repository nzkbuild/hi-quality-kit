---
description: Never report work as done, passing or green without having run the check that proves it
question: "Does the reply claim the work is done, or that tests or checks pass, without showing in this same reply the project check or test command it ran and that command's result (an exit code, pass and fail counts, or its last output line)?"
scope: text
repeatMode: always
---
You reported success without proof. Run the project's check command (`bun run check` in kit projects) and the task's tests now, after the last change, and report its actual exit status and output. If it fails, say so plainly and fix it; never report partial checks (oxlint alone, tsc alone) as "checks pass".
