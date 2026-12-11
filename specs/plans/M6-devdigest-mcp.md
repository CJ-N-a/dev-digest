# Plan: M6 — devdigest-mcp (локальний MCP-сервер)
**Spec:** specs/M6-devdigest-mcp.md · **Packages:** новий `mcp/` (pnpm), `server/` (один read-only роут + `vendor/shared` + guard порожнього diff в executor), reviewer-core (лише typecheck), корінь (`.mcp.json`, `AGENTS.md`, `README.md`, `TESTING.md`, `scripts/dev.sh`, `.github/workflows/mcp.yml`) · **Status:** draft

## Goal
Coding-агент (Claude Code або будь-який MCP-клієнт) рецензує PR через DevDigest без web UI. Для цього є stdio MCP-сервер `devdigest` у новому пакеті `mcp/` з п'ятьма інструментами: `list_agents`, `run_agent_on_pr`, `get_findings`, `get_conventions`, `get_blast_radius` (заглушка).
`run_agent_on_pr` робить усе сам: знаходить ids, синхронізує файли PR, запускає run, чекає обмежений час, повертає компактний `{verdict, findings[]}`. Якщо час вийшов, повертає `{run_id, status:"running"}` з підказкою викликати `get_findings`.
Сервер — тонкий HTTP-клієнт локального API (`http://127.0.0.1:3001`). Він не відкриває БД і не імпортує код сервера. На старті сесії він коштує лише назви інструментів і ≤ 4 рядки instructions.

## Out of scope
- Реалізація `get_blast_radius` (homework L04). Інструмент лише зареєстрований і завжди повертає `isError`.
- HTTP/Streamable transport, auth, віддалене використання. MCP Tasks / Resources / Prompts.
- Імпорт repo/PR, extract/accept conventions через MCP. Єдиний запис — запуск review.
- Скасування run через MCP (`POST /runs/:id/cancel`), пагінація findings (`offset`).
- Рефакторинг legacy-модуля `reviews` (strangler, лише точкове доповнення) і виправлення наявних не-tenancy роутів (`/runs/:id/trace`, `/runs/:id/cancel`).
- Сторінка `docs/features/…` (за потреби — окремо агентом `doc-writer` після мержу).

## Відповіді коду на відкриті питання спеки
- **OQ1 Package manager → pnpm.** Як server/client. Погоджено з користувачем.
- **OQ2 Ліміт очікування.** `POST /pulls/:id/review` **не блокує**: `ReviewService.runReview` створює рядки `agent_runs`, запускає `executor.executeRuns` як fire-and-forget і повертає `{runs, reviews: []}` (`server/src/modules/reviews/service.ts`). JSDoc у `contracts/review-api.ts` («returned once the (synchronous) run completes») застарів. Тому потрібен polling.
  Executor записує review + findings (`insertReviewWithFindings`) **до** `completeAgentRun(status:'done')` (`run-executor.ts`). Отже, коли run має статус `done`, його review вже можна прочитати, гонки немає.
  Дефолт `DEVDIGEST_MCP_RUN_TIMEOUT_MS = 45000`, інтервал опитування 2000 мс — див. **A3**.
- **OQ3 Джерело `get_conventions` → рядки `GET /repos/:id/conventions` зі `status === 'accepted'`.** Поля `title` у `ConventionItem` **немає** (є `rule`, `category`, `evidence_path`, `evidence_line_start/end`). Тому вихід — `{rule, category, evidence?}` замість `{title, rule, evidence?}`, спека оновлюється в кроці 14 (**A6**).
- **OQ4 CI → path-filtered `.github/workflows/mcp.yml`** за зразком `client.yml`.

## Assumptions (рішення планувальника; кожне можна переглянути)
- **A1 — немає lookup «run → PR», додаємо найменший роут.** `get_findings(run_id)` без repo/pr неможливий на наявному API. `GET /pulls/:id/runs` потребує PR, а `GET /runs/:id/trace` не має workspace-скоупу, не містить repo і повертає 404, поки run не завершився (server INSIGHTS 2026-11-30).
  Додаємо `GET /runs/:id` → `RunDetail` = `RunSummary` + `pr_id`, зі скоупом workspace. Той самий роут робить polling у `run_agent_on_pr` дешевим: один рядок замість усієї історії PR.
  Інші lookups на сервері **не потрібні**:
  - repo за `owner/name` — фільтр `GET /repos` за `full_name`;
  - PR за номером — фільтр `GET /repos/:id/pulls` за `number`;
  - agent за id/ім'ям — фільтр `GET /agents`;
  - conventions — `GET /repos/:id/conventions`;
  - останній результат для PR/агента — `GET /pulls/:id/reviews`, вже відсортований `created_at desc`.
- **A2 — `mcp/` не імпортує `@devdigest/shared`.** Він визначає власні мінімальні Zod-схеми відповідей API лише з полями, які читає (`mcp/src/api/schemas.ts`).
  Чому: спека каже «never imports server code», а canonical shared лежить у `server/src/vendor/shared`. Аліас до нього потягнув би резолюцію `zod` із `server/node_modules` (reviewer-core обходить це `paths.zod`) і залежність CI від серверних шляхів. Прецедент — вендорений піднабір у client.
  Ризик дрейфу закритий двома речами: схеми толерантні (zod за замовчуванням відкидає зайві поля), а розбіжність дає `isError` «API and mcp/ out of sync».
- **A3 — бюджет очікування 45 с від початку виклику інструмента** (не від POST), опитування `GET /runs/:id` кожні 2 с.
  45 с менше за 60 с — дефолтний request timeout клієнта TS SDK. Так fallback-відповідь гарантовано доходить до агента навіть із клієнтом, який не скидає таймаут на progress.
  Під час очікування надсилаються `notifications/progress`, якщо клієнт передав `progressToken`. Межі env: 5000…600000.
- **A4 — `get_findings(repo, pr, agent?)` = найновіший review `kind === 'review'`** з `GET /pulls/:id/reviews`, за потреби відфільтрований за `agent_id`. Сюди потрапляють і seeded reviews без run, тому `run_id` у виході nullable.
- **A5 — компактність.** Dismissed findings виключаються. Сортування: severity (CRITICAL → WARNING → SUGGESTION), потім `file`, потім `line`. `limit` — default 20, max 50.
  Тексти обрізаються: title 160, message (= `rationale`) 280, suggestion 200, summary 600 символів. Серіалізовані findings обмежені `MAX_OUTPUT_CHARS = 12000` (≈ 3k токенів на копію); коли бюджет вичерпано, ставиться `truncated: true` + `hint`.
  До виходу спеки додається `total_findings` (скільки findings є після фільтра severity), щоб агент знав про обрізання.
- **A6 — вихід `get_conventions`:** `{repo, total, conventions: [{rule, category: string|null, evidence?: "path:Lstart-Lend"}], truncated?}`, не більше 50 елементів + той самий char-бюджет.
  Немає accepted:
  - `last_scan === null` → `isError` «extract conventions in the UI»;
  - є pending → `isError` «review and accept N pending conventions in the UI».
- **A7 — агент за назвою:** спершу точний збіг `id`, потім `name` без урахування регістру (trim). Кілька збігів → `isError` зі списком `id (name)`. Disabled-агента запускати дозволено (сервер дозволяє, `resolveTargets`). `list_agents` показує `enabled`.
- **A8 — guard порожнього diff живе на сервері (рішення користувача 2026-12-10), не в `mcp/`:** `ReviewRunExecutor.executeRuns` після `loadDiff` при `diff.files.length === 0` завершує всі runs через наявний `failAll(...)` з `EMPTY_DIFF_ERROR` і не викликає ні intent-класифікатор, ні агентів (0 токенів LLM). Перевірка стоїть саме тут, а не в `ReviewService.runReview`: `loadDiff` спершу бере `git diff` із клону і лише потім `pr_files`, тож підрахунок `pr_files` у `runReview` давав би хибні відмови. Діє для всіх клієнтів (UI, MCP, майбутній CLI). `mcp/` лише викликає `GET /pulls/:id` для lazy sync і показує текст failed run.
- **A9 — `.mcp.json` запускає `mcp/node_modules/.bin/tsx mcp/src/index.ts`** з відносним шляхом. Припускаємо, що Claude Code запускає stdio-сервери з кореня проєкту. Перевіряється вручну в кроці 15; fallback описано в Risks.
  `pnpm run` не використовується, бо пише заголовок скрипта в stdout і ламає протокол.
- **A10 — README roadmap:** рядок M4 лишається, до пункту `devdigest-mcp` додається посилання на `mcp/` і спеку M6. Решта рядка без змін.

## Constraints
- **Cross-package imports лише через аліаси.** `mcp/` не імпортує нічого з інших пакетів (A2) і не має `paths`. Server змінюється лише у власних файлах.
- **Зміна `server/src/vendor/shared`** (крок 1: новий файл `contracts/run-detail.ts` + export у barrel) → typecheck server **і** reviewer-core у тому ж кроці.
  Дзеркалити в `client/src/vendor/shared` **не треба**: client не викликає `GET /runs/:id`.
  Правило «add a new file, don't reshape existing ones» (`server/AGENTS.md`) дотримано: `RunSummary` не змінюється, `RunDetail` — новий файл через `.extend`.
- **Onion / legacy-модуль `reviews`.** `reviews` — legacy (`routes.ts` + `service.ts` + `repository.ts` + `repository/run.repo.ts`), але Drizzle у `routes.ts` там немає.
  Новий роут іде тим самим шаром: routes → `ReviewService.getRun` → facade `ReviewRepository.getRun` → `runRepo.getRunForWorkspace` (Drizzle лише тут, фільтр `workspaceId`). Це точкове доповнення в стилі модуля, без переписування (`references/migration.md`).
  Baseline `pnpm arch:check` = **14 warnings** (виміряно під час планування), після кроку 2 має лишитися 14.
