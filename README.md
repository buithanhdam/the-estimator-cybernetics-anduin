# The Estimator — intake scoping for document digitization

> Submission for the **Anduin Cybernetics "Digi AI hiring"** exercise — challenge: **The Estimator** (AI Business Operations Associate).
> Author: Bui Thanh Dam · Live app: *(URL added after deploy)*

## The problem

> *"Before a team can commit to a client, someone has to read what the client sent and work out what's actually being asked, what's missing, and how much effort it will take. That read is slow, and may vary depending on whoever happens to do it. Estimates are often gut feel, and nobody checks them against how long the work really took, so they never get better."*

The prompt contains three distinct pains, and the tool addresses all three:

| Pain | Consequence | Module that fixes it |
|---|---|---|
| "That read is **slow**" | Hours of senior time per intake | **Intake Triage** — AI reads the client email, extracts a structured scope |
| "May vary depending on **whoever** happens to do it" | Inconsistent scope and quotes | **Structured Estimate** — transparent deterministic rubric, not gut feel |
| "Nobody checks them against how long the work really took, so they **never get better**" | Estimates never improve | **Learning Loop** — actuals are logged and calibration factors are learned |

**Domain assumption:** Anduin's Digitization Service converts fund documents (subscription agreements, LPAs, side letters, capital call notices, AML/KYC forms) from PDFs into digital workflows, so "incoming work" is modeled as a client email describing a batch of fund documents to digitize. The design is generic enough to re-target any document-processing intake.

## What I built

A TypeScript app (Vite + React) served by a thin Express wrapper, with four working modules:

1. **Intake Triage** — paste a client email; an LLM (GLM via Z.AI, OpenAI-compatible API) extracts documents (type, page/field counts, complexity tier, special features), deliverables, a **missing-information checklist** (questions to send back to the client, with why each matters), assumptions and risks. The scope is fully editable before estimating. A heuristic fallback parser keeps the app working if the LLM is unavailable.
2. **Structured Estimate** — a transparent rubric converts the scope into hours with a per-line breakdown ("why this number"), a confidence level, and versioned estimates with a calibration-factor snapshot.
3. **Learning Loop** — when a job completes, actual hours are logged per document. The app learns a **calibration factor per document type** with an exponentially-weighted walk-forward update (no future data leaks into past estimates) and applies it to every new estimate.
4. **Dashboard & Analytics** — request queue, weekly MAPE (naive vs calibrated), estimated-vs-actual scatter against the "perfect estimate" line, current calibration factors, and the measured outcome.

## How estimates stay consistent — the rubric

```
hours(doc) = [ base(type) + pages × per_page(type) + fields × per_field(type) ]
             × tier_multiplier(simple | standard | complex | very_complex)
             + feature_addons(tables, conditional_logic, multi_jurisdiction,
                              wet_signature, calculations, non_english)
             × calibration_factor(type)
```

| doc_type | base | /page | /field |
|---|---|---|---|
| subscription_agreement | 2.0 | 0.08 | 0.05 |
| lpa | 3.0 | 0.06 | 0.03 |
| side_letter | 1.0 | 0.10 | 0.06 |
| capital_call_notice | 0.5 | 0.08 | 0.04 |
| aml_kyc_form | 0.8 | 0.05 | 0.03 |
| other | 1.0 | 0.06 | 0.04 |

Tier multipliers: simple 0.7 · standard 1.0 · complex 1.5 · very_complex 2.2. Feature addons: tables 0.5 · conditional_logic 0.8 · multi_jurisdiction 0.6 · wet_signature 0.4 · calculations 0.5 · non_english 0.7.

**Worked example:** a standard subscription agreement with 20 pages and 80 fields → `2.0 + 20×0.08 + 80×0.05 = 7.6h`. The rubric is pure TypeScript (`src/lib/rubric.ts`) — identical inputs always produce identical estimates (unit-tested), and every line shows its breakdown so the number is auditable.

**Design decision:** the LLM is used only where it beats rules — reading unstructured client prose. The final number comes from the deterministic rubric, because "consistent regardless of who does it" cannot depend on LLM variance.

## How it becomes more accurate over time — the learning loop

For every completed job, the ratio of actual hours to naive hours per document type updates an exponentially-weighted moving average (α = 0.35):

