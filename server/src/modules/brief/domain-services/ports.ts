import type { BriefModelOutput, ChatMessage, Provider, Severity } from '@devdigest/shared';
import type { BlastRadiusView } from '../../blast/domain-model/blast-radius.js';
import type { PrIntent } from '../../intent/domain-model/intent.js';
import type { FindingAnchor, ReviewFindings } from '../../smart-diff/domain-model/smart-diff.js';
import type { PrBriefEntity } from '../domain-model/brief.js';

/** Stored brief per PR. Every method is workspace-scoped (via the PR). */
export interface PrBriefStore {
  get(workspaceId: string, prId: string): Promise<PrBriefEntity | undefined>;
  /** Replace the PR's brief in one atomic write; unknown or foreign PR → `NotFoundError`. */
  replace(workspaceId: string, brief: PrBriefEntity): Promise<void>;
}

export interface BriefPull {
  id: string;
  number: number;
  title: string;
  body: string | null;
  headSha: string;
  repo: { owner: string; name: string };
}

export interface BriefFile {
  path: string;
  additions: number;
  deletions: number;
  /** Unified patch; stays between the reader and range extraction, never reaches the prompt. */
  patch: string | null;
}

/** A finding as the brief sees it: anchor plus severity and title only. */
export interface BriefFinding extends FindingAnchor {
  severity: Severity;
  title: string;
}

/** Read side over the PR tables (workspace-scoped). */
export interface BriefPullReader {
  getPull(workspaceId: string, prId: string): Promise<BriefPull | undefined>;
  listFiles(workspaceId: string, prId: string): Promise<BriefFile[]>;
  /** Every review of the PR, any kind, with finding anchors, severity and title. */
  listReviewFindings(workspaceId: string, prId: string): Promise<ReviewFindings<BriefFinding>[]>;
}

/** Saved intent of a PR (`DrizzlePrIntentStore` fits). */
export interface BriefIntentSource {
  get(workspaceId: string, prId: string): Promise<PrIntent | undefined>;
}

/** Blast radius of a PR; may throw, which the brief records as missing. */
export interface BriefBlastSource {
  read(workspaceId: string, prId: string): Promise<BlastRadiusView>;
}

export interface BriefModelResolver {
  resolve(workspaceId: string): Promise<{ provider: Provider; model: string }>;
}

export interface BriefModel {
  /** Resolves the provider (throws `ConfigError` without a key) before anything else runs. */
  ensureReady(provider: Provider): Promise<void>;
  generate(req: {
    provider: Provider;
    model: string;
    messages: ChatMessage[];
    sessionId: string;
  }): Promise<{
    data: BriefModelOutput;
    tokensIn: number;
    tokensOut: number;
    costUsd: number | null;
  }>;
}

/** Structural subset of the request logger. */
export interface BriefLog {
  info(msg: string, data?: unknown): void;
  error(msg: string, data?: unknown): void;
}

/** Epoch milliseconds, injected so times are testable. */
export type Clock = () => number;
