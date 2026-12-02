# M3 — Conventions Extractor

## Goal
Find a repo's unwritten house rules (naming, error handling, module layout) and turn the ones the user approves into a skill. The user starts an extraction on a repo. The code picks the files, one cheap model call proposes candidates, and the code drops every candidate whose evidence it can't find. The user accepts, rejects or edits each candidate, then builds a `repo-conventions` skill (`type='convention'`, `source='extracted'`) from the accepted ones. Rejected candidates never go into the skill.

Design reference: the homework screenshots (empty state, candidate cards, Accepted/Rejected, "Create skill from conventions" modal, Skills page, agent Skills tab, trace "Skills (dynamic)").

## Scope
1. Server module `server/src/modules/conventions/` (`routes.ts → service.ts → repository.ts`, plus `helpers.ts` and `constants.ts`). It is registered in `src/modules/index.ts`.
2. **Sampling (code, no model).** Configs + the top 12 files from `repoIntel.getConventionSamples(repoId, 12)`.
3. **One structured call** per run, using the `conventions` feature model from Settings.
4. **Evidence check (code).** The file must exist and contain the snippet. A candidate that fails is dropped before any DB write.
5. **Page** `/repos/[repoId]/conventions` (empty state, header with counter / Re-scan / Create skill, candidate cards).
6. **"Create skill from conventions" modal.** It opens with a draft built from the accepted candidates. Name, Description, Enabled and the markdown body can be edited. Cancel / Create skill.
7. The skill is linked through the existing agent Skills tab (M2). The trace already renders "Skills (dynamic) ~N tok", so nothing new is needed there.

### Out of scope
- Background jobs or SSE progress. The extract request is synchronous with a spinner on Re-scan.
- Editing the evidence (path/snippet/category). Only the rule text can be edited.
- Stretch tasks (URL import, plugin, better sampling).
- From the older mock: "Deselect all", the copy-snippet icon and the colored confidence bars are nice-to-have and not required.

## Data model (one migration through `pnpm db:generate`)
**`conventions`**: the table already exists. Additive columns:

| Column | Type | Why |
|---|---|---|
| `status` | `text enum('pending','accepted','rejected') not null default 'pending'` | The UI has three states (no badge / Accepted / Rejected). `accepted boolean` alone can't tell "rejected" from "not decided yet". |
| `category` | `text` nullable | The grey tag on the card ("ui components", "error handling", "api layer"). It is also the `##` heading in the skill body. |
| `evidence_line_start`, `evidence_line_end` | `int` nullable | `path:33-36` on the card and the GitHub link. The code computes them during the evidence check. |
| `created_at` | `timestamptz default now()` | Order of the list. |
| index `(workspace_id, repo_id)` | | List query. |

`accepted` stays and is always written as `status === 'accepted'`, so the existing `ConventionCandidate` contract keeps working.

**New `convention_scans`** (`id`, `workspace_id`, `repo_id → repos cascade`, `created_at`, `status enum('done','failed')`, `sample_files int`, `proposed int`, `dropped int`, `error text`). It drives the header "Detected from 12 sample files · last scan 19m ago", the empty state (no scan yet) and a failed-scan banner that survives a reload. It is a small extra table, see Open questions.

## Contract (`server/src/vendor/shared/contracts/conventions.ts`, new file; then mirror to the client)
`ConventionCandidate` in `knowledge.ts` is reused, not reshaped.
```ts
ConventionStatus   = z.enum(['pending','accepted','rejected'])
ConventionItem     = ConventionCandidate.extend({
                       status: ConventionStatus, category: string.nullable(),
                       evidence_line_start: int.nullable(), evidence_line_end: int.nullable(),
                       evidence_url: string.url().nullable() })      // built by the server
ConventionScan     = { at: string, status: 'done'|'failed', sample_files: int,
                       proposed: int, dropped: int, error: string|null }
ConventionList     = { items: ConventionItem[], last_scan: ConventionScan|null }
ConventionPatch    = { rule?: string(1..500), status?: ConventionStatus }
// LLM output schema (schemaName 'ConventionExtraction', the name already mentioned in mocks.ts):
ConventionExtraction = { candidates: { rule, category (1–3 words, lowercase), evidence_path,
                                       evidence_snippet, confidence: number(0..1) }[] (max 20) }
ConventionSkillDraft  = { name, description, body, enabled: false, convention_ids: uuid[] }
ConventionSkillCreate = SkillInput.pick({ name, description, body, enabled })
                        & { convention_ids: uuid[] (min 1) }
```

