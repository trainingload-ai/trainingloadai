"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface MetricTooltipRow {
  label: string;
  value: string;
  color?: string;
}

export function MinimalTooltipCard({
  header,
  rows,
  compact = false,
}: {
  header: string;
  rows: MetricTooltipRow[];
  compact?: boolean;
}) {
  if (rows.length === 0) return null;
  return (
    <div
      className={cn(
        "rounded-popover bg-popover px-3 py-2 text-caption text-popover-foreground shadow-popover",
        compact ? "max-w-[180px]" : "min-w-[132px]",
      )}
    >
      <div className="mb-2 truncate text-caption font-medium text-muted-foreground">
        {header}
      </div>
      <div className="space-y-1">
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex items-center justify-between gap-3"
          >
            <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
              {row.color ? (
                <span
                  aria-hidden="true"
                  className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: row.color }}
                />
              ) : null}
              <span className="truncate">{row.label}</span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-foreground">
              {row.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export interface MetricShellKpi {
  key: string;
  label: string;
  value: string;
  unit?: string;
  dotColor?: string;
  deltaText?: string;
  deltaTone?: "positive" | "negative" | "neutral";
  priority?: "primary" | "secondary";
}

export function MetricCardShell({
  title,
  metaLabel,
  kpis,
  headerAction,
  footnote,
  density = "page",
  className,
  bodyClassName,
  children,
}: {
  title: string;
  metaLabel?: string;
  kpis?: MetricShellKpi[];
  headerAction?: ReactNode;
  footnote?: string;
  density?: "page" | "embedded";
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  const maxKpis = density === "embedded" ? 3 : 4;
  const visibleKpis = (kpis ?? []).slice(0, maxKpis);

  return (
    <article
      data-density={density}
      className={cn(
        "@container flex min-w-0 flex-col rounded-card bg-card p-3 shadow-card",
        className,
      )}
    >
      <header className="flex min-w-0 items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-body font-semibold tracking-tight text-foreground">
            {title}
          </h3>
          {metaLabel ? (
            <p className="mt-1 truncate text-caption tabular-nums text-muted-foreground">
              {metaLabel}
            </p>
          ) : null}
        </div>
        {headerAction ? <div className="shrink-0">{headerAction}</div> : null}
      </header>

      {visibleKpis.length > 0 ? (
        <div
          className={cn(
            "mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1",
            density === "embedded" && "gap-x-3",
          )}
        >
          {visibleKpis.map((item) => (
            <div key={item.key} className="flex min-w-0 items-baseline gap-2">
              {item.dotColor ? (
                <span
                  aria-hidden="true"
                  className="inline-block h-1.5 w-1.5 shrink-0 self-center rounded-full"
                  style={{ backgroundColor: item.dotColor }}
                />
              ) : null}
              <span className="truncate text-caption text-muted-foreground">
                {item.label}
              </span>
              <span
                className={cn(
                  "shrink-0 font-semibold tabular-nums text-foreground",
                  item.priority === "primary" ? "text-sm" : "text-caption",
                )}
              >
                {item.value}
              </span>
              {item.unit ? (
                <span className="shrink-0 text-caption text-muted-foreground">
                  {item.unit}
                </span>
              ) : null}
              {item.deltaText ? (
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center rounded-badge px-2 py-1 text-caption font-medium tabular-nums",
                    item.deltaTone === "positive"
                      ? "bg-success-soft text-success"
                      : item.deltaTone === "negative"
                        ? "bg-warning-soft text-warning"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {item.deltaText}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <div className={cn("mt-2 min-h-0 flex-1", bodyClassName)}>{children}</div>

      {footnote ? (
        <p className="mt-2 text-caption leading-4 text-muted-foreground">
          {footnote}
        </p>
      ) : null}
    </article>
  );
}
