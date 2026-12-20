"use client";

import React from "react";
import { SectionLabel } from "@devdigest/ui";
import { BlastRadiusCard } from "./_components/BlastRadiusCard";
import { BriefLists } from "./_components/BriefLists";
import { BriefSummary } from "./_components/BriefSummary";
import { IntentCard } from "./_components/IntentCard";
import { useBriefBlock } from "./useBriefBlock";
import { s } from "./styles";

interface OverviewTabProps {
  prId: string | null;
  repoId: string;
  prBody: string | null | undefined;
  onOpenFile: (file: string, line: number | null) => void;
}

export function OverviewTab({ prId, repoId, prBody, onOpenFile }: OverviewTabProps) {
  const block = useBriefBlock(prId);
  return (
    <>
      <BriefSummary {...block} disabled={!prId} />
      <div style={s.grid}>
        <IntentCard prId={prId} />
        <BlastRadiusCard prId={prId} repoId={repoId} />
      </div>
      {block.brief && <BriefLists brief={block.brief} onOpenFile={onOpenFile} />}
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}
