"use client";

import type {
  CoachMetricCardKpi,
  KpiSnapshotBody,
} from "@shared/coach-metric-card";
import { Link } from "@/i18n/navigation";
import { ZoneProgressBar } from "@/components/charts/zone-progress-bar";
import { useChartPalette } from "@/hooks/useChartPalette";
import { cn } from "@/lib/utils";
import { resolveMetricColorToken } from "./metric-card-color";

export function PureKpiSnapshotCard({
  body,
  kpis,
  density = "page",
}: {
  body: KpiSnapshotBody;
  kpis: CoachMetricCardKpi[];
  density?: "page" | "embedded";
}) {
  const palette = useChartPalette();
  const isCompact = density === "embedded";

  if (body.snapshotVariant === "gauge" && body.gauge) {
    const toneColor =
      body.gauge.statusTone === "danger"
        ? palette.colors.danger
        : body.gauge.statusTone === "warning"
          ? palette.colors.warning
          : body.gauge.statusTone === "optimal"
            ? palette.colors.recovery
            : palette.colors.fitness;
    const clampedPct = Math.min(100, Math.max(0, body.gauge.fillPercent));
    return (
      <div className="space-y-2 rounded-control bg-surface p-3">
        <div className="flex items-center justify-between gap-2 text-caption">
          <span className="font-medium text-foreground">
            {body.gauge.statusLabel}
          </span>
          <span className="tabular-nums text-muted-foreground">
            {body.gauge.min} – {body.gauge.max}
          </span>
        </div>
        <div className="relative h-2 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: `${clampedPct}%`,
              backgroundColor: toneColor,
            }}
          />
        </div>
      </div>
    );
  }

  if (body.snapshotVariant === "threshold_bar" && body.thresholdBar) {
    const color = resolveMetricColorToken(
      body.thresholdBar.colorToken,
      palette,
    );
    const pct = Math.min(
      100,
      Math.max(0, body.thresholdBar.percentOfHistoricalBest),
    );
    return (
      <div className="space-y-2 rounded-control bg-surface p-3">
        <div className="flex items-center justify-between gap-2 text-caption">
          <span className="text-muted-foreground">
            {body.thresholdBar.accessoryText ?? `${Math.round(pct)}%`}
          </span>
          <span className="font-medium tabular-nums text-foreground">
            {Math.round(pct)}%
          </span>
        </div>
        <ZoneProgressBar
          percent={pct}
          color={color}
          ariaLabel={`${Math.round(pct)}%`}
          valueLabel={`${Math.round(pct)}%`}
        />
      </div>
    );
  }

  if (
    (body.snapshotVariant === "activity_list" ||
      body.snapshotVariant === "event_list") &&
    body.items?.length
  ) {
    return (
      <ul className="space-y-2">
        {body.items.map((item) => {
          const rowInner = (
            <div className="flex items-start justify-between gap-2 rounded-control bg-surface px-3 py-2 transition-colors hover:bg-muted">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-xs font-medium text-foreground">
                    {item.title}
                  </span>
                  {item.badge ? (
                    <span className="shrink-0 rounded-badge bg-muted px-2 py-1 text-caption text-muted-foreground">
                      {item.badge}
                    </span>
                  ) : null}
                </div>
                {item.subtitle ? (
                  <p className="mt-1 truncate text-caption text-muted-foreground">
                    {item.subtitle}
                  </p>
                ) : null}
              </div>
              {item.metrics.length > 0 ? (
                <div className="flex shrink-0 items-center gap-3 text-right">
                  {item.metrics.slice(0, isCompact ? 2 : 3).map((m) => (
                    <div key={m.label}>
                      <div className="text-caption tabular-nums font-semibold text-foreground">
                        {m.value}
                      </div>
                      <div className="text-caption text-muted-foreground">
                        {m.label}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          );
          return (
            <li key={item.id}>
              {item.href ? (
                <Link href={item.href} className="block">
                  {rowInner}
                </Link>
              ) : (
                rowInner
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  // readiness_strip fallback
  const visible = kpis.slice(0, isCompact ? 3 : 4);
  return (
    <div
      className={cn(
        "grid gap-2",
        visible.length >= 3 ? "grid-cols-3" : "grid-cols-2",
        !isCompact && visible.length >= 4 && "@[380px]:grid-cols-4",
      )}
    >
      {visible.map((item) => {
        const dotColor = item.colorToken
          ? resolveMetricColorToken(item.colorToken, palette)
          : undefined;
        return (
          <div
            key={item.key}
            className="min-w-0 rounded-control bg-surface px-3 py-2"
          >
            <div className="flex items-center gap-2 text-caption text-muted-foreground">
              {dotColor ? (
                <span
                  aria-hidden="true"
                  className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: dotColor }}
                />
              ) : null}
              <span className="truncate">{item.label}</span>
            </div>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="truncate text-sm font-semibold tabular-nums text-foreground">
                {item.displayValue}
              </span>
              {item.unit ? (
                <span className="shrink-0 text-caption text-muted-foreground">
                  {item.unit}
                </span>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
