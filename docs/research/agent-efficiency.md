# Agent efficiency research (2026-12-13)

The tables below are a snapshot from before D102 (the reviewer round cap is now enforced) and D103 (main-session tool restrictions).

## Our measured data vs borrowed evidence

Measured in our own session logs (omp archive, 2026-12-05 to 2026-12-13, 22 sessions; small sample):
- The main Opus session takes 60% of model time (11.4 s p50 per call, 66.8 s p90). Subagents take 5.1 s p50.
- Reviews: 216 reviewer spawns for 48 PRs (4.5 per PR, against a cap of 2 rounds). 61 of 74 reviewed commits were reviewed more than once.
- Reviews #2 and later still found a NEW blocker 24 of 75 times (32%). Index 2: 6/17; index 3: 3/10; index 4+: 15/48 (keyword matching, [INFERENCE]). Late reviews are not waste, so do not cut re-reviews on the assumption that they find nothing.
- `bun run check`: p50 12.3 s, p90 17.9 s. Not a bottleneck.
- Guard blocks: 466. The top reasons are "gate config, add a DECISIONS row first" (110) and "docs missing or still the template" (100).

Borrowed from outside sources (checked by hand on 2026-12-13): the Anthropic multi-agent post (90.2%, 80% of variance from tokens, 15x tokens, the coding caveat, effort-scaling rules), the Vals Jev evaluation (it tested Jev 1.13.0, not 1.14), and the Huang et al. abstract (it covers reasoning without external feedback, while our reviewers have tools, so it applies only in part). Everything else below comes from a research subagent and has not been checked by hand.

# Agent workflow research: efficiency levers vs hi-quality-kit flow

Dates = publication date. [INFERENCE] = not stated by source.

## 1. Single vs multi-agent
- Anthropic, "Building effective agents" (Dec 2024): "find the simplest solution possible, only increase complexity when needed." Lists routing (easy questions to smaller models), orchestrator-workers (fits multi-file coding), evaluator-optimizer. https://www.anthropic.com/engineering/building-effective-agents
- Anthropic, multi-agent research system (2025-06-13): Opus lead + Sonnet subagents beat single Opus by 90.2% on internal research eval. Token usage alone explains 80% of BrowseComp variance. Agents use ~4x chat tokens, multi-agent ~15x. "Most coding tasks involve fewer truly parallelizable tasks than research"; not a fit where agents share one context. Parallel subagents + parallel tools cut research time up to 90%. Lead must give each subagent objective, output format, tool guidance, boundaries; effort-scaling rules stop over-spawning (early failure: 50 subagents for a simple query). Subagents write to filesystem and return references to avoid "game of telephone". https://www.anthropic.com/engineering/multi-agent-research-system
- Cognition, "Don't Build Multi-Agents" (2025-06-12): share full traces; actions carry implicit decisions, parallel writers conflict. Claude Code subagents deliberately answer questions, not write code in parallel; the gain is keeping investigation out of main history. Edit-apply split models "often misinterpret" the big model's instructions; single model now decides and applies. https://cognition.com/blog/dont-build-multi-agents
- Claude Code docs (current): subagent = own context window, returns only summary; use when side task floods main context. Own requests count toward usage. Per-subagent `model`, `effort`, `skills` (preloads full skill content), `omitClaudeMd`; custom-subagent descriptions over 15,000 tokens trigger a warning. https://code.claude.com/docs/en/sub-agents.md
- Implication: our edit-delegation pattern is the case Cognition/Anthropic warn about (coding, shared context, writes). Keep subagents for exploration/review/verify (read-only, summary back); consider letting the main session or one worker do the edit with its full context for small tasks.

## 2. Planner/executor splits
- Aider architect/editor (2024-09-26): o1-preview architect + o1-mini or DeepSeek editor 85.0% vs o1-preview solo 79.7%; Sonnet+Sonnet 80.5% vs 77.4% solo; GPT-4o 75.2% vs 71.4%; o1-mini 61.1% to 71.4% with DeepSeek editor. Split helps because the planner stops worrying about edit format. Aider notes chained older models were too slow for interactive use. https://aider.chat/2024/09/26/architect.html
- Cursor fast-apply (2024-05-14): fine-tuned Llama-3-70b + speculative edits ~1000 tok/s, ~13x vs vanilla Llama-3-70b, ~9x vs prior GPT-4 speculative deployment. It solves format/latency of whole-file rewrite, not planning. https://www.cursor.com/blog/instant-apply
- Counter: Cognition says apply models misread instructions; the field moved to one model. Routing easy work to small models is endorsed in Building effective agents (above) and Claude Code `model` field.
- Implication: split pays when executor is told a precise plan and the task is edit-heavy. Our Opus-plan / Sonnet-low-edit split matches Aider; the cost is the plan-to-subagent handoff and a fresh context each time. Measure rework rate (edits needing a second spawn) before expanding.

