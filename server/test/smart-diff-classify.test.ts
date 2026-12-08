import { describe, it, expect } from 'vitest';
import { SmartDiffRole } from '@devdigest/shared';
import { classifyFile } from '../src/modules/smart-diff/domain-model/classify.js';
import { SMART_DIFF_ROLE_ORDER } from '../src/modules/smart-diff/domain-model/constants.js';

const TABLE: [string, SmartDiffRole][] = [
  // disputed
  ['__tests__/__snapshots__/x.snap', 'boilerplate'],
  ['.claude/skills/security/SKILL.md', 'wiring'],
  ['e2e/README.md', 'tests'],
  ['package.json', 'wiring'],
  ['server/package.json', 'wiring'],
  // boilerplate
  ['pnpm-lock.yaml', 'boilerplate'],
  ['server/pnpm-lock.yaml', 'boilerplate'],
  ['package-lock.json', 'boilerplate'],
  ['yarn.lock', 'boilerplate'],
  ['Cargo.lock', 'boilerplate'],
  ['dist/server.js', 'boilerplate'],
  ['build/app.js', 'boilerplate'],
  ['server/dist/a.js', 'boilerplate'],
  ['client/build/x.js', 'boilerplate'],
  ['src/build/plan.ts', 'boilerplate'],
  ['src/__snapshots__/a.ts.snap', 'boilerplate'],
  ['x.snap', 'boilerplate'],
  ['src/api.generated.ts', 'boilerplate'],
  ['vendor/jquery.min.js', 'boilerplate'],
  // tests
  ['server/test/pulls-status.test.ts', 'tests'],
  ['server/test/reviews.it.test.ts', 'tests'],
  ['src/a.test.tsx', 'tests'],
  ['src/a.spec.ts', 'tests'],
  ['src/a.spec.tsx', 'tests'],
  ['pkg/tests/helper.ts', 'tests'],
  ['src/__tests__/a.ts', 'tests'],
  ['e2e/specs/05-pr-diff.flow.json', 'tests'],
  // wiring
  ['server/src/modules/index.ts', 'wiring'],
  ['lib/index.js', 'wiring'],
  ['server/vitest.config.ts', 'wiring'],
  ['client/next.config.mjs', 'wiring'],
  ['tsconfig.json', 'wiring'],
  ['server/tsconfig.build.json', 'wiring'],
  ['.eslintrc.cjs', 'wiring'],
  ['.env.example', 'wiring'],
  ['server/.env.example', 'wiring'],
  ['docker-compose.yml', 'wiring'],
  ['docker-compose.e2e.yml', 'wiring'],
  ['.github/workflows/server-unit.yml', 'wiring'],
  ['.claude/settings.json', 'wiring'],
  // docs
  ['README.md', 'docs'],
  ['server/README.md', 'docs'],
  ['specs/M5-smart-diff.md', 'docs'],
  ['docs/agent-prompts/README.md', 'docs'],
  ['docs/diagram.png', 'docs'],
  ['server/docs/diagram.png', 'docs'],
  ['CHANGELOG.md', 'docs'],
  ['README', 'docs'],
  ['LICENSE', 'docs'],
  // core
  ['server/src/modules/pulls/status.ts', 'core'],
  ['client/src/components/diff-viewer/FileCard/FileCard.tsx', 'core'],
  ['src/components/Button/index.tsx', 'core'],
  // normalisation
  ['./src/a.ts', 'core'],
  ['server\\test\\a.test.ts', 'tests'],
];

describe('classifyFile', () => {
  it.each(TABLE)('%s -> %s', (path, role) => {
    expect(classifyFile(path)).toBe(role);
  });

  it('display order constant equals the SmartDiffRole contract', () => {
    expect([...SMART_DIFF_ROLE_ORDER]).toEqual(SmartDiffRole.options);
  });
});
