# Requirement wording and non-functional checklist

## EARS patterns (Mavin et al., Rolls-Royce, 2009)

| Kind | Pattern | Example |
|---|---|---|
| Always true | The `<system>` shall `<response>`. | The POS shall store every amount in sen as an integer. |
| Event | When `<trigger>`, the `<system>` shall `<response>`. | When an order is submitted, the system shall reserve its stock. |
| State | While `<state>`, the `<system>` shall `<response>`. | While the device is offline, the POS shall queue sales locally. |
| Unwanted | If `<condition>`, then the `<system>` shall `<response>`. | If the payment callback is received twice, then the system shall record one payment. |
| Optional | Where `<feature is included>`, the `<system>` shall `<response>`. | Where multi-currency is enabled, the system shall store the exchange rate on each invoice. |

## Quality bar (ISO/IEC/IEEE 29148:2018)

Each requirement is:
- **Necessary:** removing it leaves a gap.
- **Singular:** one thing; split anything joined by "and".
- **Unambiguous:** one reading.
- **Verifiable:** a test, inspection or measurement proves it.
- **Feasible:** achievable on this stack, in this scope.
- **Complete and correct:** needs no further explanation; matches what the user needs.
- **Traceable:** has an ID linked to its feature and its test.

## Non-functional: ISO/IEC 25010:2023

Answer all nine with a number or a concrete statement (TRD §5b–§6).

| Characteristic | Question |
|---|---|
| Functional suitability | Does it do everything needed, with correct results? (Steps 2–5) |
| Performance efficiency | How fast, with how much data, on what hardware? |
| Compatibility | What must it work alongside and exchange data with? |
| Interaction capability | Can the intended users learn it, operate it, recover from mistakes, use assistive technology? (`ux-ui`) |
| Reliability | How available, and what happens during and after a failure? |
| Security | Who may see and change what, and how is that proven and logged? (Step 3) |
| Maintainability | Can another developer understand, test and change it safely? |
| Flexibility | Which devices, screen sizes, browsers, languages and scales; how is it installed and upgraded? |
| Safety | Can a failure harm people, money, stock or legal standing, and what limits that? |

## Defaults when the owner gives none

- **Interaction speed** (https://www.nngroup.com/articles/response-times-3-important-limits/): 0.1 s feels instant; within 1 s keeps flow; longer shows a loading state; near 10 s shows progress and is cancellable or runs in the background.
- **Web page speed** (https://web.dev/articles/vitals), Core Web Vitals "good" at the 75th percentile of real users: LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 (TRD §6 budgets).
- **Data speed:** search results within 1 s; lists over about 100 rows paginate or virtualize; longer reports run as background jobs.
- **Scale:** expected users, records per year, the peak (month end, sale day).
- **Availability:** business hours or 24/7, and what users see when it is down.
- **Data safety:** maximum data loss, and how fast it must be restored.
- **Security and privacy:** from Step 3.
- **Accessibility:** WCAG 2.2 Level AA (https://www.w3.org/TR/WCAG22/): full keyboard operation with a visible focus that is never hidden; tap targets at least 24 × 24 CSS px; an alternative to every drag-only action; no re-typing of information already given; sign-in without memory tests or puzzles (`ux-ui` covers design).
- **Devices and browsers:** the list, and whether offline is needed.
- **Maintainability:** a test for every engine rule, configuration instead of hard-coding, a README on how to run and deploy.