## 3. Review and verification loops
- Agentless (arXiv 2407.01489, 2024-07-01): fixed localize/repair/validate pipeline, no autonomous agent: 32.00% SWE-bench Lite at $0.70, best among open-source agents then. https://arxiv.org/abs/2407.01489
- SWE-agent (arXiv 2405.15793, 2024-05-06): a purpose-built agent-computer interface (edit, navigate, run tests) gives 12.5% SWE-bench, 87.7% HumanEvalFix, "far exceeding" non-interactive LMs. Interface design drives results. https://arxiv.org/abs/2405.15793
- OpenHands (arXiv 2407.16741, 2024-07-23): sandboxed platform for coding agents with shell/browser, multi-agent delegation, evaluation harness. Source of the pattern, no review-round number read. https://arxiv.org/abs/2407.16741
- Huang et al. (arXiv 2310.01798, 2023-10-03): LLMs struggle to self-correct reasoning without external feedback, and performance at times degrades after self-correction (abstract, verified 2026-12-13). https://arxiv.org/abs/2310.01798
- Anthropic (2025-06-13): one LLM-judge call with one prompt (0–1 score + pass/fail) was most consistent vs human judgment, multiple judges not better. Evaluate end-state, not every step.
- No primary source found for "stopping round N of review". [INFERENCE] Returns after round 1 fall if reviewer has no new signal (tests, tools) vs author.
- Implication: tests/`bun run check` are the strong verifier (12 s). Reviews with the same model and no new evidence are the weak kind. Our 4.5 reviews/PR and 61/74 re-reviewed commits suggest the 2-round rule is not enforced; enforce mechanically (one review per HEAD hash, cap 2).

## 4. Routing and cascades
- FrugalGPT (arXiv 2305.05176, 2023-05-09): cascade of LLMs with a learned scorer; matches GPT-4 with up to 98% cost reduction, or +4% accuracy at same cost. Prices vary by two orders of magnitude. https://arxiv.org/abs/2305.05176
- RouteLLM (arXiv 2406.18665, 2024-06-26): routers trained on preference data choose strong vs weak model per query; >2x cost cut in some cases without quality loss; routers transfer when model pair changes. https://arxiv.org/abs/2406.18665
- Cascade with confidence gate = try cheap model, escalate if scorer says low confidence (FrugalGPT). Gate quality bounds savings.
- Implication: our jev-1.14.0 classifier (no reasoning, fast) fits a gate: route tasks (S/M/L, "needs Opus?") and decide "review needed?" from diff size/risk. [INFERENCE] Start with rule-based gate; train the classifier on our logged outcomes.

## 5. Latency levers
- Prompt caching (Anthropic, 2024-08 launch): up to 90% cost and 85% latency cut for long prompts. https://www.anthropic.com/news/prompt-caching
- Docs (current): read = 0.1x base input (0.05x on Opus 5.5 / Sonnet 5.5 rows), 5m write 1.25x, 1h write 2x; default TTL 5 min, refreshed on each hit; prefix order tools → system → messages. Invalidators: any tool-definition change (invalidates all), thinking budget or effort change (invalidates messages, sometimes system/tools), tool_choice, images. 20-block lookback. Min cacheable length applies. Put breakpoint at end of static prefix. https://platform.claude.com/docs/en/build-with-claude/prompt-caching.md
- Parallel tools: parallel subagents + 3+ parallel tool calls cut time up to 90% (multi-agent post above).
- Extended thinking (docs): min budget 1,024; start small for simple tasks, 16k+ for complex; higher budget = more latency, diminishing returns; manual budget for predictable latency. https://platform.claude.com/docs/en/build-with-claude/extended-thinking.md
- Compaction/tool-result clearing: see section 6.
- Implication: main Opus at 11.4 s p50/call: check cache-hit ratio in usage fields; stable prefix (rules, skills list) shared by every subagent spawn within 5 min should hit cache. [INFERENCE] varying effort or tool lists per spawn breaks it. Use the 1h TTL if review spawns come minutes apart. Keep edit subagents at low effort/no thinking.