## API (workspace-scoped; repo ownership is checked first, see server INSIGHTS about repo-intel)
| Method | Path | What it does |
|---|---|---|
| GET | `/repos/:id/conventions` | `ConventionList` (`last_scan: null` = never run → empty state) |
| POST | `/repos/:id/conventions/extract` | Sample → one LLM call → verify → dedupe → write items + scan → `ConventionList` (counts live in `last_scan`). Repo not cloned or not indexed → 409 `repo_not_indexed`. LLM error → a `failed` scan is written + 502 `extraction_failed`. |
| PATCH | `/repos/:id/conventions/:cid` | `ConventionPatch` → `ConventionItem` |
| POST | `/repos/:id/conventions/skill-draft` | `{ convention_ids? }` (default: all accepted) → `ConventionSkillDraft`; **writes nothing** |
| POST | `/repos/:id/conventions/skill` | `ConventionSkillCreate` → `Skill`. Every id must be `accepted` in this repo, otherwise 422 `convention_not_accepted`. Created through the skills module's `CreateSkill` with `source='extracted'`, `type='convention'`, `evidence_files` = distinct evidence paths. Name taken → 409 `skill_name_taken` (existing error). |

## Extraction pipeline (`service.ts`)
1. `repo = repos.get(ws, id)`, which needs `clonePath`. `paths = repoIntel.getConventionSamples(id, 12)`. Empty → `repo_not_indexed`.
2. Configs: whatever exists among `eslint.config.*`, `.eslintrc*`, `tsconfig.json`, `.prettierrc*`, `prettier.config.*`, `.editorconfig`. Everything is read with `readContainedFile`, which guards against symlink escape. Caps: 8 KB per config, 12 KB per source file, ~100 KB in total (`constants.ts`).
3. Prompt (`helpers.buildExtractionPrompt`): a system message ("propose house rules specific to THIS repo, each with a category and a verbatim snippet ≤ 10 lines from ONE of the given files; no generic advice") + files as `### path\n```…````. Model = `getFeatureModelOverride(ws,'conventions') ?? defaultFeatureModel('conventions')`. **Exactly one** `completeStructured` call.
4. Verify (`helpers.verifyEvidence`, pure). `evidence_path` must be in the sampled set (configs + 12 files). The file content must contain the snippet after whitespace normalization (trim lines, collapse blank lines). From the match, compute `line_start/end`. A miss means the candidate is dropped and counted in `dropped`.
5. Re-scan dedupe. Normalize the rule (lowercase, collapse spaces, strip punctuation). Drop new candidates whose normalized rule equals an existing **accepted or rejected** one. Delete the old **pending** rows, insert the new ones and write the scan row, all in **one transaction**.
6. `evidence_url = https://github.com/{full_name}/blob/{default_branch}/{path}#L{s}-L{e}`.

## Skill draft (`helpers.buildSkillDraft`, pure, matches the modal screenshot)
- `name`: `repo-conventions` (if taken: `<repo-name>-conventions`).
- `description`: `N house conventions extracted from <owner/repo>`.
- `enabled`: `false`.
- `body`:
```md
# repo-conventions

House conventions detected in this repo. Flag changes that violate any rule below and cite the offending `file:line`.

## error handling
Errors from API calls are surfaced to users via toast using MESSAGES constants …
Detected in `client/src/context/AppContext/AppContext.jsx:25-25`.

## api layer
…
```
Each accepted item gets one section, in list order. The heading is `category` (or `convention N` when there is none). The snippet is not copied into the body, which keeps the skill small (~400 tokens in the trace screenshot).

## UI (client), following the screenshots
- Route `src/app/repos/[repoId]/conventions/page.tsx` (thin) → `_components/ConventionsView/` with `_components/ConventionsHeader/`, `_components/ConventionCard/`, `_components/CreateSkillModal/`, `_components/EmptyState/`.
- Hooks in `src/lib/hooks/conventions.ts`: `useConventions`, `useExtractConventions`, `useUpdateConvention`, `useConventionSkillDraft`, `useCreateConventionSkill` (export them from the barrel). Invalidate `conventions` on extract or patch. Invalidate `skills` on create.
- **Header:** "Conventions in **owner/repo**" (repo name in mono). Subtitle: before the first scan, `page.subtitle`; after it, "Detected from N sample files · last scan 19m ago". On the right: "X of Y accepted", **Re-scan** (spinner `Scanning…`) and **Create skill** (primary, disabled when X = 0).
- **Empty state** (`last_scan === null`): a checklist icon, "No conventions extracted yet", the body text and the **+ Run extraction** button.
- **Error state** (`last_scan.status === 'failed'` or the mutation failed): a banner `page.extractionFailed` + the server message. The list from earlier scans stays visible.
- **ConventionCard:**
  - top: the rule (bold) and, on the right, **Accept** / **Reject**;
  - under the rule: the grey `category` tag and a status badge (`✓ Accepted` green, `✕ Rejected` muted);
  - evidence block: header `path:s-e` (mono; a link to `evidence_url` in a new tab) + the snippet in a mono `pre`;
  - bottom: a confidence bar + "50% confidence".
  - Accepted: the card has a green border and the Accept button is filled blue. Rejected: the card is dimmed and the Reject button is red. Clicking the active button again → back to `pending`.
  - Edit: a ✎ icon next to the rule swaps it for a textarea with Save / Cancel → PATCH `rule`. It is not in the mock but is required by the homework.
