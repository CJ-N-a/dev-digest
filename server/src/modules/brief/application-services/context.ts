/** What a use case needs from the request: the tenant, plus a log correlation id. */
export interface BriefContext {
  workspaceId: string;
  /** Id tying the HTTP request and its log lines together (logs only). */
  correlationId?: string;
}
