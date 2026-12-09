import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const sectionHeaderLayoutClassName =
  "tl-section-header flex min-h-11 min-w-0 items-center justify-between gap-3";

export const sectionTitleSpacingClassName =
  "tl-section-title pc:my-0 pc:py-3 pc:[&+*]:mt-0";

// Section headings own vertical spacing; their page stack must not add another gap.
export const sectionHeaderClassName =
  `${sectionHeaderLayoutClassName} ${sectionTitleSpacingClassName} pc:min-h-8`;

// Padded cards already provide the space above an inset heading.
export const sectionHeaderInsetClassName =
  `${sectionHeaderLayoutClassName} tl-section-header-inset pc:my-0 pc:min-h-0 pc:pt-0 pc:pb-3 pc:[&+*]:mt-0`;

// CardHeader owns padding on both sides of its title row.
export const sectionHeaderRowClassName =
  `${sectionHeaderLayoutClassName} tl-section-header-row pc:min-h-0 pc:py-0`;

export const sectionStackClassName =
  "tl-section-stack pc:gap-y-0 pc:space-y-0";

export const sectionActionClassName =
  "inline-flex min-h-11 pc:min-h-8 shrink-0 items-center justify-center gap-1 text-caption font-medium text-foreground underline-offset-4 hover:underline active:opacity-70 focus-visible:rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function SectionHeader({
  title,
  subtitle,
  description,
  action,
  inset = false,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  inset?: boolean;
  className?: string;
}) {
  return (
    <header className={cn(inset ? sectionHeaderInsetClassName : sectionHeaderClassName, className)}>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="min-w-0 break-words text-body font-semibold text-foreground">
            {title}
          </h2>
          {subtitle ? (
            <div className="min-w-0 text-caption text-muted-foreground">{subtitle}</div>
          ) : null}
        </div>
        {description ? (
          <p className="mt-1 text-caption text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
  );
}

/**
 * Container grouping rule (Plan A):
 * - Composite thematic sections (e.g. Home "Weekly Load", Plan "Why train" /
 *   "This week's execution") wrap their inset header and sub-blocks inside a
 *   single `SectionCard` (`bg-card shadow-card`), with inner KPI/chart blocks
 *   rendered as `SectionSurfaceBlock` (`bg-surface rounded-control`).
 * - Narrow right-column state lists (`FitnessStateMiniCards`) and standalone
 *   large analytics charts (`DeepAnalyticsWidget`) remain standalone `bg-card`
 *   cards without an outer wrapper so chart width and vertical rhythm stay clean.
 */
export const sectionCardClassName =
  "rounded-card bg-card p-4 shadow-card";

export const sectionSurfaceBlockClassName =
  "rounded-control bg-surface p-4";

export function SectionCard({
  header,
  children,
  className,
  contentClassName,
}: {
  header?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <section className={cn(sectionCardClassName, className)}>
      {header}
      <div className={contentClassName}>{children}</div>
    </section>
  );
}

export function SectionSurfaceBlock({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn(sectionSurfaceBlockClassName, className)}>
      {children}
    </div>
  );
}
