import { comparisonClass, comparisonGreen } from "@/lib/overview-comparison";
import type { HealthCardKey, HealthHrvReferenceStatus } from "./health-overview-model";

export function getHealthValueColorClass(
  key: HealthCardKey,
  status: HealthHrvReferenceStatus = "building",
  locale: string,
) {
  if (key !== "hrv" && key !== "restingHeartRate") return "text-foreground";
  if (status === "within") return comparisonGreen;
  if (status === "below" || status === "above")
    return comparisonClass(locale, status === "above" ? 1 : -1,
      key === "hrv" ? "text-[color:hsl(var(--amber-800))] dark:text-[color:hsl(var(--amber-300))]" : "text-rose-600 dark:text-rose-400");
  return "text-muted-foreground";
}
