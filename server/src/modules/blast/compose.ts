import type { Container } from '../../platform/container.js';
import type { PinoLike } from '../../platform/run-logger.js';
import { MAX_CALLERS_PER_SYMBOL } from '../repo-intel/constants.js';
import { GetBlastRadius } from './application-services/get-blast-radius.js';
import type { BlastLog } from './domain-services/ports.js';
import { DrizzleBlastPullReader } from './infrastructure/blast-pull.drizzle-reader.js';

/** Composition root of the blast module: the only file that sees Container. */
export function composeBlast(c: Container) {
  return {
    getBlastRadius: new GetBlastRadius(new DrizzleBlastPullReader(c.db), c.repoIntel, MAX_CALLERS_PER_SYMBOL),
  };
}

export function blastLogFromPino(base: PinoLike): BlastLog {
  return { info: (msg, data) => base.info(data, msg) };
}
