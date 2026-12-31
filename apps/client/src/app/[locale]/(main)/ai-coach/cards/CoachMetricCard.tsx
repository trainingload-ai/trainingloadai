"use client";

import { useContext, useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  getMetricDisplayUnit,
  normalizeLoadUnitLabel,
} from "@/lib/metric-display";
import {
  isCoachMetricCardPayload,
  type CoachMetricCardPayload,
} from "@shared/coach-metric-card";
import { useChartPalette } from "@/hooks/useChartPalette";
import {
  MetricCardShell,
  type MetricShellKpi,
} from "@/components/metric-cards/MetricCardShell";
import { PurePmcDualPanelChart } from "@/components/metric-cards/PurePmcDualPanelChart";
import { PureTimeSeriesChart } from "@/components/metric-cards/PureTimeSeriesChart";
import { PureZoneDistributionList } from "@/components/metric-cards/PureZoneDistributionList";
import { PureKpiSnapshotCard } from "@/components/metric-cards/PureKpiSnapshotCard";
import { PureCurveProfileChart } from "@/components/metric-cards/PureCurveProfileChart";
import { usePowerProfileCopy } from "@/components/metric-cards/PurePowerProfileChart";
import { resolveMetricColorToken } from "@/components/metric-cards/metric-card-color";
import { cn } from "@/lib/utils";
import { CoachConversationVariantContext } from "../coach-preview-panel";
import { CoachInvalidStructuredCard } from "../coach-invalid-structured-card";

export function isRetiredCoachMetricCard(card: CoachMetricCardPayload): boolean {
  if (card.archetype === "period_comparison") {
    return true;
  }
  if (
    card.archetype === "kpi_snapshot" &&
    (card.body.snapshotVariant === "gauge" ||
      card.body.snapshotVariant === "threshold_bar" ||
      card.body.snapshotVariant === "event_list" ||
      card.body.snapshotVariant === "readiness_strip")
  ) {
    return true;
  }
  return false;
}

function formatGranularityLabel(
  granularity: CoachMetricCardPayload["granularity"],
  t: (key: string) => string,
): string | null {
  switch (granularity) {
    case "DAY":
      return t("granularity.DAY");
    case "WEEK":
      return t("granularity.WEEK");
    case "MONTH":
      return t("granularity.MONTH");
    case "QUARTER":
      return t("granularity.QUARTER");
    case "YEAR":
      return t("granularity.YEAR");
    default:
      return null;
  }
}

function buildMetaLabel(
  card: CoachMetricCardPayload,
  density: "page" | "embedded",
  t: (key: string) => string,
): string | undefined {
  const parts: string[] = [];
  if (card.resolvedRange) {
    parts.push(
      card.resolvedRange.from === card.resolvedRange.to
        ? card.resolvedRange.from
        : `${card.resolvedRange.from} – ${card.resolvedRange.to}`,
    );
  }
  const gran = formatGranularityLabel(card.granularity, t);
  if (gran) parts.push(gran);
  if (density === "page" && card.subtitle) {
    parts.push(card.subtitle);
  }
  return parts.length > 0 ? parts.join(" · ") : card.subtitle;
}

