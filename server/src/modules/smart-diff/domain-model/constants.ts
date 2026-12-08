import type { SmartDiffRole } from '@devdigest/shared';

/** Display order of the role groups (equals `SmartDiffRole.options`; pinned by a test). */
export const SMART_DIFF_ROLE_ORDER = ['core', 'tests', 'wiring', 'docs', 'boilerplate'] as const satisfies readonly SmartDiffRole[];

/** Role of a file that matches no rule. */
export const DEFAULT_ROLE = 'core' as const satisfies SmartDiffRole;

/**
 * Path rules, checked in order, first match wins. Paths are normalised first
 * (`/` separators, no leading `./`). Glob semantics follow gitignore: a pattern
 * without `/` matches the basename in any directory; `dist/`, `build/`, `docs/`
 * match that segment at any depth; `e2e/`, `.github/`, `.claude/` are root-anchored.
 */
export const CLASSIFY_RULES: readonly { role: Exclude<SmartDiffRole, 'core'>; patterns: readonly RegExp[] }[] = [
  {
    role: 'boilerplate',
    patterns: [
      /** `*.lock` */
      /\.lock$/,
      /** `pnpm-lock.yaml` */
      /(^|\/)pnpm-lock\.yaml$/,
      /** `package-lock.json` */
      /(^|\/)package-lock\.json$/,
      /** `yarn.lock` */
      /(^|\/)yarn\.lock$/,
      /** `dist/**` */
      /(^|\/)dist\//,
      /** `build/**` */
      /(^|\/)build\//,
      /** `__snapshots__/**` */
      /(^|\/)__snapshots__\//,
      /** `*.snap` */
      /\.snap$/,
      /** `*.generated.*` */
      /(^|\/)[^/]*\.generated\.[^/]+$/,
      /** `*.min.js` */
      /\.min\.js$/,
    ],
  },
  {
    role: 'tests',
    patterns: [
      /** `*.test.ts` / `*.test.tsx` (also `*.it.test.ts`) */
      /\.test\.tsx?$/,
      /** `*.spec.ts` / `*.spec.tsx` */
      /\.spec\.tsx?$/,
      /** `test/**` */
      /(^|\/)test\//,
      /** `tests/**` */
      /(^|\/)tests\//,
      /** `__tests__/**` */
      /(^|\/)__tests__\//,
      /** `e2e/**` (root-anchored) */
      /^e2e\//,
    ],
  },
  {
    role: 'wiring',
    patterns: [
      /** `index.ts` / `index.js` */
      /(^|\/)index\.(ts|js)$/,
      /** `*.config.*` */
      /(^|\/)[^/]*\.config\.[^/]+$/,
      /** `tsconfig*.json` */
      /(^|\/)tsconfig[^/]*\.json$/,
      /** `.eslintrc*` */
      /(^|\/)\.eslintrc[^/]*$/,
      /** dotenv files (`.env*`) */
      /(^|\/)\.env[^/]*$/,
      /** `docker-compose*.yml` */
      /(^|\/)docker-compose[^/]*\.yml$/,
      /** `.github/**` (root-anchored) */
      /^\.github\//,
      /** `.claude/**` (root-anchored) */
      /^\.claude\//,
      /** `package.json` */
      /(^|\/)package\.json$/,
    ],
  },
  {
    role: 'docs',
    patterns: [
      /** `*.md` */
      /\.md$/,
      /** `docs/**` */
      /(^|\/)docs\//,
      /** `README*` */
      /(^|\/)README[^/]*$/,
      /** `CHANGELOG*` */
      /(^|\/)CHANGELOG[^/]*$/,
      /** `LICENSE` */
      /(^|\/)LICENSE$/,
    ],
  },
];
