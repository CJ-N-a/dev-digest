/* BlastSymbolRow — one changed symbol: collapsible callers (file:line → GitHub)
   plus the endpoints and cron jobs behind them. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, MonoLink } from "@devdigest/ui";
import type { DownstreamImpact } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";
import { s } from "./styles";

export interface BlastSymbolRowProps {
  impact: DownstreamImpact;
  kind: string | undefined;
  repoFullName: string;
  headSha: string;
}

export function BlastSymbolRow({ impact, kind, repoFullName, headSha }: BlastSymbolRowProps) {
  const t = useTranslations("blast");
  const [open, setOpen] = React.useState(true);
  const Chevron = open ? Icon.ChevronDown : Icon.ChevronRight;
  return (
    <div style={s.wrap}>
      <button type="button" aria-expanded={open} style={s.header} onClick={() => setOpen((o) => !o)}>
        <Chevron size={14} />
        <Icon.Code size={14} />
        <span className="mono" style={s.name}>
          {impact.symbol}
        </span>
        {kind && <span style={s.kind}>{kind}</span>}
        <span style={s.count}>{t("callerCount", { count: impact.callers.length })}</span>
      </button>
      {open && (
        <>
          <ul aria-label={t("callersLabel", { symbol: impact.symbol })} style={s.list}>
            {impact.callers.map((c) => (
              <li key={`${c.file}:${c.line}:${c.name}`} style={s.item}>
                <span style={s.arrow}>
                  <Icon.CornerDownRight size={12} />
                </span>
                <span style={s.path}>
                  <MonoLink href={githubBlobUrl(repoFullName, headSha, c.file, c.line)}>
                    {c.file}:{c.line}
                  </MonoLink>
                </span>
                <span style={s.caller}>{c.name}</span>
              </li>
            ))}
          </ul>
          {impact.endpoints_affected.length > 0 && (
            <div aria-label={t("endpointsLabel")} role="group" style={s.chips}>
              {impact.endpoints_affected.map((e) => (
                <Badge key={e} mono icon="Globe" color="var(--accent-text)" bg="var(--accent-bg)">
                  {e}
                </Badge>
              ))}
            </div>
          )}
          {impact.crons_affected.length > 0 && (
            <div aria-label={t("cronsLabel")} role="group" style={s.chips}>
              {impact.crons_affected.map((c) => (
                <Badge key={c} mono icon="Clock" color="var(--warn)" bg="var(--warn-bg)">
                  {c}
                </Badge>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
