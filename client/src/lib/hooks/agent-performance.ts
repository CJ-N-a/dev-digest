/* hooks/agent-performance.ts — the dashboard and the agent's Stats tab (SPEC-03).
   `query` is the period as an API query string, e.g. "period=30d". */
"use client";

import { useQuery } from "@tanstack/react-query";
import type { AgentPerformanceReport, AgentStatsReport } from "@devdigest/shared";
import { api } from "../api";

export function useAgentPerformance(query: string) {
  return useQuery({
    queryKey: ["agent-performance", query],
    queryFn: () => api.get<AgentPerformanceReport>(`/agents/performance?${query}`),
  });
}

export function useAgentStats(agentId: string, query: string) {
  return useQuery({
    queryKey: ["agent-stats", agentId, query],
    queryFn: () => api.get<AgentStatsReport>(`/agents/${agentId}/stats?${query}`),
  });
}