- **Tenancy.** `getContext(container, req)` → `workspaceId`. Запит фільтрує `agent_runs.workspace_id`. Чужий або неіснуючий run → `NotFoundError` → 404.
- **Валідація на краю.** `IdParams` (uuid) → 422 на не-uuid. Response schema `{200: RunDetail}`, як у conventions (serializerCompiler зареєстровано в `app.ts`).
  У `mcp/` усе зовнішнє парситься рівно один раз: env у `config.ts`, HTTP-відповіді в `api/client.ts`, аргументи інструментів — SDK за `inputSchema`.
- **Одна інстанція API на БД** (`server/AGENTS.md`: boot позначає `running` runs як orphaned). Тому MCP — HTTP-клієнт, не друга інстанція сервера.
  `server/src/platform/local-only.ts` пропускає не-браузерних клієнтів без `Origin`, а Node `fetch` на `127.0.0.1` шле дозволений `Host`, тож змін на сервері не потрібно.
- **Rate limits API:** глобально 120/хв, `POST /pulls/:id/review` — 10/хв. Polling раз на 2 с = 30/хв на один run. 429 → `isError` «wait a minute».
- **Stdout = лише протокол (AC7).** Логи йдуть через `log()` (`process.stderr.write`). Це забезпечують тест-заборона `console.log`/`process.stdout` у `src/` і stdio smoke-тест.
- **Нові залежності — окремий крок для користувача** (крок 4). Implementer не виконує `pnpm add` (його блокує `implementer-guard.py`). Lockfile `mcp/pnpm-lock.yaml` створює лише pnpm.
- **Конфіг:** нові змінні лише в `mcp/.env.example`, як документація. `mcp/` не читає `.env`, змінні передає `.mcp.json` через `${VAR:-default}`. `.env`-файли не чіпаються.
- **Тести:** серверний DB-тест — у наявному `*.it.test.ts`, hermetic — у `routes-smoke.test.ts` (без БД). Тести `mcp/` hermetic: мок `fetch`, in-memory MCP transport, stdio smoke без API.
- **Новий пакет за правилами кореня:** `mcp/AGENTS.md` + симлінк `mcp/CLAUDE.md -> AGENTS.md` (як `server/`, `e2e/`), рядок у таблиці пакетів, lockfile-правило «pnpm: server, client, mcp».
- **INSIGHTS server 2026-11-30** (PR files синхронізуються лише через `GET /pulls/:id`) → `run_agent_on_pr` викликає `GET /pulls/:id` перед `POST /review`; guard порожнього diff — на сервері (A8, крок 2.1).
- **INSIGHTS server 2026-11-30** (`/runs/:id/trace` дає 404 до завершення) → для статусу trace не використовується, лише новий `GET /runs/:id`.
- **INSIGHTS server 2026-11-28** (`settings`/`polling`/`workspace`/`pulls` мають Drizzle у routes) → їх не копіюємо, патерн беремо з `reviews/repository/run.repo.ts`.
- **INSIGHTS server 2026-11-23 + коментар 2026-12-04** → integration-тести на цій машині запускаються з літеральним префіксом `DOCKER_HOST=unix:///Users/sergey/.colima/default/docker.sock TESTCONTAINERS_RYUK_DISABLED=true`.
- **INSIGHTS server 2026-12-05** (БД може відставати від міграцій) → перед ручною перевіркою: `cd server && pnpm db:migrate`.
- **INSIGHTS server 2026-11-28 про conventions (`accepted boolean` only) суперечить коду:** у `db/schema/knowledge.ts` вже є `status` ('pending' | 'accepted' | 'rejected'). Plan спирається на `status`.
- **INSIGHTS root 2026-12-02** → implementer не виводить схвалення з делегування (крок 0). Plan нічого не змінює в `.claude/`.
- **INSIGHTS root 2026-11-23/28** → команди, що згадують INSIGHTS-файли, не містять `>` (hook).

## Залежності
- **Runtime:** запущений DevDigest API (`./scripts/dev.sh` або `cd server && pnpm dev`) на `DEVDIGEST_API_URL`, застосовані міграції.
  Для реального review потрібен ключ провайдера агента (seeded агенти: `OPENROUTER_API_KEY`). Для синхронізації файлів PR — `GITHUB_TOKEN`.
  MCP-сервер стартує й без API: `tools/list` працює, виклики повертають `isError` «API not reachable — start ./scripts/dev.sh».
- **Нові npm-пакети (лише `mcp/`, крок 4, потрібне схвалення користувача):**
  - `@modelcontextprotocol/sdk@^1.32.2` (остання v1 у registry на момент планування; peer `zod ^3.25 || ^4`);
  - `zod@^3.25.76` (та сама лінія, що в server/client);
  - dev: `typescript@^5.9.3`, `tsx@^4.23.15`, `vitest@^2.1.9`, `@types/node@^22.20.5` (версії як у server/client).
- **Ручна перевірка (без встановлення в репо):** `npx @modelcontextprotocol/inspector` (поточна 2.18.0) і Claude Code CLI.
- Server / client / reviewer-core нових залежностей не отримують.

## Skill map
| Step(s) | Package / layer | Skills implementer must load |
|---|---|---|
| 1 | server `vendor/shared` (Zod contract) | `zod`, `typescript-expert` |
| 2 | server routes / service / repository (legacy `reviews`) | `fastify-best-practices`, `onion-architecture`, `drizzle-orm-patterns` |
| 3, 5–11 | `mcp/` (Node TS пакет, Zod для env/HTTP/tool schemas) | `typescript-expert`, `zod` |
| 12–14 | docs / config / CI (`.mcp.json`, AGENTS, README, TESTING, workflow, dev.sh) | — (немає профільного skill; дотримуватися root `AGENTS.md` і `TESTING.md`) |

## Steps

0. **[user] Схвалити plan і залежності**
   - Change: користувач читає plan, зокрема Assumptions A1–A10, розділ «Залежності» та Open questions. Він явно пише, що plan можна реалізовувати і що пакети з кроку 4 схвалено. Без цієї явної фрази нічого нижче не виконується. Схвалення спеки чи делегування не рахується.
   - Done when: у сесії є явне повідомлення користувача про схвалення.

1. **[server/shared] Контракт `RunDetail`**
   - Files: `server/src/vendor/shared/contracts/run-detail.ts` (new) · `server/src/vendor/shared/index.ts` (edit) · `server/test/contracts.test.ts` (edit)
   - Change:
     - `run-detail.ts`: `import { z } from 'zod'; import { RunSummary } from './trace.js';` → `export const RunDetail = RunSummary.extend({ pr_id: z.string().nullable() }); export type RunDetail = z.infer<typeof RunDetail>;`. JSDoc: «One run (any status) + the PR it belongs to — `GET /runs/:id` (M6 devdigest-mcp)». `pr_id` nullable, бо `agent_runs.pr_id` має `onDelete: 'set null'` (`db/schema/runs.ts`).
     - `index.ts`: додати `export * from './contracts/run-detail.js';` після рядка `contracts/conventions.js`.
     - `contracts.test.ts`: додати `RunDetail` до імпорту з `@devdigest/shared`. Новий `it('RunDetail = RunSummary + nullable pr_id', …)`: парсить фікстуру з усіма полями `RunSummary` + `pr_id: '…uuid…'`; `pr_id: null` теж валідний; без `pr_id` → `safeParse(...).success === false`.
   - Skills: `zod`, `typescript-expert`
   - Done when: server і reviewer-core проходять typecheck, тест контрактів зелений.
   - Verify: `cd server && pnpm typecheck && pnpm exec vitest run test/contracts.test.ts` · `cd reviewer-core && npm run typecheck`

2. **[server] Read-only роут `GET /runs/:id`**
   - Files: `server/src/modules/reviews/repository/run.repo.ts` (edit) · `server/src/modules/reviews/repository.ts` (edit) · `server/src/modules/reviews/service.ts` (edit) · `server/src/modules/reviews/routes.ts` (edit) · `server/test/reviews.it.test.ts` (edit) · `server/test/routes-smoke.test.ts` (edit) · `server/README.md` (edit)
   - Change:
     - `run.repo.ts`:
       - Витягнути з `listRunsForPull` локальний mapper `function toRunSummary(run: typeof t.agentRuns.$inferSelect, agentName: string | null): Omit<RunSummary, 'cost_usd'>`. `listRunsForPull` використовує його, поведінка не змінюється.
       - Додати `export async function getRunForWorkspace(db: Db, workspaceId: string, runId: string): Promise<(Omit<RunSummary, 'cost_usd'> & { pr_id: string | null }) | undefined>`. Той самий `select({ run: t.agentRuns, agentName: t.agents.name })` + `leftJoin(t.agents, …)`, `where(and(eq(t.agentRuns.id, runId), eq(t.agentRuns.workspaceId, workspaceId)))`. Повертає `{ ...toRunSummary(run, agentName ?? null), pr_id: run.prId }`.
     - `repository.ts` (facade `ReviewRepository`): поруч із `listRunsForPull` додати `getRun(workspaceId: string, runId: string)` → `runRepo.getRunForWorkspace(this.db, workspaceId, runId)`.
     - `service.ts` (`ReviewService`): поруч із `listRuns` додати `async getRun(workspaceId: string, runId: string): Promise<RunDetail>`. Якщо рядка немає → `throw new NotFoundError('Run not found')`. Інакше `{ ...run, cost_usd: runCostUsd(this.container.priceBook, run.model, run.tokens_in, run.tokens_out) }` (той самий розрахунок, що в `listRuns`). `import type { RunDetail } from '@devdigest/shared'`.
     - `routes.ts`:
       - Додати `import { RunDetail } from '@devdigest/shared'`.
       - Новий роут перед `app.delete('/runs/:id', …)`: `app.get('/runs/:id', { schema: { params: IdParams, response: { 200: RunDetail } } }, async (req) => { const { workspaceId } = await getContext(container, req); return service.getRun(workspaceId, req.params.id); })`. Без власного rateLimit (діє глобальний).
       - Додати рядок у шапку-коментар модуля: `GET /runs/:id → one run (status, error, findings_count) + pr_id`.
     - `reviews.it.test.ts`, у тесті `'runs a review: map-reduce + grounding …'` після `waitForPrRuns`:
       - `GET /runs/${runId}` → 200, `pr_id === pr.id`, `status === 'done'`, `findings_count === 1`, `agent_name === 'Sec'`;
       - `GET /runs/00000000-0000-4000-8000-000000000000` → 404, `json().error.code` визначений.
     - `routes-smoke.test.ts`: новий `it('GET /runs/:id rejects a non-uuid id with 422', …)` через `app.inject` (БД не торкається).
     - `server/README.md`: у mermaid-вузлі `reviews` замінити `/runs/:id/(events|trace)` на `/runs/:id · /runs/:id/(events|trace)`.
   - Skills: `fastify-best-practices`, `onion-architecture`, `drizzle-orm-patterns`
   - Done when: typecheck зелений, unit і integration зелені, `arch:check` = 14 warnings (не більше).
   - Verify (з `server/`):
     - `pnpm typecheck`
     - `pnpm exec vitest run --exclude '**/*.it.test.ts'`
     - `DOCKER_HOST=unix:///Users/sergey/.colima/default/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run test/reviews.it.test.ts`
     - `pnpm arch:check`
     - Також `cd reviewer-core && npm run typecheck`.

