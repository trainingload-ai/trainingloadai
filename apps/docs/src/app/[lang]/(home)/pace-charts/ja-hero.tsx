import type { ReactNode } from "react";
import { TopographicPageHero } from "@/components/TopographicPageHero";

export function JaPaceChartHero({
  badge = "ツール",
  title,
  subtitle,
  expandLabel,
  collapseLabel,
  children,
}: {
  badge?: ReactNode;
  title: string;
  subtitle: string;
  expandLabel?: string;
  collapseLabel?: string;
  children?: ReactNode;
}) {
  return (
    <TopographicPageHero
      badge={badge}
      title={title}
      subtitle={subtitle}
      expandLabel={expandLabel}
      collapseLabel={collapseLabel}
    >
      {children}
    </TopographicPageHero>
  );
}