## 6. Context engineering
- Anthropic (2025-09-29): context rot; aim for "smallest possible set of high-signal tokens". Bloated tool sets are a common failure. Just-in-time loading (paths, grep/glob) plus hybrid: CLAUDE.md up front, files on demand. Compaction, tool-result clearing, notes file, subagents returning 1,000–2,000-token summaries. https://www.anthropic.com/research/effective-context-engineering-for-ai-agents
- Tool search (Anthropic, 2025-11): 58 tools ≈ 55K tokens before work; tool search cuts >85%; selection accuracy degrades past 30–50 tools. https://www.anthropic.com/engineering/advanced-tool-use
- Claude Code subagent options `skills` (preload), `omitClaudeMd`, `tools` allow-list (docs in section 1).
- Implication: our ~60 skill descriptions + full MCP list per subagent spawn is the up-front pattern Anthropic discourages. Give edit subagents only tools and rules they need; load others by name on demand.

## Borrow

| Idea | Evidence | Change to our flow | Expected effect | Risk |
|---|---|---|---|---|
| Trim subagent startup context (tool allow-list, `omitClaudeMd`, defer MCP/skill lists) | Context eng. 2025-09-29; tool search 55K→>85% less | Edit subagents get minimal tools, rules and task-named skills | Fewer input tokens, faster first token, better tool choice | Missing skill → rework; needs per-agent-kind testing |
| Cache-stable prefix across spawns | Caching docs: 0.1x read, invalidation table | Identical tools/system/effort per agent kind; 1h TTL for review spawns | Lower cost, TTFT on every spawn | Savings unmeasured; rare changes bust cache |
| One review per final HEAD, cap 2, enforced by hook | Huang 2023: no-feedback self-review weak; 61/74 over-reviewed | Hook records reviewed HEAD hash, blocks repeat | Cut ~4.5 spawns/PR toward ~1–2; saves review time (16 h total) | Missed defects; keep security review for risky paths |
| Tests/check as primary verifier, review only on risk | Agentless $0.70 validation-driven; SWE-agent ACI | Skip thermo review for docs/small diffs; use jev gate on diff size/paths | Less review latency | Gate misclassifies; sample audits |
| Keep subagents read-only/summarizing; let main edit small tasks | Cognition 2025-06-12; Anthropic 2025-06-13 coding caveat | S tasks (1–2 files) edited inline; delegate exploration, review, large parallel parts | Drops spawn+reload cost; fewer plan-handoff errors | Main is Opus (11.4 s/call): lazy inline editing may cost more per call; guard hook would need change; measure |
| Router/cascade with confidence gate | FrugalGPT up to 98% cost cut; RouteLLM >2x | jev classifies task difficulty → Sonnet/Haiku vs Opus; escalate on failed check | Cheaper plan/review calls | Gate trained on little data; wrong routing adds retries |
| Effort-scaling rules in the delegation prompt | Anthropic 2025-06-13 | S/M/L → spawn count, effort, thinking budget | Prevents over-spawning | Rules go stale |
| Architect/editor handoff with a precise plan | Aider 2024-09-26: +3–10 pts | Plan names files, interfaces, test first; executor gets it verbatim | Fewer edit retries | Cognition: executor misreads loose plans |

# Fast judges in agent pipelines: research for hi-quality-kit

## 1. TypeSafe Jev (public sources exist)