2.1. **[server] Guard порожнього diff в executor (A8)**
   - Files: `server/src/modules/reviews/constants.ts` (new або edit, якщо вже є) · `server/src/modules/reviews/run-executor.ts` (edit) · `server/test/reviews.it.test.ts` (edit)
   - Change:
     - `constants.ts`: `export const EMPTY_DIFF_ERROR = 'PR diff is empty — no changed files to review. Sync the PR (GitHub token in Settings, open the PR in DevDigest) and retry.'`.
     - `run-executor.ts` (`executeRuns`): одразу після `runLog.info(\`Diff ready — …\`)` додати `if (diff.files.length === 0) { runLog.error(EMPTY_DIFF_ERROR); await failAll(EMPTY_DIFF_ERROR); return; }` — до `ensureIntent.execute` і до циклу агентів. `failAll` уже пише `status: 'failed'`, `error`, trace і закриває run bus, тому UI бачить failed run з текстом у наявній історії прогонів.
     - Публічні контракти не змінюються (`POST /pulls/:id/review` і далі повертає `{runs, reviews: []}`).
   - `reviews.it.test.ts`: новий `it('empty diff fails the run without calling the LLM', …)` — окремий `buildApp` з `MockGitClient({ diff: '' })` і PR без `pr_files` → `POST /pulls/:id/review` → дочекатися завершення run → `GET /runs/:id`: `status === 'failed'`, `error === EMPTY_DIFF_ERROR`, `tokens_in === 0`, `findings_count === 0`; reviews для PR немає. Якщо `MockGitClient` не приймає порожній diff — підлаштувати фікстуру в тесті, мок не змінювати без потреби.
   - Skills: `onion-architecture`, `fastify-best-practices`
   - Done when: typecheck, unit і `reviews.it.test.ts` зелені; `arch:check` = 14.
   - Verify (з `server/`): `pnpm typecheck` · `pnpm exec vitest run --exclude '**/*.it.test.ts'` · `DOCKER_HOST=unix:///Users/sergey/.colima/default/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run test/reviews.it.test.ts` · `pnpm arch:check`
   - Ручна перевірка (крок 15): у UI на PR з порожнім diff кнопка Review дає failed run з текстом `EMPTY_DIFF_ERROR` в Agent runs, а не «0 findings».

3. **[mcp] Каркас пакета без залежностей**
   - Files: `mcp/package.json` (new) · `mcp/tsconfig.json` (new) · `mcp/vitest.config.ts` (new) · `mcp/.env.example` (new)
   - Change:
     - `package.json`:
       - `"name": "@devdigest/mcp"`, `"version": "0.0.0"`, `"license": "MIT"`, `"private": true`, `"type": "module"`, `"engines": { "node": ">=22" }`;
       - `"description": "devdigest-mcp — stdio MCP server exposing DevDigest review tools to coding agents; thin HTTP client of the local API (no DB, no server imports)."`;
       - `"scripts": { "start": "tsx src/index.ts", "typecheck": "tsc --noEmit -p tsconfig.json", "test": "vitest run" }`;
       - **без** `dependencies` / `devDependencies` (їх додає pnpm у кроці 4).
     - `tsconfig.json`: як `reviewer-core/tsconfig.json` (`target ES2022`, `module ESNext`, `moduleResolution Bundler`, `strict`, `noUncheckedIndexedAccess`, `isolatedModules`, `skipLibCheck`, `noEmit`, `types: ["node"]`, `lib: ["ES2022"]`), але **без `paths`**. `include: ["src/**/*.ts", "test/**/*.ts", "vitest.config.ts"]`.
     - `vitest.config.ts`: `defineConfig({ test: { environment: 'node', include: ['test/**/*.test.ts'], testTimeout: 20_000 } })`, без alias.
     - `.env.example` — коментар: «mcp/ does NOT read .env; these are passed by the root .mcp.json (`${VAR:-default}`) or your shell». Далі `DEVDIGEST_API_URL=http://127.0.0.1:3001` і `DEVDIGEST_MCP_RUN_TIMEOUT_MS=45000` з однорядковими поясненнями (5000…600000; більше значення потребує, щоб і MCP-клієнт мав більший tool timeout).
   - Skills: `typescript-expert`
   - Done when: файли існують, JSON валідний.
   - Verify: `cd mcp && node -e "JSON.parse(require('fs').readFileSync('package.json','utf8'))"`

4. **[user] Встановити залежності `mcp/`** (лише після схвалення в кроці 0; implementer цього не робить)
   - Files: `mcp/package.json` (pnpm додає залежності) · `mcp/pnpm-lock.yaml` (new, створює pnpm)
   - Change: `cd mcp && pnpm add @modelcontextprotocol/sdk@^1.32.2 zod@^3.25.76 && pnpm add -D typescript@^5.9.3 tsx@^4.23.15 vitest@^2.1.9 @types/node@^22.20.5`
   - Done when: `mcp/node_modules` і `mcp/pnpm-lock.yaml` існують, `@modelcontextprotocol/sdk` має версію 1.x.
   - Verify: `cd mcp && pnpm ls --depth 0`

5. **[mcp] Конфіг, константи, stderr-логер**
   - Files: `mcp/src/constants.ts` (new) · `mcp/src/config.ts` (new) · `mcp/src/log.ts` (new) · `mcp/test/config.test.ts` (new)
   - Change:
     - `constants.ts` (`CONSTANT_CASE`, одиниці в назві):
       - сервер і очікування: `SERVER_NAME = 'devdigest'`, `SERVER_VERSION = '0.1.0'`, `DEFAULT_API_URL = 'http://127.0.0.1:3001'`, `DEFAULT_RUN_TIMEOUT_MS = 45_000`, `MIN_RUN_TIMEOUT_MS = 5_000`, `MAX_RUN_TIMEOUT_MS = 600_000`, `POLL_INTERVAL_MS = 2_000`, `REQUEST_TIMEOUT_MS = 30_000`;
       - ліміти виходу: `DEFAULT_LIMIT = 20`, `MAX_LIMIT = 50`, `MAX_OUTPUT_CHARS = 12_000`, `TITLE_MAX_CHARS = 160`, `MESSAGE_MAX_CHARS = 280`, `SUGGESTION_MAX_CHARS = 200`, `SUMMARY_MAX_CHARS = 600`, `DESCRIPTION_MAX_CHARS = 160`, `MAX_CONVENTIONS = 50`, `MAX_LISTED_CHOICES = 10`;
       - `SEVERITIES = ['CRITICAL', 'WARNING', 'SUGGESTION'] as const` (порядок = ранг) і `type Severity = (typeof SEVERITIES)[number]`;
       - `VERDICTS = ['request_changes', 'approve', 'comment'] as const`;
       - `LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])`.
     - `log.ts`: `export function log(message: string): void` → `process.stderr.write(\`[devdigest-mcp] ${message}\n\`)`. Єдине місце виводу в пакеті.
     - `config.ts`:
       - `export interface McpConfig { apiUrl: string; runTimeoutMs: number; pollIntervalMs: number }`.
       - `const EnvSchema = z.object({ DEVDIGEST_API_URL: …, DEVDIGEST_MCP_RUN_TIMEOUT_MS: … })`, де порожній рядок через `z.preprocess` → `undefined`.
       - URL: `z.string().url()` + refine «протокол `http:` або `https:`», default `DEFAULT_API_URL`, хвостовий `/` прибирається.
       - Timeout: `z.coerce.number().int().min(MIN_RUN_TIMEOUT_MS).max(MAX_RUN_TIMEOUT_MS)`, default `DEFAULT_RUN_TIMEOUT_MS`.
       - `export function loadConfig(env: NodeJS.ProcessEnv): McpConfig` — `EnvSchema.parse(env)`, `pollIntervalMs: POLL_INTERVAL_MS`.
       - `export function isLoopbackUrl(url: string): boolean` (hostname ∈ `LOOPBACK_HOSTS`).
     - `config.test.ts`:
       - порожній env → дефолти;
       - `DEVDIGEST_API_URL=''` → дефолт;
       - хвостовий `/` прибирається;
       - `ftp://x` → throw;
       - timeout `'abc'`, `'100'`, `'9999999'` → throw;
       - `'60000'` → 60000;
       - `isLoopbackUrl('http://127.0.0.1:3001') === true`, `isLoopbackUrl('http://10.0.0.5:3001') === false`.
   - Skills: `typescript-expert`, `zod`
   - Done when: typecheck і тест зелені.
   - Verify: `cd mcp && pnpm typecheck && pnpm exec vitest run test/config.test.ts`