function CoachMetricCardBody({
  card,
  density,
  heightOverride,
}: {
  card: CoachMetricCardPayload;
  density: "page" | "embedded";
  heightOverride?: number;
}) {
  const t = useTranslations("AiCoachPage.metricCard");
  const tAnalytics = useTranslations("V2HomePage.deepAnalytics");
  const powerProfileCopy = usePowerProfileCopy();
  const locale = useLocale();

  switch (card.archetype) {
    case "dual_panel_pmc":
      return (
        <PurePmcDualPanelChart
          points={card.body.points}
          density={density}
          heightPx={heightOverride}
          optimalTsbBand={card.body.optimalTsbBand}
          labels={{
            ctl: t("pmc.ctl"),
            atl: t("pmc.atl"),
            tsb: t("pmc.tsb"),
            load: t("pmc.load"),
            loadUnit: getMetricDisplayUnit("load", locale),
            tsbPanelTitle: t("pmc.tsbPanelTitle"),
            optimalBandLabel: t("pmc.optimalBand"),
          }}
        />
      );
    case "time_series_metric":
      return (
        <PureTimeSeriesChart
          body={card.body}
          density={density}
          heightPx={heightOverride}
        />
      );
    case "zone_distribution":
      return (
        <PureZoneDistributionList
          mode={card.body.mode}
          density={density}
          rows={card.body.segments.map((seg) => ({
            key: `${seg.order}-${seg.name}`,
            name: seg.name,
            rangeLabel: seg.rangeLabel,
            colorToken: seg.colorToken,
            durationSec: seg.durationSec,
            percent: seg.percent,
            comparisonPercent: seg.comparisonPercent,
          }))}
          polarizationLabels={{
            title: tAnalytics("zonePolarizationLabel"),
            low: tAnalytics("zoneIntensityLow"),
            mid: tAnalytics("zoneIntensityMid"),
            high: tAnalytics("zoneIntensityHigh"),
          }}
          labels={{
            zone: t("zones.zone"),
            distribution: t("zones.distribution"),
            time: t("zones.time"),
            range: t("zones.range"),
          }}
        />
      );
    case "curve_profile":
      return (
        <PureCurveProfileChart
          body={card.body}
          density={density}
          heightPx={heightOverride ?? (density === "page" ? 218 : undefined)}
          inlineRightAxis
          powerProfileCopy={powerProfileCopy}
          labels={{
            profile: t("curve.profile"),
            level: t("curve.level"),
            value: t("curve.value"),
            primary: card.title,
            comparison: card.body.comparisonLabel,
            comparisonDelta: tAnalytics("vsPbDelta"),
          }}
        />
      );
    case "period_comparison":
      return null;
    case "kpi_snapshot":
      return (
        <PureKpiSnapshotCard
          body={card.body}
          kpis={card.kpis}
          density={density}
        />
      );
  }
}

export function CoachMetricCard({
  payload,
  densityOverride,
}: {
  payload: unknown;
  densityOverride?: "page" | "embedded";
}) {
  const t = useTranslations("AiCoachPage.metricCard");
  const locale = useLocale();
  const variant = useContext(CoachConversationVariantContext);
  const palette = useChartPalette();

  const card = isCoachMetricCardPayload(payload) ? payload : null;
  const density = densityOverride ?? variant;
  const isEmbedded = density === "embedded";

  const shellKpis = useMemo<MetricShellKpi[]>(() => {
    if (!card) return [];
    const ordered = [
      ...card.kpis.filter((k) => k.priority === "primary"),
      ...card.kpis.filter((k) => k.priority === "secondary"),
    ];
    return ordered.map((k) => ({
      key: k.key,
      label: k.label,
      value: k.displayValue,
      unit: normalizeLoadUnitLabel(k.unit, locale),
      dotColor: k.colorToken
        ? resolveMetricColorToken(k.colorToken, palette)
        : undefined,
      deltaText: k.deltaText,
      deltaTone: k.deltaTone,
      priority: k.priority,
    }));
  }, [card, locale, palette]);

  if (!card) {
    return <CoachInvalidStructuredCard />;
  }
  if (isRetiredCoachMetricCard(card)) {
    return null;
  }

  const metaLabel = buildMetaLabel(card, density, t);
  const isWideChart = card.archetype !== "kpi_snapshot";
  const hideHeaderKpis =
    card.archetype === "curve_profile" ||
    card.archetype === "zone_distribution" ||
    (card.archetype === "kpi_snapshot" &&
      card.body.snapshotVariant === "readiness_strip");

  return (
    <MetricCardShell
      title={card.title}
      metaLabel={metaLabel}
      kpis={hideHeaderKpis ? undefined : shellKpis}
      footnote={card.truncationNote}
      density={density}
      className={cn(isWideChart && !isEmbedded && "col-span-full")}
    >
      <CoachMetricCardBody card={card} density={density} />
    </MetricCardShell>
  );
}
