/**
 * Review module constants.
 */

/**
 * Studio review strategy. 'single-pass' = send the WHOLE diff in ONE LLM call.
 * We deliberately do NOT use 'auto'/map-reduce by default: map-reduce makes one
 * call PER FILE, which is slow and fragile (any single file's transient 5xx
 * fails the entire run) and unnecessary — the whole diff already fits the
 * model's context.
 */
export const REVIEW_STRATEGY = 'single-pass' as const;

/** Error stored on runs that start against a PR with no changed files (no LLM call is made). */
export const EMPTY_DIFF_ERROR =
  'PR diff is empty — no changed files to review. Sync the PR (GitHub token in Settings, open the PR in DevDigest) and retry.';
