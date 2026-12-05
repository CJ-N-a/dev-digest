import type { CollectedIntentSources } from './collect-intent-sources.js';
import type { BuiltIntentPrompt } from './intent-prompt.js';
import { sha256_12, type PromptLogVerbose } from '../../../platform/prompt-log.js';

/**
 * Log data for the collected sources. Default: kind/status/size only — refs
 * (issue numbers, doc paths) and hashes appear in verbose mode (local dev) only.
 */
export function sourcesLogData(c: CollectedIntentSources, verbose = false) {
  return c.sources.map((s) => {
    const base = { kind: s.kind, status: s.status, chars: s.chars };
    if (!verbose) return base;
    const text = c.texts.find((t) => t.kind === s.kind && t.ref === s.ref)?.text;
    const hashed =
      text !== undefined
        ? sha256_12(text)
        : s.kind === 'files' && s.status === 'ok'
          ? sha256_12(JSON.stringify(c.files))
          : null;
    return { ...base, ref: s.ref, sha256_12: hashed };
  });
}

/** Verbose extras of the `prompt.assembled` record: refs, per-section hashes, short previews. */
export function intentVerboseExtras(built: BuiltIntentPrompt): PromptLogVerbose {
  const sha: NonNullable<PromptLogVerbose['sha256_12']> = {};
  for (const [name, text] of Object.entries(built.texts)) {
    sha[name as keyof typeof sha] = sha256_12(text);
  }
  return {
    refs: built.refs,
    sha256_12: sha,
    ...(built.texts.system !== undefined ? { preview: { system: built.texts.system } } : {}),
  };
}
