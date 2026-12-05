/** What a use case needs from the request: the tenant, plus M4.1 log context. */
export interface IntentContext {
  workspaceId: string;
  /** Id tying the HTTP request, the review run and its LLM calls together (logs only). */
  correlationId?: string;
  /** Effective verbose prompt logging (local dev only), from AppConfig. */
  promptLogVerbose?: boolean;
}
