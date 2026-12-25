/* Test helper: render with a fresh React Query client, the toast provider and
   the namespaces imported below. Pair with `vi.mock("@/lib/api")` to
   assert request payloads through the real hooks. */
import React from "react";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { ToastProvider } from "@/lib/toast";
import skills from "../../messages/en/skills.json";
import agents from "../../messages/en/agents.json";
import conventions from "../../messages/en/conventions.json";
import prReview from "../../messages/en/prReview.json";
import shell from "../../messages/en/shell.json";
import blast from "../../messages/en/blast.json";
import context from "../../messages/en/context.json";
import brief from "../../messages/en/brief.json";
import agentPerformance from "../../messages/en/agentPerformance.json";

export function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ skills, agents, conventions, prReview, shell, blast, context, brief, agentPerformance }}>
        <ToastProvider>{children}</ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
  const result = render(ui, { wrapper });
  return { ...result, qc };
}
