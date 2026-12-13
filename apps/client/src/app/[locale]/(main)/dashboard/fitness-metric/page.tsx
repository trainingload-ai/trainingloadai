"use client";
import React, { Suspense } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { ArrowLeft02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { useSimpleApiQuery } from "@/hooks/useApiQuery";
import { apiFetch } from "@/lib/api";
import { MetricHistoryPanel } from "../components/FitnessStatus/MetricHistoryDialog";
import { isSlowMovingTrendMetricKey } from "../components/FitnessStatus/metric-history-chart-model";
import type { RangeDays } from "../components/FitnessStatus/metric-history-chart-types";
import { isCalendarDate } from "@shared/plan-calendar";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";

type MetricKey =
  | "atl"
  | "ctl"
  | "tsb"
  | "vo2Max"
  | "acRatio"
  | "monotony"
  | "intensity";

interface FitnessStatusData {
  vo2Max?: number;
  ctl: number;
  atl: number;
  tsb: number;
  acRatio: number;
  monotony: number;
  intensity: number;
  restDays: number;
}

const METRIC_KEYS: MetricKey[] = [
  "atl",
  "ctl",
  "tsb",
  "vo2Max",
  "acRatio",
  "monotony",
  "intensity",
];

function resolveRangeDaysFromQuery(
  metricKey: MetricKey,
  fromParam: string | null | undefined,
  toParam: string | null | undefined,
): RangeDays | undefined {
  const from = (fromParam ?? "").trim().slice(0, 10);
  const to = (toParam ?? "").trim().slice(0, 10);
  if (!isCalendarDate(from) || !isCalendarDate(to) || from > to) return undefined;
  const span = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  if (!Number.isFinite(span) || span <= 0) return undefined;
  if (isSlowMovingTrendMetricKey(metricKey)) {
    if (span <= 45) return "30";
    if (span <= 120) return "90";
    if (span <= 240) return "180";
    return "365";
  }
  if (span <= 10) return "7";
  if (span <= 21) return "14";
  if (span <= 45) return "30";
  return "60";
}

function FitnessMetricPageContent() {
  const t = useTranslations("dashboard.fitnessStatus");
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();

  const rawMetricParam =
    searchParams?.get("metricKey") ?? searchParams?.get("metric") ?? "";
  const normalizedMetricParam = (() => {
    const clean = rawMetricParam.trim().toLowerCase().replace(/[_-]+/g, "");
    switch (clean) {
      case "atl":
        return "atl" as const;
      case "ctl":
        return "ctl" as const;
      case "tsb":
        return "tsb" as const;
      case "vo2max":
      case "vdot":
        return "vo2Max" as const;
      case "acratio":
      case "acwr":
        return "acRatio" as const;
      case "monotony":
        return "monotony" as const;
      case "intensity":
        return "intensity" as const;
      default:
        return rawMetricParam as MetricKey;
    }
  })();
  const metricKey: MetricKey = METRIC_KEYS.includes(normalizedMetricParam)
    ? normalizedMetricParam
    : "vo2Max";
  const rawFrom = (searchParams?.get("from") ?? "").trim().slice(0, 10);
  const rawTo = (searchParams?.get("to") ?? "").trim().slice(0, 10);
  const dateRange =
    isCalendarDate(rawFrom) && isCalendarDate(rawTo) && rawFrom <= rawTo
      ? { from: rawFrom, to: rawTo }
      : undefined;
  const defaultRangeDays = resolveRangeDaysFromQuery(
    metricKey,
    searchParams?.get("from"),
    searchParams?.get("to"),
  );
  const rawSportParam = (searchParams?.get("sport") ?? "").trim().toUpperCase();
  const sportTypeOverride =
    rawSportParam === "RUN" ||
    rawSportParam === "CYCLING" ||
    rawSportParam === "SWIM"
      ? rawSportParam
      : rawSportParam === "ALL"
        ? "all"
        : undefined;

  const { data: fitnessData } = useSimpleApiQuery(["fitness-status"], () =>
    apiFetch<FitnessStatusData>("/pmc/status"),
  );

  const title = t(`${metricKey}.title`);
  const description = t(`${metricKey}.details`);
  const unit = metricKey === "vo2Max" ? "ml/kg/min" : "";
  const currentValueRaw = fitnessData?.[metricKey];
  const currentValue =
    currentValueRaw !== undefined && currentValueRaw !== null
      ? String(currentValueRaw)
      : "-";
  const docsLocale = locale.startsWith("zh") ? "zh" : "en";

  useSetPageTitle(title);

  return (
    <div className="w-full max-w-3xl mx-auto p-0">
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size={"xs"}
          className="tablet:hidden"
          onClick={() => router.back()}
          aria-label={t("backButton")}
        >
          <HugeIcon icon={ArrowLeft02Icon} className="h-4 w-4" />
        </Button>
        <div className="flex flex-row items-center gap-2">
          <div className="text-sm font-medium text-foreground">{title}</div>
          <div className="text-lg font-semibold text-primary">
            {currentValue}
            <span className="text-mobile-caption pc:text-xs font-normal text-muted-foreground ml-1">
              {unit}
            </span>
          </div>
        </div>
      </div>

      <MetricHistoryPanel
        metricKey={metricKey}
        title={title}
        currentValue={currentValue}
        unit={unit}
        defaultRangeDays={defaultRangeDays}
        dateRange={dateRange}
        sportTypeOverride={sportTypeOverride}
        description={description}
        links={
          metricKey === "vo2Max"
            ? [
                {
                  label: t("aboutMetric", { title }),
                  href: `https://www.trainingload.ai/${docsLocale}/docs/metrics/maximal-oxygen-uptake`,
                },
              ]
            : [
                {
                  label: t("aboutMetric", { title }),
                  href: `https://www.trainingload.ai/${docsLocale}/docs/metrics`,
                },
              ]
        }
        showHeader={false}
        containerClassName="min-h-0"
      />
    </div>
  );
}

export default function FitnessMetricPage() {
  return (
    <Suspense fallback={null}>
      <FitnessMetricPageContent />
    </Suspense>
  );
}
