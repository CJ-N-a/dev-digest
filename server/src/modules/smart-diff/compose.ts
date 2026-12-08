import type { Container } from '../../platform/container.js';
import { GetSmartDiff } from './application-services/get-smart-diff.js';
import { DrizzleSmartDiffReader } from './infrastructure/smart-diff.drizzle-reader.js';

/** Composition root of the smart-diff module: the only file that sees Container. */
export function composeSmartDiff(c: Container) {
  return { getSmartDiff: new GetSmartDiff(new DrizzleSmartDiffReader(c.db)) };
}
