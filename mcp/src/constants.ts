// Server identity and wait budget.
export const SERVER_NAME = 'devdigest';
export const SERVER_VERSION = '0.1.0';
export const DEFAULT_API_URL = 'http://127.0.0.1:3001';
export const DEFAULT_RUN_TIMEOUT_MS = 45_000;
export const MIN_RUN_TIMEOUT_MS = 5_000;
export const MAX_RUN_TIMEOUT_MS = 600_000;
export const POLL_INTERVAL_MS = 2_000;
export const REQUEST_TIMEOUT_MS = 30_000;

// Output limits.
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 50;
export const MAX_OUTPUT_CHARS = 12_000;
export const TITLE_MAX_CHARS = 160;
export const MESSAGE_MAX_CHARS = 280;
export const SUGGESTION_MAX_CHARS = 200;
export const SUMMARY_MAX_CHARS = 600;
export const DESCRIPTION_MAX_CHARS = 160;
export const MAX_CONVENTIONS = 50;
export const MAX_LISTED_CHOICES = 10;

/** Order = rank (most severe first). */
export const SEVERITIES = ['CRITICAL', 'WARNING', 'SUGGESTION'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const VERDICTS = ['request_changes', 'approve', 'comment'] as const;

export const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
