/** Conventions Extractor tuning — see specs/M3-conventions-extractor.md. */

/** Top-ranked source files sampled by `repoIntel.getConventionSamples`. */
export const SAMPLE_FILES = 12;

/** Byte caps on what goes into the single extraction prompt. */
export const CONFIG_MAX_CHARS = 8_000;
export const SOURCE_MAX_CHARS = 12_000;
export const PROMPT_MAX_CHARS = 100_000;
/** Max config files added on top of the sampled sources. */
export const MAX_CONFIG_FILES = 8;

/**
 * Config files looked up at the repo root and at the root of every top-level
 * folder that holds a sampled file (monorepos keep tsconfig per package).
 */
export const CONFIG_FILE_NAMES = [
  'eslint.config.js',
  'eslint.config.mjs',
  'eslint.config.cjs',
  'eslint.config.ts',
  '.eslintrc',
  '.eslintrc.json',
  '.eslintrc.js',
  '.eslintrc.cjs',
  '.eslintrc.yml',
  'tsconfig.json',
  '.prettierrc',
  '.prettierrc.json',
  '.prettierrc.js',
  '.prettierrc.cjs',
  '.prettierrc.yml',
  'prettier.config.js',
  'prettier.config.mjs',
  'prettier.config.cjs',
  '.editorconfig',
] as const;

/** Name of the structured-output schema (the mock LLM keys fixtures by it). */
export const EXTRACTION_SCHEMA_NAME = 'ConventionExtraction';

export const LLM_TIMEOUT_MS = 120_000;
export const LLM_TEMPERATURE = 0.2;

/** A one-line snippet may match part of a line, but only if it is this long. */
export const MIN_PARTIAL_SNIPPET_CHARS = 12;

/** Default name of the skill built from accepted conventions. */
export const DEFAULT_SKILL_NAME = 'repo-conventions';

export const EXTRACTION_SYSTEM_PROMPT = `You extract the house conventions of ONE code repository: the rules this team follows that a new contributor must learn (naming, file/module layout, error handling, data access, API layer, state, styling, testing helpers).

Rules for every candidate:
- It must be specific to THIS repo and visible in the files below. No generic advice ("write clean code", "use meaningful names").
- "rule" is one imperative or descriptive sentence a reviewer can check in a diff.
- "category" is 1-3 lowercase words (e.g. "error handling", "api layer", "naming").
- "evidence_path" is the exact path of ONE of the files below, as written after "### ".
- "evidence_snippet" is copied VERBATIM from that file: 1-10 consecutive lines, no ellipsis, no edits, no markdown fences.
- "confidence" (0..1): how sure you are this is a deliberate team rule and not a one-off.

Return at most 12 candidates, strongest first. Return fewer rather than invent.`;
