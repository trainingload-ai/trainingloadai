// Signed changes are direction, not a health assessment. Severity and the
// original palette for other locales remain the caller's responsibility.
export const comparisonGreen = "text-[color:hsl(var(--emerald-800))] dark:text-[color:hsl(var(--emerald-300))]";
export const comparisonRed = "text-[color:hsl(var(--red-800))] dark:text-[color:hsl(var(--red-300))]";

export function comparisonClass(locale: string, change?: number | null, fallback = "text-muted-foreground") {
  if (change == null || !Number.isFinite(change) || Math.abs(change) < 0.05) return "text-muted-foreground";
  const lang = locale.split(/[-_]/)[0].toLowerCase();
  if (lang !== "zh" && lang !== "en") return fallback;
  return (change > 0) === (lang === "zh") ? comparisonRed : comparisonGreen;
}