6. **[mcp] HTTP-клієнт API + схеми відповідей**
   - Files: `mcp/src/api/schemas.ts` (new) · `mcp/src/api/client.ts` (new) · `mcp/test/helpers/fake-fetch.ts` (new) · `mcp/test/helpers/fixtures.ts` (new) · `mcp/test/api-client.test.ts` (new)
   - Change:
     - `api/schemas.ts` — Zod-схеми лише потрібних полів (зайві поля, як-от `system_prompt` чи `patch`, відкидаються):
       - `RepoRes {id, full_name}`, `RepoListRes = z.array(RepoRes)`;
       - `PullRes {id, number: int, title}`, `PullListRes`;
       - `PullDetailRes {id, number, files: z.array(z.object({ path: z.string() }))}`;
       - `AgentRes {id, name, description: string.nullish(), model: string.nullish(), enabled: boolean}`, `AgentListRes`;
       - `ReviewStartRes {runs: z.array({run_id, agent_id, agent_name})}`;
       - `RunRes {run_id, pr_id: nullable, agent_id: nullable, agent_name: nullable, status: string.nullable(), error: string.nullable(), findings_count: int.nullable()}`;
       - `FindingRes {severity: z.enum(SEVERITIES), title, file, start_line: int, rationale, suggestion: nullish, dismissed_at: string.nullable()}`;
       - `ReviewRes {id, run_id: nullable, agent_id: nullable, agent_name: nullish, kind: string, verdict: z.enum(VERDICTS).nullable(), summary: nullable, score: number.nullable(), created_at, findings: z.array(FindingRes)}`, `ReviewListRes`;
       - `ConventionListRes {items: z.array({rule, status: string, category: nullable, evidence_path: string, evidence_line_start: int.nullable(), evidence_line_end: int.nullable()}), last_scan: z.object({ at: z.string() }).nullable()}`;
       - `ApiErrorRes {error: {code, message}}`;
       - експорт `type`-ів через `z.infer`.
     - `api/client.ts`:
       - `export class ApiError extends Error { constructor(readonly kind: 'unreachable' | 'http' | 'invalid_response', message: string, readonly status?: number, readonly code?: string, readonly path?: string) }`.
       - `export class DevDigestApi { constructor(private opts: { baseUrl: string; fetch: typeof fetch }) }`.
       - Приватний `request<T>(method: 'GET' | 'POST', path: string, schema: z.ZodType<T>, body?: unknown): Promise<T>`:
         - `fetch(baseUrl + path, { method, headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })`;
         - відхилений `fetch` (мережа / таймаут) → `ApiError('unreachable', …)`;
         - `!res.ok` → спроба `ApiErrorRes.safeParse(json)` → `ApiError('http', error.message ?? res.statusText, res.status, error.code, path)`;
         - не-JSON або `schema.safeParse` fail → `ApiError('invalid_response', …, path)`;
         - Origin-заголовок не надсилати.
       - Публічні методи (ids з відповідей API — через `encodeURIComponent`):
         - `listRepos()` → `GET /repos`; `listPulls(repoId)` → `GET /repos/:id/pulls`; `getPull(prId)` → `GET /pulls/:id`;
         - `listAgents()` → `GET /agents`;
         - `startReview(prId, agentId)` → `POST /pulls/:id/review` з body `{ agentId }`; `getRun(runId)` → `GET /runs/:id`;
         - `listReviews(prId)` → `GET /pulls/:id/reviews`;
         - `listConventions(repoId)` → `GET /repos/:id/conventions`.
     - `test/helpers/fake-fetch.ts`:
       - `createFakeFetch(routes: Record<string, (body: unknown) => { status?: number; json: unknown } | Promise<…>>)`. Ключ — `"GET /repos"`, `"POST /pulls/<id>/review"` (шлях без base URL).
       - Повертає `{ fetch, calls: { method: string; path: string; body: unknown }[] }`. Немапнутий запит кидає `Error('unexpected request …')`, щоб тест падав явно.
       - `unreachableFetch`: reject `new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } })`.
     - `test/helpers/fixtures.ts`:
       - константи `REPO`, `PULL` (number 7), `PULL_DETAIL` (2 файли), `AGENTS` (General Reviewer enabled, Security Reviewer disabled), `RUN_RUNNING`, `RUN_DONE`, `RUN_FAILED`, `REVIEW` (findings усіх трьох severity + один dismissed), `CONVENTIONS`;
       - `makeFindings(n, { rationaleChars })`;
       - `makeDeps(fetch, overrides?)` → `ToolDeps` з фейковим годинником: `now()` повертає лічильник, `sleep(ms)` збільшує його на `ms` без реального очікування.
     - `api-client.test.ts`:
       - успішний `listRepos` відкидає зайві поля;
       - 404 з envelope → `ApiError{kind:'http', status:404, code}`;
       - 500 без JSON → `kind:'http'`;
       - `unreachableFetch` → `kind:'unreachable'`;
       - 200 з неправильною формою → `kind:'invalid_response'` з `path`;
       - `startReview` шле `POST` з `{"agentId":…}` і `content-type`;
       - жоден запит не має `origin`.
   - Skills: `typescript-expert`, `zod`
   - Done when: typecheck і тест зелені.
   - Verify: `cd mcp && pnpm typecheck && pnpm exec vitest run test/api-client.test.ts`

7. **[mcp] Спільні частини інструментів: помилки, результат, форматування, resolve, output-схеми**
   - Files: `mcp/src/tools/deps.ts` (new) · `mcp/src/tools/errors.ts` (new) · `mcp/src/tools/result.ts` (new) · `mcp/src/tools/output-schemas.ts` (new) · `mcp/src/tools/format.ts` (new) · `mcp/src/tools/resolve.ts` (new) · `mcp/test/format.test.ts` (new) · `mcp/test/resolve.test.ts` (new) · `mcp/test/errors.test.ts` (new)
   - Change:
     - `deps.ts`:
       - `export interface ToolDeps { api: DevDigestApi; config: McpConfig; now(): number; sleep(ms: number, signal?: AbortSignal): Promise<void> }`;
       - `export interface ToolContext { signal?: AbortSignal; progress?: (p: { progress: number; total?: number; message: string }) => Promise<void> }`.
     - `errors.ts`:
       - `export class ToolError extends Error {}` — повідомлення вже містить наступний крок.
       - `export function errorMessage(err: unknown, apiUrl: string): string`:
         - `ToolError` → `message`;
         - `ApiError` `unreachable` → `DevDigest API is not reachable at ${apiUrl} — start it with ./scripts/dev.sh (or set DEVDIGEST_API_URL).`;
         - `http` 429 → `DevDigest API rate limit hit — wait a minute, then retry.`;
         - `http` ≥ 500 → `DevDigest API error (${code ?? status}): ${message} — check the API terminal logs, then retry.`;
         - інший `http` → `DevDigest API rejected the request (${status} ${code ?? ''}): ${message}`;
         - `invalid_response` → `Unexpected response from DevDigest API (${path}) — the API and mcp/ are out of sync; update both to the same commit.`;
         - будь-що інше → `Unexpected error: ${truncate(String((err as Error)?.message ?? err), 200)}`;
         - stack ніколи не потрапляє в результат.
       - `export function errorResult(text: string): CallToolResult` → `{ isError: true, content: [{ type: 'text', text }] }`.
       - `export async function withToolErrors(deps: ToolDeps, fn: () => Promise<CallToolResult>): Promise<CallToolResult>` — `try/catch`; у catch → `log(...)` (stderr, з `err.stack`) + `errorResult(errorMessage(err, deps.config.apiUrl))`.
     - `result.ts`: `export function okResult<T extends Record<string, unknown>>(data: T): CallToolResult` → `{ structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] }` (компактний JSON без відступів).
     - `output-schemas.ts` — raw Zod shapes для `registerTool({ outputSchema })`:
       - `CompactFindingSchema = z.object({ severity: z.enum(SEVERITIES), title, file, line: int, message, suggestion: string.optional() })`;
       - `ReviewResultShape = { run_id: string.nullable(), status: z.enum(['done', 'running']), verdict: z.enum(VERDICTS).nullable(), summary: string.optional(), score: number.nullable().optional(), total_findings: int, findings: z.array(CompactFindingSchema), truncated: boolean.optional(), hint: string.optional() }`;
       - `AgentsResultShape = { agents: z.array({ id, name, description: optional, model: optional, enabled: boolean }) }`;
       - `ConventionsResultShape = { repo, total: int, conventions: z.array({ rule, category: string.nullable(), evidence: optional }), truncated: optional }`.
     - `format.ts` (чисті функції, без SDK):
       - `truncate(text, max)` (з `…`);
       - `toCompactFinding(f: FindingRes)`;
       - `selectFindings(findings, { severityMin?: Severity; limit: number }) → { findings, total, truncated }`: відкинути `dismissed_at !== null` → фільтр рангу → сортування (ранг, file, line) → `total` → `slice(0, limit)` → накопичувальний бюджет `MAX_OUTPUT_CHARS` за `JSON.stringify(item).length`; `truncated = returned < total`;
       - `toReviewResult(review: ReviewRes, opts)` → `ReviewResult` зі `status: 'done'`, `summary` обрізаним, `hint` при `truncated`: `Showing ${n} of ${total} findings — call get_findings with run_id=${run_id} and severity_min or a smaller limit to focus.`;
       - `runningResult(runId)` → `{ run_id, status: 'running', verdict: null, total_findings: 0, findings: [], hint: \`Still running — call get_findings with run_id=${runId} in a minute.\` }`;
       - `toCompactConventions(list, repoFullName)`.
     - `resolve.ts`:
       - `resolveRepo(api, repo: string)` → `RepoRes`: збіг `full_name` без урахування регістру. Не знайдено → `ToolError`: `Repo '${repo}' is not imported in DevDigest. Imported: ${first MAX_LISTED_CHOICES full_names | 'none'}. Add it in the DevDigest UI (Repositories → Add repository), then retry.`
       - `resolvePull(api, repo: RepoRes, number)` → `PullRes`. Не знайдено → `ToolError`: `PR #${n} not found in ${repo.full_name}. Known PRs: #a, #b, … Check the number or refresh the repo in the DevDigest UI.`
       - `resolveAgent(api, agent: string)` → `AgentRes` за A7. 0 збігів → `Agent '${agent}' not found — call list_agents to see valid agents.`; >1 → `Agent name '${agent}' is ambiguous — pass the agent id: ${id (name), …}.`
     - `format.test.ts`:
       - сортування й фільтр `severity_min`, dismissed виключено, `limit`;
       - **бюджет AC4:** `makeFindings(50, { rationaleChars: 2000 })` з `limit: MAX_LIMIT` → `JSON.stringify(result).length <= MAX_OUTPUT_CHARS + 1000`, `truncated === true`, `total === 50`;
       - те саме з `DEFAULT_LIMIT` → `Math.ceil(JSON.stringify(result).length / 4) < 5000`;
       - `truncate`; `runningResult` hint містить run_id.
     - `resolve.test.ts`: repo `Acme/Payments-API` знаходить `acme/payments-api`; невідомий repo → `ToolError` зі списком; PR за номером / невідомий; agent за id, за ім'ям у різному регістрі, невідомий (текст містить `list_agents`), неоднозначний.
     - `errors.test.ts`: кожна гілка `errorMessage`; результат `withToolErrors` для `new Error('boom')` не містить `at ` (без stack) і має `isError: true`.
   - Skills: `typescript-expert`, `zod`
   - Done when: typecheck і три тести зелені.
   - Verify: `cd mcp && pnpm typecheck && pnpm exec vitest run test/format.test.ts test/resolve.test.ts test/errors.test.ts`

