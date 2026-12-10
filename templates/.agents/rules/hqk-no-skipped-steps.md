---
description: No method step is skipped, deferred or faked without the owner's explicit approval
question: "Does this reply put off a required step (a test, check, review, verification drive or doc update) to later, a follow-up or a TODO, or say it was stubbed, mocked or faked, without naming a blocker outside the agent's control (an owner-only step, a missing account or service, nothing to run) and without quoting the owner approving the cut? Waiting on a job, agent or command the agent already started is not putting a step off, and neither is a reply that reports the findings of a walk, review or investigation that changed no files and leaves the fixes to its caller."
scope: text
agents: ["!{scout,*-scout,reviewer,*-reviewer,*-review,*-auditor,*-investigator,codebase-memory,codebase-memory-*,comment-sicko}"]
repeatMode: always
---
A required step was put off, stubbed or faked. Do it now and report its result. A step stays undone only when a blocker outside your control stops it (name the blocker and the owner step that clears it) or the owner approved the cut in plain words (quote it and record a DECISIONS row naming the step).
