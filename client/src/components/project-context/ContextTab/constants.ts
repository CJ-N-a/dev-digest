/** The agent's total above this many estimated tokens shows a warning (AC-40; 20,000 itself does not). */
export const WARN_TOKENS_ABOVE = 20_000;

/** Keys on a focused drag handle that reorder by one position. */
export const REORDER_KEYS: Record<string, number> = { ArrowUp: -1, ArrowDown: 1 };

/** Keyboard reorder saves wait this long after the last key press, so only the final order is sent. */
export const REORDER_SAVE_DEBOUNCE_MS = 300;

/** The only strategy that sends the documents once; every other one may repeat them. */
export const SINGLE_REQUEST_STRATEGY = "single-pass";
