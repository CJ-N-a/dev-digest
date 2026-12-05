import type { PromptLogRecord } from '../../../platform/prompt-log.js';
import type { ChatMessage, IntentClassification, Provider } from '@devdigest/shared';
import type { ChangedFileOutline, PrIntent } from '../domain-model/intent.js';

/** Stored intent per PR. Every method is workspace-scoped (via the PR). */
export interface PrIntentStore {
  get(workspaceId: string, prId: string): Promise<PrIntent | undefined>;
  /** Insert or replace the PR's intent; `createdAt` is set by the store (= derived at). */
  upsert(workspaceId: string, intent: Omit<PrIntent, 'createdAt'>): Promise<PrIntent>;
}

export interface PullSnapshot {
  id: string;
  number: number;
  title: string;
  body: string | null;
  headSha: string;
  repo: { owner: string; name: string };
}

/** Read side over the PR tables (workspace-scoped). */
export interface PullSnapshotReader {
  getPull(workspaceId: string, prId: string): Promise<PullSnapshot | undefined>;
  /** Changed files as path + hunk headers only (change bodies never leave the reader). */
  listChangedFiles(workspaceId: string, prId: string): Promise<ChangedFileOutline[]>;
}

export type FetchedText =
  | { status: 'ok'; title?: string; text: string }
  | { status: 'unavailable'; note: string };

/** GitHub-backed source reads. Notes on `unavailable` are fixed strings (no raw error text). */
export interface IntentSourceFetcher {
  getIssue(repo: { owner: string; name: string }, n: number): Promise<FetchedText>;
  readFile(repo: { owner: string; name: string }, path: string, ref: string): Promise<FetchedText>;
}

export interface FeatureModelResolver {
  resolve(workspaceId: string): Promise<{ provider: Provider; model: string }>;
}

export interface IntentClassifier {
  classify(req: {
    provider: Provider;
    model: string;
    messages: ChatMessage[];
    sessionId: string;
  }): Promise<{
    data: IntentClassification;
    tokensIn: number;
    tokensOut: number;
    costUsd: number | null;
  }>;
}

/** Structural subset of the run logger; `RunLogger` satisfies it. */
export interface IntentLog {
  info(msg: string, data?: unknown): void;
  tool(msg: string, data?: unknown): void;
  result(msg: string, data?: unknown): void;
  error(msg: string, data?: unknown): void;
  /** M4.1 — emit one structured `prompt.assembled` record (metadata only). */
  promptAssembled?(record: PromptLogRecord): void;
}

/** Epoch milliseconds, injected so durations are testable. */
export type Clock = () => number;