- **CreateSkillModal** (title "Create skill from conventions", subtitle "Merged from N accepted conventions in owner/repo. Everything below is editable before you save."):
  1. **Name*** (mono; hint "A slug — lowercase letters, digits and dashes."; client validation with the `SkillInput` regex; 409 → error under the field);
  2. **Description***;
  3. **Enabled** toggle, off by default, hint "Off by default — review the merged body before it reaches an agent's prompt.";
  4. **Skill body (Markdown)**: a mono textarea (or `SkillBodyEditor` from the skills editor if it can be reused cleanly: `<name>.md`, `unsaved`, `N tokens`);
  5. footer: **Cancel** / **✦ Create skill**. On success: close, a toast with a link to `/skills/:id`, the counter stays as it is.
- Texts go in `messages/en/conventions.json`. Existing keys are reused. New ones: `page.detectedFrom`, `page.acceptedCount`, `page.createSkill`, `card.accept`, `card.reject`, `card.rejected`, `card.edit`, `card.save`, `card.cancel`, `card.confidencePct`, `modal.*`, `errors.repoNotIndexed`. The `card.acceptAsSkill` / `card.accepting` keys from the starter are left unused, because the design has a plain Accept.
- Sidebar: the starter had no Conventions item, only `activeKeyFor`. The implementation adds `{ key: 'conventions', href: '/repos/:repoId/conventions', gKey: 'c' }` to `src/vendor/ui/nav.ts` under SKILLS LAB.
- Demo note: because the skill is created with Enabled = off, turn it on (in the modal or on `/skills`) before the review, otherwise it won't reach the prompt.

## Tests
- Server unit: `verifyEvidence` (exact match, whitespace-normalized match, missing file, path not sampled, line numbers), `buildSkillDraft` (only the given ids, order, headings from category, enabled=false), rule dedupe normalization, prompt caps.
- Server `conventions.it.test.ts` with `MockLLMProvider({ structuredBySchema: { ConventionExtraction: … } })` on a fixture clone:
  - extract stores only the candidates with valid evidence, `calls.length === 1`, and a scan row with `sample_files`;
  - PATCH status/rule;
  - re-scan keeps accepted candidates and doesn't duplicate them;
  - an LLM failure → a `failed` scan + 502;
  - skill create → `source='extracted'`, `type='convention'`, `enabled=false`;
  - a rejected id → 422;
  - workspace scoping.
- Client (vitest + RTL): ConventionCard (accept / reject / toggle back / edit → correct PATCH, badges), header counter + disabled Create skill, empty and error states, CreateSkillModal (prefilled draft, edit, Cancel writes nothing, Create sends `convention_ids`, 409 under Name).
- `pnpm typecheck` + `pnpm test` in server and client. `pnpm arch:check` is green.

## Acceptance criteria (maps to homework P1/P2/P3)
1. Run extraction on a repo shows a list of candidates (P1).
2. Each candidate can be accepted or rejected, and the state survives a reload (P1).
3. The skill is built only from accepted candidates. Rejected ones are not in its body, and the server refuses their ids (P1).
4. The skill can be linked in the agent's Skills tab. A review runs with it, and the trace shows it in "Skills (dynamic)" (P1/P2).
5. Every card has a file:lines + snippet, and the link opens GitHub at those lines (P2).
6. Candidates without evidence are dropped by code. The model is called once per run, and the files are chosen by `getConventionSamples` (P2).
7. The rule and the skill's name/description/body can be edited before saving (P2).
8. The skill is stored with `convention` / `extracted`, and `/skills` shows the "Extracted" badge (P2).
9. Re-scan doesn't duplicate accepted candidates. Empty and error states are shown. Texts come from `conventions.json` (P3).
10. Several skills: an "Include in skill" checkbox on accepted cards picks a subset → "Create skill (N selected)" → `convention_ids`; with no selection every accepted convention goes in (P3).

## Implementation order
1. Contracts (server) → typecheck server + reviewer-core → mirror to the client.
2. Migration → repository → helpers (+ unit tests) → service → routes → it-test.
3. Client: hooks → page + header + empty state → card → modal → tests.
4. Manual run on a real repo (cheap model in Settings) → accept 2 / reject 1 → create the skill → enable it → link it to an agent → review → trace.
5. `/pr-self-review` → PR with description + video.

## Decisions
1. **`convention_scans` table: keep it.** The homework says no new table is needed *for conventions*. The scan table only stores the header metadata ("N sample files · last scan") and the failed state that survives a reload.
2. **The analyzed repo is our own DevDigest fork `CJ-N-a/dev-digest`.** It is already imported, and its clone `server/clones/CJ-N-a/dev-digest` is on `main`. The demo, the review and the experiment all run on it.
3. **GitHub link ref** = `repos.default_branch` of the analyzed repo (`main` of the fork). This is the branch DevDigest cloned and sampled, so the line numbers match it. Feature branches such as `home-work-02` are not in the clone until they are merged.
