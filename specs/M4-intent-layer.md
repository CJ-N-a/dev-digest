# M4 — Intent Layer

## Goal
Before the main review, a separate cheap (flash-class) model call works out *why* the PR exists and what it is meant to change. The result `Intent { summary, in_scope[], out_of_scope[] }` is stored per PR, shown as an Intent card on the PR page before the review results, and injected into the reviewer prompt so that comments outside the PR's scope are filtered out — except a serious out-of-scope problem, which still leaves one signal.

Design reference: the PR Overview screenshot (INTENT card: quoted summary, IN SCOPE / OUT OF SCOPE columns; RISK AREAS and BLAST RADIUS are out of scope here).

## Already in the codebase (extend, don't rebuild)
- Contract `Intent { intent, in_scope, out_of_scope }` — `server/src/vendor/shared/contracts/brief.ts`; `PrIntentRecord` in `contracts/review-api.ts` (client has a vendored copy).
- Table `pr_intent` (pk `pr_id`, `intent`, `in_scope`, `out_of_scope`) — `server/src/db/schema/reviews.ts`; `upsertIntent` / `getIntent` in `modules/reviews/repository/pull.repo.ts`.
- Feature model `review_intent` in `FEATURE_MODELS` (`contracts/platform.ts`), default `openai/gpt-4.1` — not cheap.
- reviewer-core `prompt.ts` already says intent/scope may never downgrade a real finding (anti-prompt-injection rule). That rule stays.
- run-executor / run-logger comments mention "diff + intent pre-work" — the wiring is to be verified by the plan.

## Scope
1. **Intent sources (code, no model).**
   - PR title + description (body).
   - Linked issue / ticket: GitHub issue references (`#123`, `owner/repo#123`, `Fixes/Closes …`, issue URLs) fetched through the existing GitHub adapter.
   - Plan / spec links in the description: files in the same repo (`specs/…`, `docs/…`, `*.md` blob URLs or relative paths) read from the repo at the PR head.
   - Changed file list with hunk headers only (`@@ -a,b +c,d @@ <context>`). **Never the change bodies.**
   - Each source is recorded with `kind`, `ref`, `status: ok | unavailable | skipped`, and size. An unavailable link is never replaced by a guess: it is listed as missing context.
2. **Classifier call.** One structured call (schemaName `IntentClassification`) through OpenRouter with the `review_intent` feature model. Default switches to a flash-class OpenRouter model. Output: `summary`, `in_scope[]`, `out_of_scope[]`, `confidence: 'high' | 'medium' | 'low'`, `missing_context[]`.
   - Empty description and no linked docs → intent from title + file names + hunk headers, `confidence` at most `low`.
   - A declared but unreachable ticket/spec → `missing_context` names it; confidence capped at `medium`.
3. **Storage.** One intent per PR (`pr_intent`, upsert). Stored with sources, confidence, missing context, model, `head_sha` it was derived from and `created_at`. If the PR head moved since, the card shows "PR updated — re-derive" and the user can re-run. A review run with no stored intent derives it first; with a stale one it uses the stored intent (no silent re-derive).
4. **Injection into review.** reviewer-core `assemblePrompt` gets a structured `## PR intent` block (summary, in scope, out of scope, confidence). Prompt rule: do not comment on things outside the scope, **except** a CRITICAL issue (security, data loss, crash) in touched code, which is reported once and tagged out-of-scope. Post-filter in code: findings marked out-of-scope keep at most one, CRITICAL only; the rest are dropped and counted in the trace.
5. **UI.** Intent card on the PR Overview, above the review results: summary, in/out of scope lists, confidence badge, sources list (ok / unavailable), missing-context warning, stale banner, buttons "Derive intent" / "Re-derive".
6. **Settings.** The existing Settings → Models page lists `review_intent` separately from the review model; the user picks the cheap model there.
7. **Observability.** Each classifier call logs: prompt parts (name + char count + token estimate each), model id + provider, total token estimate, actual usage/cost if returned, source list with statuses, duration. Logs and traces contain no API keys, auth headers, or diff bodies; descriptions/specs are logged as size + hash, not full text. The classifier is a separate LLM call from the main review in the run log.

### Out of scope
- Risk areas, blast radius, prior PRs (other cards on the screenshot).
- Jira / Linear / Notion tickets behind auth (recorded as `unavailable` unless a public URL works) — see Open questions.
- Auto re-derive on webhook / polling.
- Editing the intent by hand.

## Contract (shape; exact Zod in the plan)
```ts
IntentConfidence = z.enum(['high','medium','low'])
IntentSource     = { kind: 'title'|'description'|'issue'|'spec'|'files', ref: string|null,
                     status: 'ok'|'unavailable'|'skipped', chars: int, note: string|null }
Intent           = { summary, in_scope: string[], out_of_scope: string[] }   // `intent` → `summary`
PrIntentRecord   = Intent & { pr_id, confidence, missing_context: string[], sources: IntentSource[],
                     model: string, head_sha: string|null, created_at: string, stale: boolean }
```
API (workspace-scoped): `GET /pulls/:id/intent` → `PrIntentRecord | null`; `POST /pulls/:id/intent` → derive/re-derive, returns `PrIntentRecord`.

## Acceptance criteria
1. The Intent card describes the PR's goal correctly for a PR with a description and for one with an empty description (low confidence shown).
2. The classifier runs on the `review_intent` model, separate from the review model; the run log shows two distinct LLM calls: intent classifier and main review.
3. The classifier request contains file names and hunk headers but no diff line bodies (asserted by a unit test on the prompt builder).
4. A plan/spec linked in the PR description is fetched and appears in the sources and in the derived scope; a broken link shows as `unavailable` + missing context, not as invented content.
5. The reviewer prompt contains the `## PR intent` block; out-of-scope findings are dropped except at most one CRITICAL.
6. "Re-derive" after the PR head changes replaces the stored intent.
7. The log shows prompt composition (parts, sizes, token estimates, model, sources) with no secrets and no diff bodies.
8. Read-only agents (planner, architecture-reviewer, plan-verifier, researcher) cannot modify files (guard hooks already exist; verified during the demo).

## Open questions
1. Rename `Intent.intent` → `summary` (contract + DB column) vs. keep `intent` and only call it "summary" in UI. Spec assumes rename.
2. Default cheap model for `review_intent`: proposed `google/gemini-2.5-flash-lite` (0.10 / 0.40 $ per 1M tokens; supports `structured_outputs` on OpenRouter, checked live 2026-12-02). Alternative: `openai/gpt-4.1-nano`. Send `provider.require_parameters: true` and re-parse the result with Zod: providers enforce `strict` differently.
3. Non-GitHub ticket URLs. Proposed for now: record them as `unavailable` with a note. GitHub issues and same-repo spec files are read through the GitHub API, so no URL is fetched. A general fetcher would need the OWASP SSRF steps (host allowlist, DNS pinning, blocking private IPs, manual redirects, 5 s timeout, 256 KB cap) and is left for later.
4. Token estimate: `ceil(chars / 3.5)`. Real usage comes from the API response when the provider returns it.
