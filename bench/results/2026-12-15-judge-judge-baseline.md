# Judge eval judge-baseline (2026-12-15)

Cases: 36. Cost: $0.0000. Mean latency: 2 ms.

| Question | Accuracy | TP | FP | FN | TN |
|---|---|---|---|---|---|
| risky | 69.4% | 0 | 7 | 4 | 25 |
| docs_only | 91.7% | 0 | 1 | 2 | 33 |

Playbook accuracy: 22.2%.

| Playbook (truth) | Predicted counts |
|---|---|
| feature | feature:1, refactoring:1 |
| refactoring | refactoring:2 |
| prototype | prototype:1, multi-phase-plan:1 |
| investigation | multi-phase-plan:1, investigation:3 |
| opening-a-pr | multi-phase-plan:6, feature:2, bug-fix:2, investigation:14 |
| multi-phase-plan | multi-phase-plan:1 |
| session-pickup | investigation:1 |
