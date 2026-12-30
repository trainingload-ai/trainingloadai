"use client";

import type { ComponentProps } from "react";
import { ChartRetry } from "@/components/charts/ChartRetry";

// Match the natural row stacks (forecast, trend or single value) even before the request resolves.
export function metricCardSize(key?: string) {
  if (key === "vo2Max") return "min-h-39 pc:min-h-38";
  if (!key || (key.startsWith("week") && key !== "weekPressure")) return "min-h-28";
  return "min-h-31";
}

export function HomeMetricRetry({
  title,
  metric,
  value,
  ...action
}: {
  title: string;
  metric?: string;
  value?: string;
} & Pick<ComponentProps<typeof ChartRetry>, "onRetry" | "retrying" | "offline">) {
  return (
    <div className={`flex flex-col gap-2 rounded-card bg-card p-4 shadow-card ${metricCardSize(metric)}`}>
      <div className="flex items-baseline justify-between gap-2 text-body font-medium">
        <span data-home-widget-title className="truncate">{title}</span>
        <span className="shrink-0 tabular-nums">{value ?? "—"}</span>
      </div>
      <ChartRetry role="alert" className="grow justify-center" compact {...action} />
    </div>
  );
}
