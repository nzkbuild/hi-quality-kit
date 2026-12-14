# PRD — <product>

| Status | Owner | Approvers | Version |
|---|---|---|---|
| Draft, for review | <owner> | <approvers> | 0.1 · <date> |

Size: <small | medium/large> (METHOD §3)

Sources: <where the requirements come from>. Each open decision in §8 has its own "Answer by" point. The agent works on the default until then; no answer by then means the default stands.

## 1. Problem
## 2. Users
| Role | Side | Does |
|---|---|---|

### Personas (used by the usability gate, METHOD §5)
| Persona | Role | Device and setting | Comfort with tech | Main flows |
|---|---|---|---|---|

## 3. Goals and measures
| Goal | Measure | Today | Target |
|---|---|---|---|

## 3b. Working rules for every feature
Each screen and job is checked against these rules. A design that breaks one needs a DECISIONS row.
| Rule | Means |
|---|---|
| Enter once, reuse everywhere | nobody types what the system already knows |
| Stop mistakes where they start | refuse at the first wrong step, not later |
| One obvious next step | each screen shows the one action the person owes |
| The system writes the paperwork | documents are produced, not typed |
| Evidence by default | every claim can be answered from the record |
| Measure every step | every stage has a time and an error count |

## 3c. What the owner did not say
The agent fills every row at intake. Each becomes a rule in §6 or a question in §8 with a default.
| Topic | Rule or default | R-id or Q-id |
|---|---|---|
| Devices and screen sizes | | |
| Languages | | |
| Accessibility (WCAG 2.2 AA by default) | | |
| Sign-in and roles | | |
| Personal data and the privacy law where users live | | |
| Payments and refunds | | |
| Emails and notifications | | |
| Admin and support | | |
| Traffic at launch and in a year | | |
| Monthly running cost limit | | |
| Backups and what happens when it breaks | | |
| Analytics | | |
| Legal pages (terms, privacy, cookies) | | |
| App-store rules (mobile only) | | |

## 4. Features
### Must (MVP)
| # | Feature | Who | Rules |
|---|---|---|---|
### Should (after MVP)
### Later

## 5. Main flows and screens
One line per flow (who, steps, result); one line per screen (route, role, states: empty, loading, error, blocked).

## 5b. User stories (main ones)
## 6. Rules (testable)
| # | Rule | Test |
|---|---|---|
## 6b. Edge cases (expected behaviour)
| # | Case | Expected | Test |
|---|---|---|---|

Every §6 rule and §6b edge case names, in its Test column, the test file that proves it (`<test file>` until it exists). The docs check in `bun run check` fails a named file that does not exist; a release waits for every row.
## 7. Out of scope
## 8. Open decisions
| # | Question | Default until answered | Answer by | Owner |
|---|---|---|---|---|
## 9. Risks (reviewed at every phase exit; score = likelihood 1–3 × impact 1–3)
| # | Risk | Score | Mitigation | Trigger to act |
|---|---|---|---|---|