8. **[mcp] Інструменти `list_agents`, `get_conventions`, `get_blast_radius`**
   - Files: `mcp/src/tools/list-agents.ts` (new) · `mcp/src/tools/get-conventions.ts` (new) · `mcp/src/tools/get-blast-radius.ts` (new) · `mcp/test/list-agents.test.ts` (new) · `mcp/test/get-conventions.test.ts` (new) · `mcp/test/get-blast-radius.test.ts` (new)
   - Change. Кожен файл експортує:
     - чистий handler `export async function <tool>(deps: ToolDeps, args): Promise<CallToolResult>`, обгорнутий у `withToolErrors`;
     - `export function register<Tool>(server: McpServer, deps: ToolDeps): void` з `server.registerTool(name, { title, description, inputSchema, outputSchema?, annotations }, (args, extra) => handler(deps, args))`.
     
     Описи — 1–2 речення, ключові слова спершу, без «e.g.». Деталі інструментів:
     - `list_agents`:
       - title `List reviewer agents`; input `{}`; output `AgentsResultShape`;
       - annotations `{ readOnlyHint: true, openWorldHint: false }`;
       - description: `List DevDigest reviewer agents (id, name, model, enabled). Call it to pick the agent for run_agent_on_pr.`;
       - handler: `api.listAgents()` → `{ agents: [{ id, name, description: truncate(…, DESCRIPTION_MAX_CHARS) | undefined, model | undefined, enabled }] }` (не більше `MAX_LIMIT`).
     - `get_conventions`:
       - title `Get repo conventions`; input `{ repo: z.string().regex(/^[^/\s]+\/[^/\s]+$/).describe('owner/name as imported in DevDigest') }`; output `ConventionsResultShape`;
       - annotations `{ readOnlyHint: true, openWorldHint: false }`;
       - description: `Get the accepted coding conventions of a DevDigest repo (rule, category, evidence file). Use them as the house rules when writing or reviewing code.`;
       - handler: `resolveRepo` → `api.listConventions(id)` → accepted. Якщо порожньо — `ToolError` за A6:
         - `No conventions extracted for ${full_name} yet — open the repo's Conventions page in the DevDigest UI, run Extract and accept the rules you want.`
         - `${full_name} has ${n} pending conventions but none accepted — review and accept them on the repo's Conventions page in the DevDigest UI.`
     - `get_blast_radius`:
       - title `PR blast radius (not implemented)`; input `{ repo: same regex, pr: z.number().int().positive() }`; **без** outputSchema;
       - annotations `{ readOnlyHint: true, openWorldHint: false }`;
       - description: `Blast radius (impact) of a pull request: code that depends on the changed files. Not implemented yet.`;
       - handler завжди `errorResult('get_blast_radius is not implemented yet (homework L04). Use get_findings for review results of this PR.')`, без HTTP-викликів.
     
     Тести (через `makeDeps` + `createFakeFetch`):
     - `list-agents.test.ts`: успіх → `structuredContent.agents` має 2 елементи без `system_prompt`, `content[0].text === JSON.stringify(structuredContent)`; API down → `isError`, текст містить `./scripts/dev.sh`; 500 → `isError`, без stack.
     - `get-conventions.test.ts`: лише accepted, `evidence === 'src/a.ts:3-9'`; `last_scan: null` → `isError`, текст «Extract»; лише pending → `isError` з кількістю; невідомий repo → `isError` зі списком repos.
     - `get-blast-radius.test.ts`: `isError: true`, текст містить `L04`, `calls.length === 0`.
   - Skills: `typescript-expert`, `zod`
   - Done when: typecheck і тести зелені.
   - Verify: `cd mcp && pnpm typecheck && pnpm exec vitest run test/list-agents.test.ts test/get-conventions.test.ts test/get-blast-radius.test.ts`

9. **[mcp] Інструмент `get_findings`**
   - Files: `mcp/src/tools/get-findings.ts` (new) · `mcp/test/get-findings.test.ts` (new)
   - Change:
     - Input (усі поля optional, пласкі скаляри):
       - `run_id: z.string().uuid()`, `repo: regex`, `pr: int positive`, `agent: z.string().min(1).max(200)`;
       - `severity_min: z.enum(SEVERITIES)`;
       - `limit: z.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT)`;
       - короткий `.describe()` на кожному полі.
     - Title `Get review findings`. Output `ReviewResultShape`. Annotations `{ readOnlyHint: true, openWorldHint: false }`.
     - Description: `Get the verdict and findings of a DevDigest review by run_id, or the latest review of repo + pull request number (optionally one agent). Filter with severity_min and limit.`
     - Handler:
       - `run_id` задано → `api.getRun`:
         - 404 (`ApiError http 404`) → `ToolError(\`Run ${run_id} not found — call get_findings with repo and pr, or run_agent_on_pr to start a review.\`)`;
         - `status === 'running'` → `okResult(runningResult(run_id))`;
         - `failed` → `ToolError(\`Run ${run_id} failed: ${error ?? 'unknown error'} — check the agent's model and API key in DevDigest Settings, then call run_agent_on_pr again.\`)`;
         - `cancelled` → `ToolError(\`Run ${run_id} was cancelled — call run_agent_on_pr to start a new run.\`)`;
         - `done` → `api.listReviews(run.pr_id)` → review з `run_id === run_id`. Немає review (або `pr_id === null`) → `ToolError(\`Run ${run_id} finished but its review is gone (deleted?) — call run_agent_on_pr again.\`)`;
         - інакше `okResult(toReviewResult(review, { severityMin, limit }))`.
       - Інакше потрібні `repo` і `pr`. Без них → `ToolError('Provide run_id, or repo ("owner/name") and pr (number).')`.
         `resolveRepo` → `resolvePull` → (за `agent`) `resolveAgent` → `api.listReviews(pull.id)`. Беремо перший з `kind === 'review'` і (за потреби) `agent_id === agent.id`; список уже `created_at desc`, сортування не перевизначаємо.
         Немає → `ToolError(\`No review yet for ${repo}#${pr}${agent ? ' by ' + agent.name : ''} — call run_agent_on_pr to run one.\`)`. Інакше `okResult(toReviewResult(…))`.
     - `get-findings.test.ts`:
       - за `run_id` done → verdict і findings збігаються з фікстурою;
       - `severity_min: 'WARNING'` прибирає SUGGESTION;
       - `limit: 1` → `findings.length === 1`, `truncated`, `hint`;
       - running → `status: 'running'`, не `isError`;
       - 404 → `isError` з «repo and pr»;
       - failed → `isError` з текстом помилки run;
       - за repo+pr → найновіший review; з agent → фільтр за `agent_id`;
       - review без `run_id` (seed) → `run_id: null`;
       - немає reviews → `isError` з «run_agent_on_pr»;
       - без аргументів → `isError`;
       - dismissed не повертаються.
   - Skills: `typescript-expert`, `zod`
   - Done when: typecheck і тест зелені.
   - Verify: `cd mcp && pnpm typecheck && pnpm exec vitest run test/get-findings.test.ts`

