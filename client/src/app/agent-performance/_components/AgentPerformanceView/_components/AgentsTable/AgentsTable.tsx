/* AgentsTable — one row per agent, sortable, with details below an opened row.
   Agents with few decisions are marked and never lead the accept-rate order. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Icon, SectionLabel } from "@devdigest/ui";
import { MIN_ACCEPT_DECISIONS, type AgentPerformanceRow } from "@devdigest/shared";
import { acceptColor, formatRate, NO_VALUE } from "@/app/skills/_lib/stats-format";
import {
  decisionsOf,
  formatDateTime,
  formatDuration,
  isSmallSample,
  MetricsDetails,
  withPeriod,
  type Period,
} from "@/components/agent-metrics";
import { formatCost } from "@/components/run-cost";
import { timeAgo } from "@/lib/time-ago";
import { DEFAULT_SORT, nextSort, sortRows, type SortKey } from "./helpers";
import { s } from "./styles";

const COLUMNS: SortKey[] = ["agent", "runs", "avgCost", "avgDuration", "acceptRate", "lastRun"];

export function AgentsTable({ rows, period }: { rows: AgentPerformanceRow[]; period: Period }) {
  const t = useTranslations("agentPerformance");
  const [sort, setSort] = React.useState(DEFAULT_SORT);
  return (
    <section>
      <SectionLabel>{t("table.title")}</SectionLabel>
      <div style={s.frame}>
        <table style={s.table} aria-label={t("table.title")}>
          <thead>
            <tr>
              {COLUMNS.map((key) => {
                const active = sort.key === key;
                const Arrow = sort.dir === "asc" ? Icon.ArrowUp : Icon.ArrowDown;
                return (
                  <th
                    key={key}
                    scope="col"
                    style={s.th}
                    aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                  >
                    <button type="button" style={s.sort(active)} onClick={() => setSort(nextSort(sort, key))}>
                      {t(`table.${key}`)}
                      {active && <Arrow size={12} aria-hidden />}
                    </button>
                  </th>
                );
              })}
              <th scope="col" style={s.th}>
                <span style={{ ...s.sort(false), cursor: "default" }}>{t("table.view")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sortRows(rows, sort).map((row) => (
              <AgentRow key={row.agent_id ?? "deleted"} row={row} period={period} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function AgentRow({ row, period }: { row: AgentPerformanceRow; period: Period }) {
  const t = useTranslations("agentPerformance");
  const [open, setOpen] = React.useState(false);
  const detailsId = React.useId();
  const { metrics: m } = row;
  const name = row.agent_name ?? t("table.deletedAgents");
  const hasRuns = m.runs > 0;
  const Chevron = open ? Icon.ChevronDown : Icon.ChevronRight;
  return (
    <>
      <tr style={s.row}>
        <td style={s.agentCell}>
          <div style={s.agent}>
            {hasRuns ? (
              <button
                type="button"
                style={s.toggle}
                aria-expanded={open}
                aria-controls={open ? detailsId : undefined}
                aria-label={t("table.details", { name })}
                onClick={() => setOpen(!open)}
              >
                <Chevron size={14} />
              </button>
            ) : (
              <span style={s.noToggle} />
            )}
            <Icon.Cpu size={14} style={s.icon} />
            <span style={s.name}>{name}</span>
          </div>
          {!hasRuns && <div style={s.noRuns}>{t("table.noRuns")}</div>}
        </td>
        <td style={s.td} className="tnum">
          {m.runs}
        </td>
        <td style={s.td} className="tnum">
          {formatCost(m.avg_cost_usd)}
        </td>
        <td style={s.td} className="tnum">
          {formatDuration(m.avg_duration_ms)}
        </td>
        <td style={s.td}>{hasRuns ? <AcceptRate row={row} /> : NO_VALUE}</td>
        <td style={s.td}>
          {m.last_run_at ? (
            <time dateTime={m.last_run_at} title={formatDateTime(m.last_run_at)}>
              {timeAgo(m.last_run_at)}
            </time>
          ) : (
            NO_VALUE
          )}
        </td>
        <td style={s.td}>
          {row.agent_id && (
            <Link
              href={`/agents/${row.agent_id}?${withPeriod(new URLSearchParams({ tab: "stats" }), period)}`}
              aria-label={t("table.viewAgent", { name })}
              style={s.view}
            >
              {t("table.view")}
              <Icon.ArrowRight size={12} />
            </Link>
          )}
        </td>
      </tr>
      {open && hasRuns && (
        <tr id={detailsId}>
          <td colSpan={COLUMNS.length + 1} style={s.detailCell}>
            <MetricsDetails metrics={m} showCost />
          </td>
        </tr>
      )}
    </>
  );
}

function AcceptRate({ row }: { row: AgentPerformanceRow }) {
  const t = useTranslations("agentPerformance");
  const { metrics: m, accept_trend: trend } = row;
  const count = decisionsOf(m);
  const small = isSmallSample(m);
  const TrendIcon = trend === "up" ? Icon.ArrowUp : Icon.ArrowDown;
  return (
    <>
      <div style={s.rate} className="tnum">
        {count > 0 && !small && <span style={s.dot(acceptColor(m.accept_rate))} aria-hidden />}
        {formatRate(m.accept_rate)}
        {trend && trend !== "flat" && (
          <span role="img" aria-label={t(`table.trend.${trend}`)} title={t(`table.trend.${trend}`)}>
            <TrendIcon size={13} />
          </span>
        )}
        {small && (
          <span title={t("smallSampleHint", { min: MIN_ACCEPT_DECISIONS })}>
            <Badge>{t("smallSample")}</Badge>
          </span>
        )}
      </div>
      <div style={s.sub}>{count ? t("decisions", { accepted: m.accepted, count }) : t("noDecisions")}</div>
    </>
  );
}
