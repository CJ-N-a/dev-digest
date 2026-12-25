/* CategoryDonut — donut of findings per category; colours from the
   @devdigest/ui category/severity tokens. */
import React from "react";
import { CAT, type Category } from "@devdigest/ui";
import { DonutChart } from "@/components/donut-chart";
import { CATEGORY_COLOR, OTHER_COLOR } from "./constants";

export function CategoryDonut({
  items,
  ariaLabel,
}: {
  items: { category: string; count: number }[];
  ariaLabel?: string;
}) {
  const segments = [...items]
    .sort((a, b) => b.count - a.count)
    .map(({ category, count }) => ({
      key: category,
      label: CAT[category as Category]?.label ?? category,
      value: count,
      text: String(count),
      color: (CATEGORY_COLOR as Record<string, string>)[category] ?? OTHER_COLOR,
    }));
  return (
    <DonutChart items={segments} center={items.reduce((sum, it) => sum + it.count, 0)} ariaLabel={ariaLabel} />
  );
}
