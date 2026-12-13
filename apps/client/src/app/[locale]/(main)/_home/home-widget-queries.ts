import { queryKeys } from "@/lib/query-keys";

const widgetRoots = new Set<string>([
  queryKeys.root.pmcData[0],
  queryKeys.root.pmcExtremes[0],
  queryKeys.root.fitnessStatusMetricPair[0],
  queryKeys.root.userFitnessMetricPairs[0],
  queryKeys.root.userProfile[0],
  queryKeys.root.userZones[0],
  queryKeys.user.settings()[0],
  "health-data",
  "threshold-historical-max",
  "fitness-metric-manual-history",
  "fitness-metric-auto-history",
  "weekly-summary-pair",
  "charts-summary-rows",
  "charts-summary-metadata",
  "activity-metric-summary",
  "power/duration-curve",
  "power/duration-curve-points",
  "power/mmp-history",
  "power/zones-distribution",
  "pace/distance-curve",
  "pace/zones-distribution",
  "heart-rate/duration-curve",
  "heart-rate/zones-distribution",
]);

/** Invalidate cached card ranges but refetch only mounted, enabled queries. */
export function isHomeWidgetQuery({ queryKey }: { queryKey: readonly unknown[] }) {
  const [root, kind] = queryKey;
  return typeof root === "string" && (
    widgetRoots.has(root) ||
    root.startsWith("metric-history-") ||
    (root === "pmc" && kind === "vdot-forecast") ||
    (root === "charts" && kind === "strength-summary")
  );
}