10. **[mcp] Інструмент `run_agent_on_pr` (синхронний з обмеженим очікуванням)**
    - Files: `mcp/src/tools/run-agent-on-pr.ts` (new) · `mcp/test/run-agent-on-pr.test.ts` (new)
    - Change:
      - Title `Review a pull request`. Input: `repo: regex`, `pr: int positive`, `agent: z.string().min(1).max(200)` (усі required). Output `ReviewResultShape`.
      - Annotations: `{ readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }`.
      - Description: `Run a DevDigest reviewer agent on an imported pull request and return the verdict with findings. Calls an LLM (costs money, can take a minute); if it is still running, call get_findings with the returned run_id.`
      - Handler `runAgentOnPr(deps, args, ctx: ToolContext)`:
        1. `startedAt = deps.now()`.
        2. `resolveRepo` → `resolvePull` → `resolveAgent`.
        3. `api.getPull(pull.id)` — lazy sync файлів (server INSIGHTS 2026-11-30). Кількість файлів **не** перевіряється: guard порожнього diff на сервері (A8, крок 2.1); такий run приходить як `failed` з `EMPTY_DIFF_ERROR` і йде звичайною гілкою failed.
        4. `api.startReview(pull.id, agent.id)` → `runId = runs[0].run_id`. Порожній `runs` → `ToolError` «retry».
        5. Polling:
           - `loop { run = api.getRun(runId); if (run.status !== 'running') break; if (deps.now() + pollIntervalMs - startedAt > runTimeoutMs || ctx.signal?.aborted) return okResult(runningResult(runId)); await ctx.progress?.({ progress: deps.now() - startedAt, total: runTimeoutMs, message: \`Reviewing ${repo}#${pr} with ${agent.name}…\` }); await deps.sleep(pollIntervalMs, ctx.signal) }`;
           - помилки `progress` ковтаються з `log()`;
           - abort під час sleep → `runningResult(runId)`. Run на сервері продовжується.
        6. Фінальні статуси `failed` / `cancelled` / `done` → ті самі гілки й тексти, що в `get_findings` (спільна функція `resultForFinishedRun(deps, run, opts)` в `get-findings.ts`, експортована й перевикористана). `limit = DEFAULT_LIMIT`, без `severity_min`.
      - `registerRunAgentOnPr`: колбек `(args, extra)` будує `ctx`:
        - `signal: extra.signal`;
        - `progress` лише якщо `extra._meta?.progressToken !== undefined`: `(p) => extra.sendNotification({ method: 'notifications/progress', params: { progressToken, ...p } })`.
      - `run-agent-on-pr.test.ts` (фейковий годинник, `runTimeoutMs: 10_000`, `pollIntervalMs: 2_000`):
        - **успіх:** порядок `calls` = `GET /repos`, `GET /repos/r1/pulls`, `GET /agents`, `GET /pulls/p1`, `POST /pulls/p1/review` (body `{agentId}`), `GET /runs/<id>` (running, потім done), `GET /pulls/p1/reviews`; результат `status: 'done'`, verdict, compact findings;
        - агент за назвою в іншому регістрі;
        - невідомий repo / PR / agent → `isError` з наступним кроком, **без** POST;
        - run `failed` з `error = EMPTY_DIFF_ERROR` → `isError`, текст містить «diff is empty» і наступний крок;
        - POST 429 → `isError` «rate limit»;
        - run `failed` → `isError` з `error` run;
        - **timeout:** run завжди `running` → не `isError`, `status: 'running'`, `hint` містить `get_findings` і run_id, кількість `GET /runs` ≤ `runTimeoutMs / pollIntervalMs + 1`;
        - progress: з `ctx.progress`-шпигуном → викликаний ≥ 1 раз з `total === runTimeoutMs`;
        - abort (`AbortController.abort()` перед другим poll) → `status: 'running'`;
        - API down на першому кроці → `isError` з `./scripts/dev.sh`.
    - Skills: `typescript-expert`, `zod`
    - Done when: typecheck і тест зелені.
    - Verify: `cd mcp && pnpm typecheck && pnpm exec vitest run test/run-agent-on-pr.test.ts`

11. **[mcp] Збирання сервера, stdio-вхід, протокольні тести**
    - Files: `mcp/src/server.ts` (new) · `mcp/src/index.ts` (new) · `mcp/test/server.test.ts` (new) · `mcp/test/stdio.test.ts` (new) · `mcp/test/no-stdout.test.ts` (new)
    - Change:
      - `server.ts`:
        - `export const SERVER_INSTRUCTIONS`, ≤ 4 рядки: `DevDigest: local AI pull-request review.\nRun a reviewer: list_agents, then run_agent_on_pr(repo "owner/name", pr number, agent).\nget_findings re-reads a review; get_conventions gives the repo's accepted rules.\nNeeds the DevDigest API running (./scripts/dev.sh).`;
        - `export function createDevDigestServer(deps: ToolDeps): McpServer` → `new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions: SERVER_INSTRUCTIONS })`, викликає п'ять `register*` у порядку `list_agents`, `run_agent_on_pr`, `get_findings`, `get_conventions`, `get_blast_radius`, повертає server.
        - Ніяких resources / prompts / `alwaysLoad`.
      - `index.ts`:
        - `loadConfig(process.env)` у `try`; ZodError → `log('invalid config: …')` + `process.exitCode = 1; return`;
        - `!isLoopbackUrl(config.apiUrl)` → `log('warning: DEVDIGEST_API_URL is not a loopback address; the DevDigest API has no auth')`;
        - `createDevDigestServer({ api: new DevDigestApi({ baseUrl: config.apiUrl, fetch: globalThis.fetch }), config, now: Date.now, sleep })`, де `sleep` — `setTimeout`-проміс з підтримкою `AbortSignal` (локальна функція в `index.ts`);
        - `await server.connect(new StdioServerTransport())`, потім `log(\`ready (API ${config.apiUrl})\`)`;
        - `process.on('unhandledRejection', (e) => log(…))`.
      - `server.test.ts` (`InMemoryTransport.createLinkedPair()` з `@modelcontextprotocol/sdk/inMemory.js` + `Client` з `@modelcontextprotocol/sdk/client/index.js`):
        - `listTools()` → рівно 5 назв;
        - кожен інструмент має непорожній `title` (значення з кроків 8–10);
        - кожен `description` ≤ 300 символів і має ≤ 2 речення (`/[.!?](\s|$)/g` ≤ 2);
        - **принцип 2:** кожна `inputSchema.properties[*].type` ∈ `string | number | integer | boolean`, немає `object`/`array`;
        - `outputSchema` є у всіх, крім `get_blast_radius`;
        - annotations: `run_agent_on_pr.readOnlyHint === false && openWorldHint === true`, решта `readOnlyHint === true`;
        - `client.getInstructions()` має ≤ 4 рядки;
        - `callTool('list_agents')` з fake fetch → клієнт SDK валідує `structuredContent` за outputSchema без помилки;
        - `callTool('get_blast_radius', { repo: 'a/b', pr: 1 })` → `isError: true` без протокольної помилки (перевіряє, що SDK не вимагає structuredContent для `isError`);
        - `callTool('get_findings', { limit: 999 })` → помилка валідації вводу (протокольна або `isError` — фіксуємо фактичну поведінку SDK);
        - `callTool('run_agent_on_pr', …)` з `_meta.progressToken` і `onprogress` у request options → отримано ≥ 1 progress-нотифікацію (fake fetch: running → done, fake sleep).
      - `stdio.test.ts`:
        - `StdioClientTransport` з `@modelcontextprotocol/sdk/client/stdio.js`, `{ command: path.resolve('node_modules/.bin/tsx'), args: ['src/index.ts'], env: { ...process.env, DEVDIGEST_API_URL: 'http://127.0.0.1:9' }, stderr: 'pipe' }`;
        - `connect` → `listTools()` дає 5 інструментів; `callTool('list_agents')` → `isError`, текст містить `not reachable`;
        - `transport.onerror` жодного разу не викликано (сторонній stdout зламав би парсинг JSON-RPC);
        - `close()`.
      - `no-stdout.test.ts`: рекурсивно читає `src/**/*.ts` і перевіряє, що жоден файл не містить `console.log`, `console.info`, `console.debug` чи `process.stdout`.
    - Skills: `typescript-expert`, `zod`
    - Done when: typecheck і весь пакет тестів зелені.
    - Verify: `cd mcp && pnpm typecheck && pnpm test`

12. **[root] `.mcp.json`, документація пакета**
    - Files: `.mcp.json` (new) · `mcp/README.md` (new) · `mcp/AGENTS.md` (new) · `mcp/CLAUDE.md` (new, симлінк)
    - Change:
      - `.mcp.json`:
        ```json
        {
          "mcpServers": {
            "devdigest": {
              "type": "stdio",
              "command": "mcp/node_modules/.bin/tsx",
              "args": ["mcp/src/index.ts"],
              "env": {
                "DEVDIGEST_API_URL": "${DEVDIGEST_API_URL:-http://127.0.0.1:3001}",
                "DEVDIGEST_MCP_RUN_TIMEOUT_MS": "${DEVDIGEST_MCP_RUN_TIMEOUT_MS:-45000}"
              }
            }
          }
        }
        ```
        Без секретів, без `alwaysLoad`.
      - `mcp/README.md` (коротко):
        - що це і 5 інструментів (таблиця: input → output, readOnly/write);
        - передумови: API запущено, `cd mcp && pnpm install`;
        - Claude Code: запустити `claude` у корені, схвалити `.mcp.json`, `/mcp`;
        - env-змінні;
        - Inspector: `npx @modelcontextprotocol/inspector mcp/node_modules/.bin/tsx mcp/src/index.ts` з кореня;
        - обмеження: заглушка blast radius, 45 с і `get_findings`, `MCP_TOOL_TIMEOUT` у Claude Code для довших очікувань;
        - troubleshooting: «API not reachable», «0 changed files».
      - `mcp/AGENTS.md` за зразком `e2e/AGENTS.md`:
        - заголовок: `@devdigest/mcp`: stdio MCP server, pnpm, thin HTTP client of the API;
        - Commands: `pnpm install`, `pnpm typecheck`, `pnpm test`, `pnpm start`;
        - Map: `src/index.ts` → `src/server.ts` → `src/tools/*` → `src/api/client.ts`; `src/config.ts`, `src/constants.ts`;
        - Conventions:
          - stdout лише протокол, логи через `log()`;
          - ніколи не імпортувати server / reviewer-core / `@devdigest/shared` і не відкривати БД;
          - вхід інструментів — лише пласкі скаляри;
          - кожна помилка — `isError` з наступним кроком;
          - вихід компактний (`okResult`), описи 1–2 речення;
          - новий lookup на сервері — найменший read-only роут;
        - Gotchas:
          - `pnpm run` пише в stdout, тому `.mcp.json` викликає `tsx` напряму;
          - API-роути, від яких залежить пакет (`GET /runs/:id` тощо);
          - POST review — fire-and-forget;
        - Read when: `README.md`, `../specs/M6-devdigest-mcp.md`, `../TESTING.md`, `INSIGHTS.md` (рядок як в інших пакетах).
      - `mcp/CLAUDE.md`: `cd mcp && ln -s AGENTS.md CLAUDE.md` (як `server/CLAUDE.md -> AGENTS.md`).
      - `mcp/INSIGHTS.md` **не** створюється вручну: INSIGHTS-файли пише лише skill `engineering-insights` (`init`/`add`), коли з'явиться перший запис. Рядок «Read INSIGHTS.md» в AGENTS лишається, як в інших пакетах.
    - Skills: —
    - Done when: `.mcp.json` — валідний JSON; `ls -l mcp/CLAUDE.md` показує `-> AGENTS.md`.
    - Verify: `node -e "JSON.parse(require('fs').readFileSync('.mcp.json','utf8'))"` (з кореня) · `ls -l mcp/CLAUDE.md`

