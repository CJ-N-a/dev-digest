# Insights — client

Non-obvious findings for agents working in this package, written via the `engineering-insights` skill.
Entries are hints to verify, not rules: if the code disagrees, the code wins — add a `contradicted` comment.
Add only: new entries go last in their section; comments go as indented sub-bullets under the entry they refer to.
Format: `` - YYYY-MM-DD · <insight> — <why>. Evidence: `path` (`symbol`) `` — no line numbers.
Hygiene: monthly `/engineering-insights review` (logged under Review log); split into `INSIGHTS-<domain>.md` past ~100 entries.

## Patterns
- 2026-12-20 · The kit `Modal` neither moves focus into the dialog, closes on Escape nor restores focus: the caller must do it, otherwise a long text cannot be scrolled by keyboard. Evidence: `client/src/components/project-context/ContextTab/_components/ContextTabBody/ContextTabBody.tsx` (`previewRef`), `ContextTab.test.tsx` (NFR-8 test)

## Mistakes
- 2026-11-23 · The React warning "Updating a style property during rerender (borderColor) when a conflicting property is set (borderLeftColor)" in FindingsPanel tests comes from FindingCard, not the panel: `borderColor` is itself a 4-side shorthand, so the "all-longhand" fix in `s.card` still conflicts with `borderLeftColor`. It only fires when a card's `focused` flips on rerender (j/k, severity filter resets focusIdx); fix would be per-side colors (`borderTopColor`/`borderRightColor`/`borderBottomColor`) — old smoke tests never rerendered, so it looked new. Evidence: `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/styles.ts` (`s.card`)
- 2026-11-28 · A runtime (non-type) import from `@devdigest/shared` passed tsc and vitest but broke `next dev` with "Module not found: Can't resolve './contracts/findings.js'" — vendor/shared imports siblings as `./x.js`; fixed with `webpack.resolve.extensionAlias { '.js': ['.ts','.tsx','.js'] }` in next.config.mjs. Before M2 the client only imported types from shared, so it never surfaced; check a new page in the real dev server, not only tests. Evidence: `client/next.config.mjs` (`webpack`), `client/src/vendor/shared/index.ts`
- 2026-11-28 · Component tests for a new i18n namespace render raw keys (e.g. `conventions.modal.create`) and every getByRole/text query fails — `renderWithProviders` loads only the namespaces imported in it; add the new `messages/en/<ns>.json` there. Evidence: `client/src/test/render-with-providers.tsx` (`renderWithProviders`)
- 2026-12-20 · Do not use `--text-muted` for readable text, nor `--crit` / `--warn` as text colour on their tinted or white backgrounds: they measure 2.9-4.3:1, below 4.5:1; use `--text-secondary` or `--text-primary` and keep the colour in the background or border. Evidence: `client/src/vendor/ui/styles.css`, `client/src/components/project-context/DocumentBadges/DocumentBadges.tsx`

## Decisions

## Context
- 2026-11-23 · Import the `Severity` type from `@devdigest/shared` (CRITICAL/WARNING/SUGGESTION), not from `@devdigest/ui` — the UI kit exports its own `Severity` that also includes `INFO`, so UI-typed code would render/count a level the API never returns. `SEV[sev]` still accepts the shared type. Evidence: `client/src/vendor/ui/primitives/tokens.ts` (`Severity`, `SEV`), `client/src/vendor/shared/contracts/findings.ts` (`Severity`)
- 2026-11-28 · `@/*` → `src/*` is configured in `client/tsconfig.json`, yet 29 files still import via `../../../…` (up to 7 levels, e.g. `SettingsModels.tsx`) — use `@/lib/…` / `@/components/…` in new code; nearby relative imports are not the convention. Evidence: `client/tsconfig.json` (`paths`), `client/src/app/settings/[section]/_components/SettingsView/_components/SettingsModels/SettingsModels.tsx`
- 2026-11-28 · Running `next build` in `client/` while `pnpm dev` is up overwrites the shared `.next` and breaks the dev server; to check a production build without stopping dev, build from a scratch dir that symlinks everything in `client/` except `.next` (copy `next.config.mjs`) — that build passed and left the repo untouched. Evidence: `client/next.config.mjs`
- 2026-11-28 · Sidebar items come from `NAV` in the vendored UI kit, not from app-shell: `activeKeyFor` already knew `/conventions` but the starter had no nav item, so a new page needs an entry in `NAV` (href with `:repoId`, optional `gKey` + `SHORTCUTS` row). Evidence: `client/src/vendor/ui/nav.ts` (`NAV`), `client/src/components/app-shell/helpers.ts` (`activeKeyFor`)
- 2026-12-02 · `pnpm typecheck` in client can fail only with TS2306/TS2304 errors from `.next/types/validator.ts` (stale generated Next types, e.g. `LayoutProps` not found) while `src/` is clean — check that every error path starts with `.next/` before suspecting your change. Evidence: `client/.next/types/validator.ts`
- 2026-12-05 · `Button` from `@devdigest/ui` styles the `active` prop only for `kind="tertiary"`; `ghost` ignores it, so a segmented toggle built from ghost buttons shows no selected state — use `tertiary` inside a bordered wrapper. Evidence: `client/src/vendor/ui/primitives/Button.tsx` (`kinds`), `DiffTab/_components/DiffToolbar/DiffToolbar.tsx`
- 2026-12-12 · Never assert absence with `queryByRole("status")` in tests rendered via `renderWithProviders` — it mounts `ToastProvider`, whose live region always has `role="status"`, so the assertion always fails; assert on the banner text instead. Evidence: `client/src/test/render-with-providers.tsx` (`ToastProvider`), `BlastRadiusCard/BlastRadiusCard.test.tsx`
- 2026-12-25 · No `color-scheme` is set for the page, so native controls stay light in the dark theme (black calendar icon on a date field); set it per control in the global stylesheet for both themes. Evidence: `client/src/app/globals.css` (`input[type="date"]`)

## Open Questions

## Review log
