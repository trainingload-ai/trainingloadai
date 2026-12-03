import type {
  HealthCardKey,
  HealthHrvReferenceStatus,
} from "./health-overview-model";

export function getHealthValueColorClass(
  key: HealthCardKey,
  status: HealthHrvReferenceStatus = "building",
) {
  if (key === "restingHeartRate") return "text-rose-600 dark:text-rose-400";
  if (key !== "hrv") return "text-foreground";
  if (status === "within")
    return "text-[color:hsl(var(--emerald-800))] dark:text-[color:hsl(var(--emerald-300))]";
  if (status === "below" || status === "above")
    return "text-[color:hsl(var(--amber-800))] dark:text-[color:hsl(var(--amber-300))]";
  return "text-muted-foreground";
}