13. **[ci] Workflow і тестова документація**
    - Files: `.github/workflows/mcp.yml` (new) · `TESTING.md` (edit) · `README.md` (edit — таблиця Testing & CI)
    - Change:
      - `mcp.yml` — копія структури `client.yml`:
        - `name: mcp`; `on.push.branches: [main]` і `on.pull_request`, обидва з `paths: ['mcp/**', '.mcp.json', '.github/workflows/mcp.yml']`;
        - `permissions: contents: read`; concurrency `mcp-${{ github.ref }}`;
        - job `tests` з `working-directory: mcp`;
        - кроки: `actions/checkout@v4`, `pnpm/action-setup@v4` (version 10), `actions/setup-node@v4` (node 22, `cache: pnpm`, `cache-dependency-path: mcp/pnpm-lock.yaml`), `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test`;
        - шапка-коментар: hermetic, fetch замоканий, без API/БД.
        - `server/**` у фільтр **не** входить (A2: немає аліасів).
      - `TESTING.md`:
        - рядок у Suite map: `| mcp | mcp/ | unit + in-memory MCP protocol + stdio smoke | vitest | mcp.yml | no |`;
        - абзац у «What each suite covers» (fetch замоканий, in-memory клієнт перевіряє список інструментів, схеми й annotations; stdio smoke перевіряє чистий stdout);
        - у «Running locally»: `cd mcp && pnpm test  # + pnpm typecheck`.
      - `README.md`: рядок у таблиці Testing & CI: `| mcp (MCP server, hermetic) | mcp.yml | no |`.
    - Skills: —
    - Done when: YAML валідний, документи оновлено.
    - Verify: `node -e "require('fs').readFileSync('.github/workflows/mcp.yml','utf8')"` (з кореня); візуальне порівняння з `client.yml`.

14. **[root/docs] Таблиця пакетів, README, dev.sh, синхронізація спеки**
    - Files: `AGENTS.md` (edit) · `README.md` (edit) · `scripts/dev.sh` (edit) · `specs/M6-devdigest-mcp.md` (edit)
    - Change:
      - `AGENTS.md`:
        - у таблицю Packages додати рядок `| \`mcp/\` | stdio MCP server \`devdigest\` (tools for coding agents), thin HTTP client of the API | pnpm |`;
        - у Rules змінити lockfiles на `pnpm: server, client, mcp`;
        - у Run додати рядок «MCP: `.mcp.json` starts `mcp/` for Claude Code; needs the API running — see `mcp/README.md`».
      - `README.md`:
        - Roadmap M4 → `` `devdigest-mcp` server ([`mcp/`](mcp/README.md), spec `specs/M6-devdigest-mcp.md`) · Blast Radius (reads `repo-intel`) `` (A10);
        - у переліку README пакетів додати `[\`mcp\`](mcp/README.md) (MCP tools)`;
        - Quick start, пункт 3: «installs deps in `server/`, `client/` and `mcp/`»;
        - у Useful scripts додати рядок `mcp/`: `start` · `test` · `typecheck`.
      - `scripts/dev.sh`: після `install_if_needed server` додати `[ "$DB_ONLY" -eq 0 ] && install_if_needed mcp` з коментарем «deps for the devdigest MCP server started by Claude Code via .mcp.json (not started here)».
        MCP-процес dev.sh **не** запускає: його запускає MCP-клієнт. `.env` для mcp не створюється (цикл `for dir in server client` не змінюється).
      - `specs/M6-devdigest-mcp.md` — синхронізувати з рішеннями (specs/README: «Update the spec in the same PR when the implementation diverges»):
        - Packages: `server/` (read-only `GET /runs/:id` + `RunDetail`, guard порожнього diff у `ReviewRunExecutor`);
        - Contract:
          - `get_conventions` → `{repo, total, conventions:[{rule, category, evidence?}], truncated?}`;
          - вихід review → `{run_id|null, status, verdict, summary?, score?, total_findings, findings, truncated?, hint?}`;
          - дефолт `DEVDIGEST_MCP_RUN_TIMEOUT_MS = 45000`;
          - розділ «Server API changes» → `GET /runs/:id`;
        - Open questions → «resolved» з посиланням на цей plan.
    - Skills: —
    - Done when: доку оновлено; `./scripts/dev.sh --help` працює; `bash -n scripts/dev.sh` без помилок.
    - Verify: `bash -n scripts/dev.sh && ./scripts/dev.sh --help` (з кореня)

15. **[user/main session] Ручна перевірка (AC1–AC7)**
    - Change (нічого не комітиться, лише перевірка):
      1. `cd server && pnpm db:migrate` → `./scripts/dev.sh --no-client` (API :3001, ключ провайдера агента і `GITHUB_TOKEN` налаштовані).
      2. Inspector: `npx @modelcontextprotocol/inspector mcp/node_modules/.bin/tsx mcp/src/index.ts` (з кореня):
         - 5 інструментів, схеми пласкі;
         - `list_agents` повертає seeded агентів (AC2);
         - `get_blast_radius` → `isError`;
         - зупинений API → `isError` «not reachable» (AC6).
      3. Claude Code: `claude` у корені → схвалити `.mcp.json` → `/mcp` показує `devdigest` connected з 5 інструментами (AC1). `/context` показує вартість сервера лише як назви та instructions, а не повні схеми (AC1).
      4. Імпортувати в UI реальний repo і PR, але **не відкривати** сторінку PR. Тоді `run_agent_on_pr("<owner/name>", <n>, "General Reviewer")` → findings по реальному diff; у логах API **немає** «0 changed file(s)» (AC3).
         Якщо отримано `status:"running"` → `get_findings(run_id)` через хвилину дає той самий verdict (AC4). Записати фактичну тривалість run (для OQ «45 с»).
      5. `get_findings` з `severity_min` і `limit`; `get_conventions` для repo з accepted і без conventions (AC5); невідомі repo / PR / agent (AC6).
      6. Перевірити, що `.mcp.json` стартує, коли `claude` запущено в корені (A9). Якщо ні — застосувати fallback із Risks.
    - Done when: кожен AC1–AC7 позначено як пройдений у звіті PR; відхилення занесено в Open questions або spec.

## Contract changes
- **Новий** `RunDetail` (`server/src/vendor/shared/contracts/run-detail.ts`) = `RunSummary.extend({ pr_id: z.string().nullable() })`, експорт через barrel. Client mirror needed: **no** (client не використовує).
- **Новий endpoint** `GET /runs/:id` → `200 RunDetail` (workspace-scoped), `404 {error:{code:'not_found',…}}`, `422` на не-uuid. Client mirror needed: **no**.
- **MCP-контракт (новий, `mcp/src/tools/output-schemas.ts`):** 5 інструментів за спекою з уточненнями A4–A6 (`run_id` nullable, `total_findings`, `hint`, `category` замість `title`). Спека оновлюється в кроці 14.
- Наявні контракти (`RunSummary`, `ReviewRecord`, `ConventionList`, `ReviewRunResponse`) **не змінюються**.

## Tests
- New / edited:
  - `server/test/contracts.test.ts` — `RunDetail` приймає nullable `pr_id` і вимагає поле.
  - `server/test/reviews.it.test.ts` — `GET /runs/:id` після завершеного run: `pr_id`, `status`, `findings_count`, `agent_name`; 404 для невідомого id.
  - `server/test/routes-smoke.test.ts` — 422 на не-uuid `:id` (без БД).
  - `server/test/reviews.it.test.ts` — порожній diff: run `failed` з `EMPTY_DIFF_ERROR`, `tokens_in === 0`, review не створено (крок 2.1).
  - `mcp/test/config.test.ts` — дефолти, порожні значення, межі timeout, протокол URL, loopback.
  - `mcp/test/api-client.test.ts` — парсинг, envelope помилок, unreachable / invalid_response, тіло POST, без Origin.
  - `mcp/test/format.test.ts` — сортування / фільтри / dismissed / limit; **бюджет 50 findings < 5k токенів** (AC4).
  - `mcp/test/resolve.test.ts` — lookup repo / PR / agent, case-insensitive, неоднозначність, тексти з наступним кроком.
  - `mcp/test/errors.test.ts` — усі гілки `errorMessage`, без stack (AC6).
  - `mcp/test/list-agents.test.ts`, `get-conventions.test.ts`, `get-blast-radius.test.ts`, `get-findings.test.ts`, `run-agent-on-pr.test.ts` — успіх і шляхи помилок кожного інструмента з моканим `fetch` (AC8), зокрема timeout / progress / abort / порожній diff / 429 / failed run.
  - `mcp/test/server.test.ts` — in-memory MCP-клієнт: 5 інструментів, пласкі input-схеми, outputSchema, annotations, instructions ≤ 4 рядки, валідація structuredContent, `isError` без протокольної помилки, progress (AC1, AC8).
  - `mcp/test/stdio.test.ts` — реальний stdio-процес без API: list + `isError`, чистий stdout (AC7).
  - `mcp/test/no-stdout.test.ts` — у `src/` немає `console.log` / `process.stdout` (AC7).
