import { isCalendarDate } from "@shared/plan-calendar";
import type { SportType } from "@/lib/store";

export type HomeMetricDeepLinkSection = "pmc" | "pace" | "power" | "hr";

export type HomeMetricDeepLinkWidgetKey =
  | "pmcCombined"
  | "paceCurve"
  | "powerCurve"
  | "heartRateCurve";

export interface HomeMetricDeepLink {
  section: HomeMetricDeepLinkSection;
  widgetKey: HomeMetricDeepLinkWidgetKey;
  from?: string;
  to?: string;
  range?: string;
  sport?: SportType;
}

const SECTION_TO_WIDGET: Record<
  HomeMetricDeepLinkSection,
  HomeMetricDeepLinkWidgetKey
> = {
  pmc: "pmcCombined",
  pace: "paceCurve",
  power: "powerCurve",
  hr: "heartRateCurve",
};

const VALID_SPORTS = new Set<SportType>(["all", "RUN", "CYCLING", "SWIM"]);

function normalizeDateParam(value: string | null | undefined): string | undefined {
  const normalized = (value ?? "").trim().slice(0, 10);
  return isCalendarDate(normalized) ? normalized : undefined;
}

export function parseHomeMetricDeepLink(
  searchParams: Pick<URLSearchParams, "get"> | null | undefined,
): HomeMetricDeepLink | null {
  if (!searchParams) return null;
  const rawSection = (searchParams.get("section") ?? "").trim().toLowerCase();
  const section: HomeMetricDeepLinkSection | null =
    rawSection === "pmc" ||
    rawSection === "pace" ||
    rawSection === "power" ||
    rawSection === "hr"
      ? rawSection
      : rawSection === "heart-rate" || rawSection === "heartrate"
        ? "hr"
        : null;
  if (!section) return null;

  const from = normalizeDateParam(searchParams.get("from"));
  const to = normalizeDateParam(searchParams.get("to"));
  const rawRange = (searchParams.get("range") ?? "").trim().toLowerCase();
  const range = rawRange || undefined;
  const rawSport = (searchParams.get("sport") ?? "").trim().toUpperCase();
  const sport =
    rawSport === "ALL"
      ? ("all" as const)
      : VALID_SPORTS.has(rawSport as SportType)
        ? (rawSport as SportType)
        : undefined;

  return {
    section,
    widgetKey: SECTION_TO_WIDGET[section],
    from: from && (!to || from <= to) ? from : undefined,
    to: to && (!from || from <= to) ? to : undefined,
    ...(range ? { range } : {}),
    sport,
  };
}
