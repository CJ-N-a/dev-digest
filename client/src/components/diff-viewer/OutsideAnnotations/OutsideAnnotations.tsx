/* OutsideAnnotations — footer block for annotations whose line is not in the
   rendered patch (so nothing is silently dropped). */
"use client";

import React from "react";
import type { DiffLineAnnotation } from "../annotations";
import { s } from "../styles";

export function OutsideAnnotations({
  title,
  annotations,
}: {
  title: string;
  annotations: DiffLineAnnotation[];
}) {
  if (annotations.length === 0) return null;
  return (
    <div style={s.outsideWrap}>
      <span style={s.outsideTitle}>{title}</span>
      {annotations.map((a) => (
        <div key={a.id}>{a.content}</div>
      ))}
    </div>
  );
}