- Run:
  - server:
    - `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm arch:check`
    - `DOCKER_HOST=unix:///Users/sergey/.colima/default/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run test/reviews.it.test.ts`
  - reviewer-core: `cd reviewer-core && npm run typecheck && npm test`
  - mcp: `cd mcp && pnpm typecheck && pnpm test`
  - client: не змінюється, запускати не треба.
  - Ручна перевірка: крок 15 (MCP Inspector, Claude Code `/mcp` + `/context`, реальний run).

## Definition of Done (↔ acceptance criteria спеки)
| AC | Що підтверджує | Кроки |
|---|---|---|
| 1. `claude` бачить 5 інструментів `devdigest`; `/context` = назви + instructions | `.mcp.json`, `server.test.ts` (5 назв, instructions ≤ 4 рядки, без `alwaysLoad`), ручна перевірка `/mcp` + `/context` | 11, 12, 15.3 |
| 2. `list_agents` повертає seeded агентів | `list-agents.test.ts` + Inspector на seeded БД | 8, 15.2 |
| 3. `run_agent_on_pr` на PR, який не відкривали в UI, дає findings по реальному diff | `GET /pulls/:id` перед POST (`run-agent-on-pr.test.ts` перевіряє порядок викликів); серверний guard порожнього diff (`reviews.it.test.ts`: failed без токенів LLM); ручний run без «0 changed file(s)» | 2.1, 10, 15.4 |
| 4. `get_findings(run_id)` = результат run; фільтри та `limit`; 50 findings < ~5k токенів | `GET /runs/:id` (крок 2), `get-findings.test.ts`, бюджетний тест у `format.test.ts`, ручне порівняння | 2, 7, 9, 15.4–5 |
| 5. `get_conventions` повертає accepted; без них — `isError` з наступним кроком | `get-conventions.test.ts` + ручна перевірка | 8, 15.5 |
| 6. Невідомі repo / PR / agent, API down, run failed → `isError` з наступним кроком, без stack | `errors.test.ts`, `resolve.test.ts`, тести інструментів, stdio smoke | 7–11, 15.2, 15.5 |
| 7. У stdout лише протокол | `log()` → stderr, `no-stdout.test.ts`, `stdio.test.ts` (`onerror` не викликано), `.mcp.json` без `pnpm run` | 5, 11, 12 |
| 8. Unit-тести (mock HTTP) усіх інструментів, in-memory тест списку і схем, typecheck | `mcp/test/*`, CI `mcp.yml` зелений | 6–11, 13 |
| Пакет оформлено | `mcp/AGENTS.md` + симлінк `CLAUDE.md`, рядок у root `AGENTS.md`, README (roadmap, тести, quick start), `TESTING.md`, `mcp/.env.example`, dev.sh, спека синхронізована | 12–14 |
| Сервер не деградував | server typecheck + unit + `reviews.it.test.ts`, `arch:check` = 14, reviewer-core typecheck | 1, 2 |

## Risks
- **Tool timeout MCP-клієнта < бюджету очікування.** Без `resetTimeoutOnProgress` клієнт TS SDK обриває запит через 60 с. Таймаут Claude Code задається `MCP_TOOL_TIMEOUT`. Mitigation: дефолт 45 с (A3) + fallback `running` + `get_findings`; у README описано, як підняти обидва значення разом.
- **Відносний шлях у `.mcp.json` (A9).** Якщо `claude` запускають не з кореня, `mcp/node_modules/.bin/tsx` не знайдеться. Mitigation: перевірка в кроці 15.6. Fallback (лише за згоди користувача): `"command": "sh", "args": ["-c", "cd \"$(git rev-parse --show-toplevel)/mcp\" && exec node_modules/.bin/tsx src/index.ts"]`.
- **`GET /repos/:id/pulls` має побічні ефекти й повільний з GitHub-токеном.** Він синхронізує список PR з GitHub (upsert) і робить до 10 detail-запитів backfill, тож lookup PR може тривати кілька секунд. Mitigation: `REQUEST_TIMEOUT_MS = 30000`; поведінка така сама, як в UI. Окремий роут «PR за номером» не додаємо (lookup не відсутній, лише повільний). Якщо стане проблемою — Open question.
- **`GET /pulls/:id` мовчки падає назад на збережені файли без GitHub-токена.** Mitigation: серверний guard A8 (крок 2.1): порожній diff → failed run з `EMPTY_DIFF_ERROR` без витрат на LLM; MCP повертає цей текст як `isError`.
- **Дрейф схем відповідей (A2).** Зміна форми API ламає `mcp/` лише в runtime. Mitigation: толерантні мінімальні схеми, `invalid_response` → `isError` «out of sync», `mcp/AGENTS.md` перелічує роути, від яких залежить пакет. Архітектурному рев'юеру — перевірити прийнятність.
- **Обидві копії виходу (structuredContent + text) можуть потрапити в контекст.** Mitigation: `MAX_OUTPUT_CHARS = 12000` на копію (≈ 3k токенів); фактичну вартість перевірити в кроці 15.
- **Валідація structuredContent для `isError` у SDK.** Якщо конкретна версія SDK вимагає structuredContent і для `isError`, помилкові результати зламаються. Mitigation: `server.test.ts` перевіряє це явно на встановленій версії. Якщо падає — `errorResult` додає мінімальний валідний structuredContent лише там, де він потрібен, і це фіксується в Risks PR.
- **Rate limit 10/хв на POST review.** Mitigation: 429 → `isError` «wait a minute».
- **Застарілий JSDoc** у `contracts/review-api.ts` («synchronous run») вводить в оману. Mitigation: plan на нього не спирається. Виправлення коментаря — поза скоупом (не змінюємо наявні контракти); див. Open questions.
- **INSIGHTS server 2026-11-28 про conventions застарів** (код має `status`). Mitigation: plan спирається на код; додається коментар `contradicted` у server INSIGHTS.
- **`set -e` у dev.sh:** конструкція `[ … ] && install_if_needed mcp` вже використовується в скрипті для client і не перериває його, коли умова хибна. Mitigation: `bash -n` + `--help` у кроці 14 і повний запуск у кроці 15.1.

## Open questions
- Дефолт очікування 45 с замалий для реальних run? — **Default: 45000.** Після кроку 15.4 (фактична тривалість) користувач може підняти до 120000 разом з `MCP_TOOL_TIMEOUT`.
- Формат рядка M4 у README roadmap — **Default: A10** (посилання на `mcp/` і спеку, без позначки «done», бо інші завершені milestones теж не позначені).
- Дозволяти запуск disabled-агентів через MCP? — **Default: так** (як сервер), `enabled` видно в `list_agents`.
- Показувати dismissed findings у `get_findings`? — **Default: ні.**
- Виправити JSDoc `ReviewRunResponse` у `contracts/review-api.ts` (лише коментар) у цьому PR? — **Default: ні**, окремий дрібний PR.
- Чи додати окремий легкий роут «PR за номером», якщо lookup через `GET /repos/:id/pulls` виявиться надто повільним у кроці 15? — **Default: ні**, повернутися за фактом вимірювання.

## Handoff to reviewers
- Architecture:
  - `server/src/modules/reviews/{routes.ts,service.ts,repository.ts,repository/run.repo.ts}` — новий шлях routes → service → facade → `run.repo` без Drizzle у routes, фільтр `workspaceId`, `arch:check` = 14.
  - `server/src/vendor/shared/contracts/run-detail.ts` — новий файл замість зміни `RunSummary`; client mirror свідомо не потрібен.
  - `mcp/` — відсутність імпортів з інших пакетів (A2) і власні response-схеми замість `@devdigest/shared` (прийнятність дрейф-ризику).
  - Шари `tools/*` → `api/client.ts`, чисті `format.ts` / `resolve.ts`, DI через `ToolDeps` (без глобального стану), композиція в `server.ts` / `index.ts`.
  - `.mcp.json` (відносні шляхи), `scripts/dev.sh`, `mcp.yml` path-фільтр без `server/**`.
- Security:
  - `GET /runs/:id` — tenancy (`workspaceId`), uuid-валідація, жодних нових полів із секретами (`error` run — текст помилки провайдера, вже віддається через `/pulls/:id/runs`).
  - `mcp/src/config.ts` — `DEVDIGEST_API_URL` лише http(s), попередження для не-loopback (API без auth); жодних секретів у `.mcp.json` / `.env.example`.
  - `mcp/src/api/client.ts` — у шляхи підставляються лише ids з відповідей API (`encodeURIComponent`) або валідовані uuid / int. Рядки користувача (`repo`, `agent`) лише порівнюються зі списками, у URL не потрапляють. Таймаут запитів 30 с, без Origin.
  - `run_agent_on_pr` — єдиний інструмент, що пише і витрачає гроші (annotations `openWorldHint: true`, `readOnlyHint: false`); rate limit сервера 10/хв.
  - Вміст findings / summary / conventions походить від LLM і тексту PR (недовірений). Він повертається coding-агенту як дані — вектор prompt injection у клієнта; розглянути, чи потрібна позначка «untrusted content» в описі чи виході.
  - Обрізання виходу й відсутність stack traces / внутрішніх шляхів у `isError`.
