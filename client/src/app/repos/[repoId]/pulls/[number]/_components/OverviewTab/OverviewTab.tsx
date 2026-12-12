"use client";

import React from "react";
import { SectionLabel } from "@devdigest/ui";
import { BlastRadiusCard } from "./_components/BlastRadiusCard";
import { IntentCard } from "./_components/IntentCard";
import { s } from "./styles";

interface OverviewTabProps {
  prId: string | null;
  repoId: string;
  prBody: string | null | undefined;
}

export function OverviewTab({ prId, repoId, prBody }: OverviewTabProps) {
  return (
    <>
      <div style={s.grid}>
        <IntentCard prId={prId} />
        <BlastRadiusCard prId={prId} repoId={repoId} />
      </div>
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}
