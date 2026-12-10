"use client";

import { useContext, useId, useMemo } from "react";
import { ArrowUpRight01Icon, Maximize02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import {
  isCoachMetricCardPayload,
  type CoachMetricCardPayload,
} from "@shared/coach-metric-card";
import { Button } from "@/components/ui/button";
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
import { PurePeriodComparisonChart } from "@/components/metric-cards/PurePeriodComparisonChart";
import { resolveMetricColorToken } from "@/components/metric-cards/metric-card-color";
import { cn } from "@/lib/utils";
import {
  CoachConversationVariantContext,
  CoachLocalPreviewContext,
} from "../coach-preview-panel";
import { CoachInvalidStructuredCard } from "../coach-invalid-structured-card";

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
          heightPx={heightOverride}
          labels={{
            profile: t("curve.profile"),
            level: t("curve.level"),
            value: t("curve.value"),
            primary: card.title,
            comparison: card.body.comparisonLabel,
          }}
        />
      );
    case "period_comparison":
      return (
        <PurePeriodComparisonChart
          body={card.body}
          density={density}
          heightPx={heightOverride}
          effectiveBadgeLabel={t("comparison.effective")}
        />
      );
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

function CoachMetricCardDetailTable({
  card,
}: {
  card: CoachMetricCardPayload;
}) {
  const t = useTranslations("AiCoachPage.metricCard");

  if (card.archetype === "dual_panel_pmc" && card.body.points.length > 0) {
    return (
      <details className="pt-2 text-xs text-muted-foreground">
        <summary className="cursor-pointer select-none py-1 font-medium text-foreground">
          {t("showSnapshotData")}
        </summary>
        <div className="mt-2 max-h-64 overflow-auto rounded-control bg-surface">
          <table className="w-full text-left text-caption tabular-nums">
            <thead className="sticky top-0 bg-muted text-muted-foreground">
              <tr>
                <th className="px-2 py-2 font-medium">{t("table.period")}</th>
                <th className="px-2 py-2 text-right font-medium">CTL</th>
                <th className="px-2 py-2 text-right font-medium">ATL</th>
                <th className="px-2 py-2 text-right font-medium">TSB</th>
                <th className="px-2 py-2 text-right font-medium">TSS</th>
              </tr>
            </thead>
            <tbody>
              {[...card.body.points].reverse().map((pt) => (
                <tr key={pt.key} className="even:bg-card/60">
                  <td className="px-2 py-1">{pt.key}</td>
                  <td className="px-2 py-1 text-right">{pt.ctl ?? "—"}</td>
                  <td className="px-2 py-1 text-right">{pt.atl ?? "—"}</td>
                  <td className="px-2 py-1 text-right">{pt.tsb ?? "—"}</td>
                  <td className="px-2 py-1 text-right">{pt.load ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    );
  }

  if (card.archetype === "time_series_metric" && card.body.buckets.length > 0) {
    return (
      <details className="pt-2 text-xs text-muted-foreground">
        <summary className="cursor-pointer select-none py-1 font-medium text-foreground">
          {t("showSnapshotData")}
        </summary>
        <div className="mt-2 max-h-64 overflow-auto rounded-control bg-surface">
          <table className="w-full text-left text-caption tabular-nums">
            <thead className="sticky top-0 bg-muted text-muted-foreground">
              <tr>
                <th className="px-2 py-2 font-medium">{t("table.period")}</th>
                {card.body.series.map((s) => (
                  <th key={s.key} className="px-2 py-2 text-right font-medium">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...card.body.buckets].reverse().map((bucket) => (
                <tr key={bucket.key} className="even:bg-card/60">
                  <td className="px-2 py-1">{bucket.key}</td>
                  {card.body.series.map((s) => (
                    <td key={s.key} className="px-2 py-1 text-right">
                      {bucket.values[s.key] ?? "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    );
  }

  return null;
}

export function CoachMetricCard({
  payload,
  densityOverride,
}: {
  payload: unknown;
  densityOverride?: "page" | "embedded";
}) {
  const t = useTranslations("AiCoachPage.metricCard");
  const variant = useContext(CoachConversationVariantContext);
  const openLocal = useContext(CoachLocalPreviewContext);
  const palette = useChartPalette();
  const id = useId();

  if (!isCoachMetricCardPayload(payload)) {
    return <CoachInvalidStructuredCard />;
  }

  const card = payload;
  const density = densityOverride ?? variant;
  const isEmbedded = density === "embedded";

  const shellKpis = useMemo<MetricShellKpi[]>(() => {
    const ordered = [
      ...card.kpis.filter((k) => k.priority === "primary"),
      ...card.kpis.filter((k) => k.priority === "secondary"),
    ];
    return ordered.map((k) => ({
      key: k.key,
      label: k.label,
      value: k.displayValue,
      unit: k.unit,
      dotColor: k.colorToken
        ? resolveMetricColorToken(k.colorToken, palette)
        : undefined,
      deltaText: k.deltaText,
      deltaTone: k.deltaTone,
      priority: k.priority,
    }));
  }, [card.kpis, palette]);

  const metaLabel = buildMetaLabel(card, density, t);

  const handleOpenAction = () => {
    if (!openLocal) return;
    if (isEmbedded) {
      openLocal(id, card.title, null, {
        kind: "metric_card",
        deepLink: card.deepLink,
      });
      return;
    }
    const drawerContent = (
      <div className="space-y-3">
        <MetricCardShell
          title={card.title}
          metaLabel={buildMetaLabel(card, "page", t)}
          kpis={shellKpis}
          footnote={card.truncationNote}
          density="page"
          className="shadow-none"
        >
          <CoachMetricCardBody
            card={card}
            density="page"
            heightOverride={card.archetype === "dual_panel_pmc" ? 320 : 260}
          />
        </MetricCardShell>
        <CoachMetricCardDetailTable card={card} />
      </div>
    );
    openLocal(id, card.title, drawerContent, {
      kind: "metric_card",
      deepLink: card.deepLink,
    });
  };

  const actionButton = openLocal ? (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-7 gap-1 px-2 text-caption text-muted-foreground hover:text-foreground"
      aria-label={isEmbedded ? t("openFullAnalysis") : t("expandDetails")}
      onClick={handleOpenAction}
    >
      <span className="hidden @[340px]:inline">
        {isEmbedded ? t("openFullAnalysis") : t("expandDetails")}
      </span>
      {isEmbedded ? (
        <HugeIcon icon={ArrowUpRight01Icon} className="h-3.5 w-3.5 shrink-0" aria-hidden />
      ) : (
        <HugeIcon icon={Maximize02Icon} className="h-3.5 w-3.5 shrink-0" aria-hidden />
      )}
    </Button>
  ) : null;

  const isWideChart = card.archetype !== "kpi_snapshot";

  return (
    <MetricCardShell
      title={card.title}
      metaLabel={metaLabel}
      kpis={
        card.archetype === "kpi_snapshot" &&
        card.body.snapshotVariant === "readiness_strip"
          ? undefined
          : shellKpis
      }
      headerAction={actionButton}
      footnote={card.truncationNote}
      density={density}
      className={cn(isWideChart && !isEmbedded && "col-span-full")}
    >
      <CoachMetricCardBody card={card} density={density} />
    </MetricCardShell>
  );
}