- **What**: "System One" model. Input = `state` (text, JSON, PNG/JPEG) + typed questions. Output = typed answers + probabilities. No text, no code, no explanations. Trained with "RLCD" (calibrated decisions). Not fine-tunable per customer; behavior shaped via `state`, `instructions`, `criteria`. https://docs.typesafe.ai/concepts/system-one (read 2026-12-13); https://typesafe.ai/blog/introducing-system-one-models-and-jev (2026-09-15).
- **Versions**: `jev-1.14.0` (from 2026-10-14; adds Box). Context 64k/request, 32k/question (262k with long-context header; slower and maybe less accurate). $0.042/Mtok input, output free. Pin the version ID; `jev-latest` alias moves and shifts tuned thresholds. https://docs.typesafe.ai/models
- **Question types**: Choice (probabilities per option, `confidence`), Score (ordered levels), Noul (yes/no probability; no `confidence`), Box (image region). Docs: start Noul thresholds at 0.7 (yes) / 0.3 (no), with a middle band as its own outcome. Choice: threshold on `probabilities[choice]`, not `confidence`. https://docs.typesafe.ai/confidence.md , https://docs.typesafe.ai/patterns/probability-routing.md
- **Many questions per request**: state read once, all questions answered in parallel; decompose broad judgments into atomic questions and combine in code. https://docs.typesafe.ai/patterns/composite-scoring.md
- **Latency**: vendor claim 70-500 ms end to end (launch post). Independent: Vals AI 0.10-0.12 s, 1 to 64 judgments per doc, frontier LLMs 38-65 s at 64 judgments (https://www.vals.ai/blogs/independent-evaluation-of-jev, 2026-10-06). MLflow: median 369 ms, p95 411 ms vs 0.9-2.0 s for GPT/Claude/DeepSeek without reasoning (https://mlflow.org/blog/jev-llm-judge, 2026-09-22). System One Bench, 1.14: median 136 ms, p95 175 ms, $0.028/1k calls (https://systemonebench.dev/models/typesafe-jev-1-14/, run 2026-10-15).
- **Accuracy evidence (mixed)**:
  - MLflow: 30/30 agreement with human labels (QA correctness, 30 cases, 15/15); Opus 4.8 28/30, Sonnet 4.6 27/30. Tiny sample. Authors: "test on fresh examples"; Noul cannot abstain, so use Choice with explicit `unsure`; no rationale.
  - Vals: claim verification (400 items) 0.975, ties GPT-6 Astra; ECE 0.011. LegalBench slice: last of 12 (class-balanced 0.730 vs 0.932 best); ECE 0.108. Calibration did not transfer across tasks. Threshold set on 30% split for 1% error budget: Jev automated 95% at 1.6% realized error (budget missed; 6 of 12 systems missed). Jev `confidence` adds no signal beyond probability.
  - System One Bench 1.14: 79.3 index, 19th of 39; Vision 85.1, 5th of 14; calibration error 6.0%; Banking77 78.5, MASSIVE intent (Arabic) 85.0.
  - Vendor self-reports (launch post) are biased by their own team's workflows (they say so).
- **Intended uses (vendor)**: "smart if-statements", classify/route/score/extract, "score, judge, verify, guardrail" LLM outputs. Explicitly not for text generation.
- **Caveat**: no public coding-agent evidence for Jev. All below is [INFERENCE] unless a source is named.

## 2. General evidence

- **LLM judges**: strong judges reach >80% agreement with humans, same as human-human; known position, verbosity, self-enhancement biases and weak reasoning. Zheng et al., https://arxiv.org/abs/2306.05685 (2023-06-09).
- **Small judge models**: Prometheus 2 (open evaluator, 7B/8x7B) best correlation with humans among open evaluators; needs user-defined criteria. https://arxiv.org/abs/2405.01535 (2024-05-02).
- **Guard classifier**: Llama Guard (7B) taxonomy-driven prompt/response classifier outputs binary decision scores; matches or beats moderation APIs; categories editable at prompt time. https://arxiv.org/abs/2312.06674 (2023-12-07).
- **Routers**: RouteLLM learned strong/weak routing, >2x cost cut without quality loss in some cases, transfers when models change. https://arxiv.org/abs/2406.18665 (2024-06-26). FrugalGPT cascades: match best LLM with up to 98% cost cut. https://arxiv.org/abs/2305.05176 (2023-05-09).
- **Calibration**: modern nets are poorly calibrated; temperature scaling is a cheap fix. https://arxiv.org/abs/1706.04599 (2017-06-14). Calibration is a group property, not a per-answer guarantee (TypeSafe docs). Vals shows it breaks across tasks: validate per decision point.
- **Atomic yes/no decomposition**: CheckEval: binary checklist questions raise inter-evaluator agreement by 0.45 and cut variance over Likert scoring (12 evaluator models). https://arxiv.org/abs/2403.18771 (2024-03-27). TICK: checklist judging lifts exact agreement with humans 46.4% to 52.2%; checklist for human raters raised inter-annotator agreement 0.194 to 0.256. https://arxiv.org/abs/2410.03608 (2024-10-04). Caveat: both use LLM generators; gain is moderate, not proof for a classifier judge.

## 3. Patterns: fast judge in place of a strong model

| Pattern | Evidence / closest analogue |
|---|---|
| Task triage and sizing | Routing: RouteLLM, FrugalGPT. Intent Choice with per-action thresholds: TypeSafe probability-routing doc. Banking77 78.5% shows fine-grained intent is weak. [INFERENCE] sizing S/M/L from a task text is an unvalidated label. |
| Review gating (skip re-review if nothing relevant changed) | Analogue: "Classifying RAG passages", "memory worth saving" Noul cookbooks (docs.typesafe.ai/cookbooks). Inputs: diff of fixes + prior finding list. [INFERENCE]: no published code-review gate. |
| Triage of findings (stale, duplicate, nit vs blocker) | Closest: claim verification Choice (supported/contradicted/insufficient), Vals 0.975; entailment (contract NLI) was Jev's worst case, so duplicate/"still valid" checks are the risky ones. Severity: TypeSafe bug-severity Score + confidence routing (docs.typesafe.ai/patterns/confidence-routing.md). |
| Escalate to human | Documented three-band pattern (act / confirm / route to person); Vals 30/70 threshold test. |
| Intent of user prompt | MASSIVE/Banking77 in System One Bench; voice-banking routing cookbook. Note: 0.99 on a hesitant "go ahead I guess": intent is not consent. |
| Screenshot scoring | Jev Vision Index 85.1 (5th of 14); VQAv2 yes/no 86.5 (11th of 14); CountBench 93.5. Box for regions (1.14). [INFERENCE] no UI-quality benchmark exists; yes/no defects (overflow, clipped text, missing element) are plausible, taste is not. |

## 4. Validating a judge before it gates

1. Label 200-400 real cases per question (audited), balanced yes/no, include hard negatives from our own history (e.g. 61 re-reviewed commits). Vals recipe: https://www.vals.ai/blogs/independent-evaluation-of-jev
2. Split 30/70. Choose threshold on 30% to meet an error budget; freeze; read realized error on 70%. Six of twelve systems exceeded budget.
3. Use class-balanced accuracy and per-class recall; report ECE. Jev answered "Yes" to 33/33 on one LegalBench task: constant answers hide behind accuracy.
4. Three bands: yes >= hi, no <= lo, between = abstain, send to Opus. Start 0.7/0.3 (vendor), tighten by cost of a miss. Asymmetric: a false "skip review" costs more than a false "review".
5. Pin model ID. Re-run label set on every version bump and monthly. Log probability + final outcome (Opus/human verdict) for drift.
6. Shadow mode first: judge runs, Opus still decides; compare disagreement before it blocks anything.
7. No rationale from Jev: keep Opus for explanation, not for the gate.
8. Track the abstain rate; if above ~30%, the judge saves little (LegalBench: deferred 64%).

## jev use cases for our flow

| Decision point | Atomic questions | Gate rule (thresholds, abstain to Opus) | Evidence | Risk |
|---|---|---|---|---|
| Skip re-review after fix commit | (a) Does the diff touch files named in any open finding? (b) Does it change logic, not only comments/format/tests? (c) Is each prior blocker addressed? | Skip only if all three: a<=0.2, b<=0.2, c>=0.9. Any value in the 0.3-0.7 band: Opus review. Never skip the first review. | Checklist decomposition (CheckEval, TICK); band routing (TypeSafe docs). No code-review precedent. | A false skip ships a bug. Mitigate: asymmetric thresholds, shadow run, sample 10% audits. |
| Finding triage: stale / duplicate / nit / blocker | Choice: stale, duplicate, nit, blocker, unsure. Noul: still present at HEAD? same as finding X? | Act (close) only if p >= 0.9 on stale or duplicate. Never auto-demote a blocker; blocker or unsure goes to Opus. | Claim-verification Choice 0.975 (Vals); NLI-style entailment was weakest. | Closing a valid finding. Duplicates need cross-text entailment: validate hardest. |
| Task sizing S/M/L | Choice S/M/L from task text + file list; Noul: touches money/auth/migration? | Route on p >= 0.7; money/auth Noul >= 0.3 forces Opus plan and security reviewer. | RouteLLM, FrugalGPT. Intent Choice scores moderate (Banking77 78.5). | Mis-sized budget; low cost of error except the security flag. |
| Prompt intent (question vs edit vs review) | Choice with `other` plus companion Noul "needs a plan?" | p >= 0.7 act; below, Opus handles it. | MASSIVE intent, banking routing doc. | Intent confused with consent (0.99 on "go ahead I guess"). Never gate destructive actions on it. |
| Escalate to human | Noul: money/legal/irreversible? Noul: spec conflict or contradictory instruction? | Escalate if p >= 0.3 (recall-first); otherwise continue. | Fraud-routing cookbook uses 0.3 for recall. | Alert fatigue. Measure the escalation rate. |
| Hook-block pre-check (cut 466 guard blocks) | Noul per rule: would this call violate rule R? | Block only if p >= 0.9; 0.3-0.9 warn and let it run. | Guardrails cookbook; Llama Guard taxonomy classifier. | Rule drift; false blocks cost a retry turn each. Prefer deterministic checks where they exist. |
| UI screenshot check | Noul: text clipped? element overlaps? empty state shown? Box: where? | Fail on p >= 0.7, pass on <= 0.2, else interface-reviewer. | Vision Index 85.1, VQAv2 yes/no 86.5. | No UI benchmark; visual taste not judgeable; use only for defects. |

Sources dated 2026 are vendor-adjacent (MLflow, Vals, System One Bench are third parties; launch post and docs are vendor). Read 2026-12-13.
