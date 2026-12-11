import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

describe('stdout is reserved for the MCP protocol', () => {
  it('no console.log/info/debug or process.stdout in src/', () => {
    const offenders = files(path.resolve('src')).filter((f) =>
      /console\.(log|info|debug)|process\.stdout/.test(fs.readFileSync(f, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