```
factor[type] ← (1 − α) × factor[type] + α × (actual / naive)
```

- **Walk-forward, no lookahead:** estimates made in week *w* only use factors learned from work completed before week *w*.
- **Measured on the seeded 10-week history (48 completed requests):**

| Metric | Naive | Calibrated |
|---|---|---|
| Overall MAPE | **16.5%** | **7.2%** |
| Week 0 (no history yet) | 16.7% | 16.7% |
| Weeks 2–8 | 12–21% | 3.5–6.6% |

- Learned factors land close to the "true" difficulty of each document type (e.g. subscription_agreement learned ×1.36, lpa ×1.36, capital_call_notice ×0.88) — the tool demonstrably gets better as actuals come in.

## Where AI is used — and where it isn't

- **Used:** reading unstructured client emails into a validated JSON scope (`src/lib/llm.ts`, strict-schema prompt, enum validation in `src/lib/scope.ts`).
- **Not used:** producing the estimate itself (deterministic rubric), which is what makes scoping consistent.
- **Resilience:** if the LLM call fails or no key is configured, `src/lib/fallbackParse.ts` parses the email heuristically and the UI shows which parser ran. No agent frameworks or multi-model orchestration — a tool for daily ops must not fail in front of its users.
- Model note: GLM 5.3 Flash always "thinks"; the app passes `reasoning_effort: 'low'` for latency and allows a 120s timeout.

## Stack

| Layer | Choice |
|---|---|
| App | Vite + React 19 + TypeScript + Tailwind CSS 4 + Recharts |
| Logic | Pure TS modules: `lib/rubric.ts`, `lib/calibration.ts`, `lib/analytics.ts` (unit-tested with Vitest) |
| DB | Neon Postgres (schema `estimator_aduin`) — SQL runs server-side via `@neondatabase/serverless` |
| LLM | Z.AI GLM `glm-5.3-flash` (OpenAI-compatible chat completions), called server-side |
| Auth | Access-key gate on every `/api/*` route (IP block + rate limiting included) |
| Runtime | One Express process serves the built SPA and the API — AI Studio / Render / any Node host |

## Data model

`requests` → `documents`, `missing_items`, `estimates` (versioned, with factor snapshot and line-item breakdowns), `actuals` (per-document hours). Status flow: `new → scoped → estimated → in_progress → completed`.

## Run locally

```bash
cp .env.example .env        # set ACCESS_KEY + DATABASE_URL + LLM_API_KEY (all server-side)
npm install
npx tsx scripts/apply-schema.ts   # create schema estimator_aduin (also runnable via Neon SQL editor)
npm run seed                        # 10 weeks of synthetic history with actuals
npm run dev                         # Express on http://localhost:3000 — serves the SPA and the API
```

Tests: `npm test` (19 unit tests) · Typecheck: `npm run typecheck` · Build: `npm run build`.

## Live walkthrough (≈5 minutes)

0. **Unlock** — enter the workspace access key once (AccessGate); the browser stores it and sends it with every API call. Credentials never reach the client bundle.
1. **Dashboard** — open requests, naive vs calibrated error cards, accuracy trend.
2. **New intake** — load the sample email, *Parse scope* (AI badge), review/edit the extracted scope and missing-info questions, save.
3. **Request detail** — *Generate estimate* with the calibration toggle off and on to see naive vs learned hours and the per-line rubric breakdown.
4. **Missing info** — *Copy questions as email*; this is how the tool closes the "what's missing" gap.
5. **Complete a job** — log actual hours (prefilled from the estimate), see the estimate-vs-actual delta.
6. **Analytics** — weekly MAPE (naive vs calibrated), scatter, learned factors table. This is the "never get better" pain, solved.

## Assumptions & limitations

- Demo data is **synthetic** (no access to real Anduin data); intake accepts pasted text, not raw PDFs (OCR is out of scope for this exercise).
- Access is a **shared workspace key**, not per-user accounts; the LLM key and DB URL live **server-side only** — the browser never sees them. (v1 shipped as a pure SPA and documented the key-in-bundle trade-off; the Express wrapper now closes it.)

## What I would build next

- Real PDF upload + OCR → auto page/field counts, raising estimate confidence.
- Org-specific rubric profiles and outlier handling in the calibration loop.
- Multi-user auth, approval flow, and notifications for blocking missing-info items.
