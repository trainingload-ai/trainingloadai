import type { ReactNode } from "react";
import Link from "next/link";
import { TopographicContourBackdrop } from "@/components/endurance-hub/EnduranceHubPrimitives";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import styles from "./pace-charts.module.css";

export type JaBreadcrumbItem = {
  label: string;
  href?: string;
};

export function JaPaceChartHero({
  breadcrumbAriaLabel,
  breadcrumbs,
  title,
  subtitle,
  expandLabel,
  collapseLabel,
  children,
}: {
  breadcrumbAriaLabel: string;
  breadcrumbs: readonly JaBreadcrumbItem[];
  title: string;
  subtitle: string;
  expandLabel?: string;
  collapseLabel?: string;
  children?: ReactNode;
}) {
  return (
    <header className={styles.targetHeroHeader}>
      <TopographicContourBackdrop />
      <div className={styles.targetHeroInner}>
        <nav
          aria-label={breadcrumbAriaLabel}
          className={styles.targetBreadcrumb}
        >
          {breadcrumbs.map((item, idx) => (
            <span key={item.label} className="inline-flex items-center gap-1.5">
              {idx > 0 ? <span aria-hidden="true">/</span> : null}
              {item.href ? (
                <Link href={item.href}>{item.label}</Link>
              ) : (
                <span aria-current="page">{item.label}</span>
              )}
            </span>
          ))}
        </nav>

        <h1 className={styles.jaHeroTitle}>{title}</h1>
        <div className={styles.targetHeroSubtitleWrap}>
          <ToolIntroToggle
            align="center"
            className={styles.jaHeroSubtitle}
            expandLabel={expandLabel}
            collapseLabel={collapseLabel}
          >
            {subtitle}
          </ToolIntroToggle>
        </div>
        {children}
      </div>
    </header>
  );
}
