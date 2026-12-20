# DevDigest docs

Project documentation beyond the package READMEs, organised by reader need ([Diátaxis](https://diataxis.fr/start-here/)): explanation and reference for implemented features, architecture and decisions, and how-to recipes. Pages are written from the code, not from plans — anything not yet implemented is marked **Planned**. The `doc-writer` agent ([`.claude/agents/doc-writer.md`](../.claude/agents/doc-writer.md)) follows the map below.

## Section map

| Location | Diátaxis type | What goes there | State |
|---|---|---|---|
| `README.md` (root) | entry + tutorial (Quick start) | overview, architecture diagram, run; doc-writer only adds links | existing |
| `docs/README.md` | index | map of all docs, one line per page | existing |
| `docs/features/<spec-slug>.md` | explanation + reference | one page per implemented feature: purpose, user flow, Mermaid flow/sequence, API/contract summary (links to `server/README.md` API map, `@devdigest/shared` schema paths), UI entry points, limits, link to `specs/<spec>.md` | new, on first use |
| `docs/architecture/<topic>.md` | explanation | cross-package architecture: C4 level 1 (context) and 2 (containers) as Mermaid `flowchart`, runtime sequences; arc42 as a checklist (goals, context, building blocks, runtime, crosscutting, decisions, risks), not as mandatory headings | new, on first use |
| `docs/adr/NNNN-<kebab-title>.md` | explanation (decision record) | one decision with trade-offs, MADR 4.0 minimal (Context and Problem Statement, Considered Options, Decision Outcome, Consequences) + Nygard status; accepted ADRs are not rewritten — a new ADR supersedes | new, on first use |
| `docs/how-to/<task>.md` | how-to | goal-oriented recipes (e.g. run integration tests on Colima, add a reviewer agent) | new, on first use |
| `<package>/docs/<topic>.md` | reference | package-only deep dives (data model, module internals), per each package's `docs/README.md` | existing folders |
| `docs/agent-prompts/`, `docs/experiments/`, `docs/skills-import/`, `docs/improvement-plan-*.md` | — | read-only for doc-writer; link to them | existing |
| `docs/retro/ledger.md` | — | session retrospectives, written only by the `/retro` skill; read-only for doc-writer | existing |
| `specs/`, `specs/plans/`, `INSIGHTS*.md`, `AGENTS.md` | — | never documentation targets | existing |

## Pages

- [Agent prompts](agent-prompts/README.md) — canonical reviewer prompts and how to choose a model.
- [M2 skills experiment](experiments/m2-skills/README.md) — setup and [results](experiments/m2-skills/RESULTS.md).
- [M3 API contract experiment](experiments/m3-api-contract/RESULTS.md) — results.
- [Skills import fixtures](skills-import/README.md) — sample skills for the import flow.
- [Improvement plan 2026-11-28](improvement-plan-2026-11-28.md) — historical record.
- [Retro ledger](retro/ledger.md) — session retrospectives and improvement proposals.

Package-level docs: [server](../server/docs/README.md) · [client](../client/docs/README.md) · [reviewer-core](../reviewer-core/docs/README.md).
