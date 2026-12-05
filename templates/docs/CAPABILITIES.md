# Capabilities: the locked list

Order of change: PRD feature → DECISIONS row → this file → BSD → code.

## 1. Levels of access
## 2. Show only what a person can do
A screen, tab or button is shown only to people holding its permission. A permitted action that the record's state blocks is shown disabled with the reason. The server checks the same permission every time; hiding is never the control.

## 3. Permissions
| Permission | Means | Roles | Test |
|---|---|---|---|

## 4. Screens
| Route | Screen | Permission | Test |
|---|---|---|---|

## 5. API calls
| Procedure | Permission | Refusal codes | Test |
|---|---|---|---|

## 6. How this list is kept true
- Every row names, in its Test column, the test file that proves it. The docs check in `bun run check` fails when that file does not exist.
- A test reads this file and fails if a procedure has no row in §5, or a nav item has no row in §4.
- A test signs in as each role and checks what it sees equals §3.
