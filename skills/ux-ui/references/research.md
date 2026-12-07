# Part 2: Understand the user and define the problem

Order: understand (stakeholders, users, competitors) → synthesize → define the problem → pick a focus.

- Propose no feature until the problem statement exists.
- Trace every persona, need and statement to an observation, quote or data point.
- No research available: mark each unsupported claim as an assumption.

## 2A. Understand

### Stakeholder interviews
Goal: vision, business goals and constraints, before talking to users.

Plan: what to learn → stakeholders (product, business, engineering, support) → format → questions → 30–45 minutes each → notes → synthesis. Run them live; email questions only as a fallback.

Question bank:
- **Vision:** What problem does this solve? What does success look like? How will it evolve?
- **Users:** Who are the main users? What challenges do they face today? Which behaviors or needs matter?
- **Business:** Main launch goals? How is success measured? Which metrics?
- **Technical:** Limits? Systems to integrate with? Features essential for release one?
- **Follow-ups:** "Can you tell me more about that?" "Why is that important?"

Conduct: give context, ask open questions, listen more than you talk, follow leads, clarify, close clearly.

Output per interview: key quotes, priorities and concerns, constraints and expectations. Across interviews: summarize under business goals, user insights, risks and constraints; mark where stakeholders agree or conflict.

### Research plan
1. **Goal:** what we still do not understand about users, which assumptions need validation, which decisions this informs.
2. **Research questions:** a short list derived from the goal.
3. **Method**, by what you need to learn:
   - Existing sources first: analytics, support tickets, chat logs, app store reviews, feedback forms, published studies.
   - Interviews: motivations, the "why", early discovery.
   - Surveys: size patterns already found. Short, clear, neutral; mostly closed questions (choice, rating, ranking) plus a few open ones.
   - Focus groups: reactions to a concept early on; 5–8 participants; watch for dominant voices. Never for finding usability problems.
   - Field study / contextual inquiry: real behavior in the real setting; keep it natural.
   - Usability testing: can people use it (`testing.md` 3G).
   - Analytics: behavior at scale, drop-off points.
   - Combine: qualitative to find patterns, quantitative to measure them.
4. **Participants:** criteria matching the real target user; screener survey; sources: existing users, email lists, communities, forums, recruitment platforms; offer an incentive (payment, gift card, discount, free access).
5. **Materials:** discussion guide, task scenarios or prototype, note template, consent form. Run one pilot session first.
6. **During and after:** stay neutral ("Tell me more about that"), never agree or suggest an answer. Summarize each session right after and adjust later questions. A frustration from five or six people is a signal; one strong opinion is not.

### Interview questions
- Open, neutral, about past behavior: "How do you usually prepare for sleep?", not "Do you struggle with sleep?"
- Ask what they did, not what they would do: "What did you do the last time you tried to fall asleep?"
- No leading questions.
- Leave silence for the participant to think.

### Mistakes to check for
Starting without goals; leading questions; talking more than listening; recruiting non-target users; trusting what people say over what they do; treating one comment as a major insight; collecting data and never synthesizing it.

### Competitive analysis
1. **Goal:** what to learn (onboarding, navigation, common features, gaps).
2. **Pick 3–5 products:** direct competitors, market leaders, and at least one indirect alternative (different product, same need).
3. **Use each for real:** install, sign up, run the main flow.
4. **Analyze:** core features; onboarding (length, personalization, clarity); navigation and information structure; key flows and step counts; visual design and tone; pricing and what is locked; reviews (loved features, frustrations, requests).
5. **Organize:** feature matrix (features as rows, competitors as columns); a SWOT per competitor for the main ones.
6. **Conclude with patterns:** what nearly every product has, where users struggle, repeated approaches, the opening for this product.

Default scope: product walkthrough, review mining, short SWOT. Explain why a pattern works before borrowing it; keep the report short.

## 2B. Synthesize

Flow: **data → patterns → insights**. An observation is what happened; an insight explains why and what it means for design. Example: "users listen to podcasts before bed" → "many rely on audio at night" → "users prefer passive, low-effort ways to relax". Rank by frequency, intensity and impact.

### Affinity mapping
1. One item per note, quote or observation.
2. Cluster by what items mean about the user, not by topic; move items until groups hold.
3. Label each cluster in the user's words ("Want calm and simple guidance").
4. Rank clusters by frequency and severity.

### Empathy map
One user type, four quadrants: **Says** (quotes), **Thinks** (unspoken), **Does** (observed behavior), **Feels** (frustrations, fears, motivations, desires). List the tensions between quadrants (says "fine", acts confused): those are insights.

### Persona
One primary persona from research only: name, age, job, short background; a representative quote; goals; pain points; behaviors (actual habits); needs from a solution. Test every decision with "Would this help this person?"

### Journey map
About 5 stages in time order, from before the task to after it:

| | Stage 1 | Stage 2 | … |
|---|---|---|---|
| Actions | | | |
| Thoughts | | | |
| Feelings | | | |
| Pain points | | | |
| Opportunities | | | |

Steps: scope → stages → actions → thoughts and feelings → pain points → opportunities. Focus on the highest-friction moments and repeated patterns.

## 2C. Define

### Needs and Jobs-to-be-Done
Behavior = what the user does; feature = what a product offers; need = why they do it. Design for the need.

Chain: **Observation → Why → Insight → Need → Job**
- A strong need is human, clear, actionable and names no feature. Weak: "needs relaxing videos". Strong: "needs a simple way to relax their mind before sleep without effort".
- Where the journey map shows anxiety, frustration or overload, find the need.
- A job is "Help me …" in a specific moment, tied to no solution ("Help me stop my racing thoughts at night").
- Rank needs and jobs by frequency, severity if unmet, and product fit; check against persona and journey.

### Problem statement
> **[User] needs a way to [need/job] because [insight/emotion].**

Who, what, why (consequence if unsolved). One core problem per statement, no product named ("we need a sleep app" fails). Draft several, rank by frequency, severity and fit, keep the top ones.

### 5 Whys
Shallow problem: ask "why?" until the root cause appears (about five times).

### How Might We
Turn each problem statement into "How might we …?": keep the core need, drop constraints, allow several solutions. Too broad: "improve sleep". Too narrow: "add a meditation button". Group into 2–4 opportunity areas.

### Prioritize
Rank needs, pain points and HMW opportunities, not features:

| | Low effort | High effort |
|---|---|---|
| **High impact** | Do first | Plan next |
| **Low impact** | Nice to have | Avoid |

Impact = value to the user; effort = time, complexity, resources. End with one focus sentence: "We are focusing on helping [user] [outcome]."
