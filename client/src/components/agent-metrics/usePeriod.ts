"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { formatRange, parsePeriod, toApiQuery, withPeriod, type Period } from "./period";

/** The period from the address, and what the screens need from it. */
export function usePeriod() {
  const t = useTranslations("agentPerformance");
  const search = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const params = new URLSearchParams(search.toString());
  const period = parsePeriod(params);
  return {
    period,
    query: toApiQuery(period),
    /** For use in a sentence: "the last 30 days". */
    label: period.kind === "custom" ? formatRange(period) : t(`period.sentence.${period.kind}`),
    setPeriod: (next: Period) => router.replace(`${pathname}?${withPeriod(params, next)}`, { scroll: false }),
  };
}
