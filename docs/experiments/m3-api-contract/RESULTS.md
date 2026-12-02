# M3 — API Contract Reviewer: without skills vs with skills

**PR:** [CJ-N-a/dev-digest#4](https://github.com/CJ-N-a/dev-digest/pull/4) (branch `exp/api-contract-break`, not to be merged).
Intentional breaking changes:
- `GET /skills/:id/stats` → `GET /skills/:id/statistics` (route renamed, no alias);
- `SkillSummary.pull_rate` → `pull_frequency` (response field renamed on the server only);
- legacy `POST /agents/:id/skills` removed.

**Agent:** the seeded "API Contract Reviewer" (`openrouter/deepseek/deepseek-v4-flash`), reworked in the UI. Its seeded skills were unlinked. Run 1 had no skills; run 2 had the 4 new skills linked (`docs/skills-import/`). `deprecation-policy` came in through **Import** (source `imported_url`).

| | Without skills | With 4 skills |
|---|---|---|
| Run | `b8677680` | `41a3e649` |
| Verdict / score | request_changes / 20 | request_changes / 15 |
| Findings | 3 × CRITICAL | 3 × CRITICAL + 1 × WARNING |
| Skills block in the prompt | — | breaking-change v1, response-schema v1, semver-discipline v1, deprecation-policy v1 · **+1296 tokens** |
| Tokens in → out | 4977 → 763 | 6311 → 1199 |
| Cost | $0.00059 | $0.00078 |

**Findings without skills**
- CRITICAL: Removed legacy POST /agents/:id/skills endpoint
- CRITICAL: Response field renamed from pull_rate to pull_frequency in SkillSummary
- CRITICAL: Route path changed from /skills/:id/stats to /skills/:id/statistics

**Findings with skills**
- CRITICAL: Route renamed **without deprecated alias**: GET /skills/:id/stats → /skills/:id/statistics
- CRITICAL: Response field renamed **without keeping old field**: pull_rate → pull_frequency
- CRITICAL: Route removed **without deprecation**: POST /agents/:id/skills
- WARNING: **Breaking changes without a major version bump or changelog entry** (new, from `semver-discipline`)

## Conclusion
- The seeded agent prompt is already API-focused, so the obvious breaks (renamed or removed route, renamed field) are caught **with or without** skills. This is unlike the course example, where the run without skills missed the removed routes.
- The skills change **what the review asks for**. Each CRITICAL now names the missing migration step (alias, keeping the old field, deprecation) from `deprecation-policy` / `response-schema`. `semver-discipline` adds a finding the base prompt never produces: no major bump or changelog.
- Cost of the skills: +1296 prompt tokens (~+27% input), about +$0.0002 per run.
