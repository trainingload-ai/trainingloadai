"use client";

import React from "react";
import { useLocale, useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { useActivityId } from "@/hooks/useActivityId";
import CardLoader from "@/components/ui/CardLoader";
import { useFormatterBySettings } from "@/hooks/useFormatterBySettings";
import PowerStat from "./components/power-stat";
import { useActivityPowerBase, useActivityPowerZones } from "@/api/use-power";
import { getPowerZoneColorByZone } from "@/utils/util";
import PowerPointChartWrapper from "./components/power-point-chart-wrapper";
import PowerDurationCurve from "./components/power-duration-curve";
import { PowerInfo } from "./components/PowerInfo";
import { NormalizedPowerInfo } from "./components/info/NormalizedPowerInfo";
import { XPowerInfo } from "./components/info/XPowerInfo";
import { TSSInfo } from "./components/info/TSSInfo";
import { BikeScoreInfo } from "./components/info/BikeScoreInfo";
import { IntensityFactorInfo } from "./components/info/IntensityFactorInfo";
import { RelativeIntensityInfo } from "./components/info/RelativeIntensityInfo";
import { VariabilityIndexInfo } from "./components/info/VariabilityIndexInfo";
import { PowerWeightRatioInfo } from "./components/info/PowerWeightRatioInfo";
import { EfficiencyFactorInfo } from "./components/info/EfficiencyFactorInfo";
import { PowerHeartRateRatioInfo } from "./components/info/PowerHeartRateRatioInfo";
import { useActivityConfig } from "@/hooks/useActivityConfig";
import { ActivityMetricGrid } from "../activity-metric-grid";
import { ActivityZoneTable } from "../activity-zone-table";
import {
  EMPTY_METRIC_VALUE,
  formatMetricValue,
  getMetricDisplayUnit,
} from "@/lib/metric-display";
// import AerobicEfficiencyChartWrapper from "./aerobic-efficiency-chart-wrapper";
// import RunEffectivenessChartWrapper from "./run-effectiveness-chart-wrapper";
// import EfficiencyIndexChartWrapper from "./efficiency-index-chart-wrapper";

const ActivityPowerPage = React.memo(() => {
  const locale = useLocale();
  const t = useTranslations("ActivityPowerPage");
  const tActivity = useTranslations("ActivityDetail");
  const activityId = useActivityId();
  const { config } = useActivityConfig();
  const { formatValue, getUnit } = useFormatterBySettings();
  // 获取功率分析基本数据
  const { data: powerBasic, isLoading } = useActivityPowerBase(
    activityId || "",
  );
  // 获取功率区域统计
  const { data: powerZoneStats, isLoading: isZonesLoading } =
    useActivityPowerZones(activityId || "");

  const zones = powerZoneStats?.zones || [];
  const powerUnit = getUnit("power");
  const zoneRows = zones.map((zone, index) => {
    const min =
      typeof zone.min === "number" ? Math.round(zone.min) : EMPTY_METRIC_VALUE;
    const max =
      typeof zone.max === "number" ? Math.round(zone.max) : EMPTY_METRIC_VALUE;
    const average =
      typeof zone.avg === "number"
        ? `${formatValue(zone.avg, "power")} ${powerUnit}`
        : EMPTY_METRIC_VALUE;

    return {
      id: `${zone.name || "zone"}-${index}`,
      label: zone.name?.toUpperCase() || `Z${index + 1}`,
      range: `${min}–${max} ${powerUnit}`,
      percent: Number(zone.percent ?? 0),
      duration: Number(zone.duration ?? 0),
      color: getPowerZoneColorByZone(zone.color, index + 1),
      average,
    };
  });

  return (
    <div className="space-y-4">
      {/* 基础功率统计 */}
      <Card>
        <CardContent className="p-0 md:p-0 w-full">
          {isLoading && <CardLoader />}
          <ActivityMetricGrid desktopColumns={6}>
            {config.power.avgPower && (
              <PowerStat
                title={t("basicStats.avgPower")}
                value={
                  powerBasic?.avg != null
                    ? formatValue(powerBasic.avg, "power")
                    : EMPTY_METRIC_VALUE
                }
                unit={powerBasic?.avg != null ? getUnit("power") : ""}
              />
            )}
            {config.power.maxPower && (
              <PowerStat
                title={t("basicStats.maxPower")}
                value={
                  powerBasic?.max != null
                    ? formatValue(powerBasic.max, "power")
                    : EMPTY_METRIC_VALUE
                }
                unit={powerBasic?.max != null ? getUnit("power") : ""}
              />
            )}
            {/* NP */}
            {config.power.normalizedPower && (
              <PowerStat
                title={t("basicStats.normalizedPower")}
                value={
                  powerBasic?.coggan?.NP != null
                    ? formatValue(powerBasic.coggan.NP, "power")
                    : EMPTY_METRIC_VALUE
                }
                unit={powerBasic?.coggan?.NP != null ? getUnit("power") : ""}
                extraRight={<NormalizedPowerInfo />}
                extraRightPlain
              />
            )}
            {/* xPower */}
            {config.power.xPower && (
              <PowerStat
                title="xPower"
                value={
                  powerBasic?.skiba?.xPower != null
                    ? formatValue(powerBasic.skiba.xPower, "power")
                    : EMPTY_METRIC_VALUE
                }
                unit={powerBasic?.skiba?.xPower != null ? getUnit("power") : ""}
                extraRight={<XPowerInfo />}
                extraRightPlain
              />
            )}
            {/* TSS */}
            {config.power.trainingStressScore && (
              <PowerStat
                title={t("basicStats.trainingStressScore")}
                value={formatMetricValue("tss", powerBasic?.coggan?.TSS)}
                unit={
                  powerBasic?.coggan?.TSS != null
                    ? getMetricDisplayUnit("tss", locale)
                    : ""
                }
                extraRight={<TSSInfo />}
                extraRightPlain
              />
            )}
            {/* BikeScore (was ETSS) */}
            {config.power.etss && (
              <PowerStat
                title="BikeScore"
                value={formatMetricValue("tss", powerBasic?.skiba?.ETSS)}
                unit=""
                extraRight={<BikeScoreInfo />}
                extraRightPlain
              />
            )}
            {/* IF */}
            {config.power.intensityFactor && (
              <PowerStat
                title={t("basicStats.intensityFactor")}
                value={formatMetricValue("ratio", powerBasic?.coggan?.IF)}
                unit=""
                extraRight={<IntensityFactorInfo />}
                extraRightPlain
              />
            )}
            {/* RI */}
            {config.power.relativeIntensity && (
              <PowerStat
                title={t("basicStats.relativeIntensity")}
                value={formatMetricValue("ratio", powerBasic?.skiba?.RI)}
                unit=""
                extraRight={<RelativeIntensityInfo />}
                extraRightPlain
              />
            )}
            {/* VI */}
            {config.power.variabilityIndex && (
              <PowerStat
                title={t("basicStats.variabilityIndex")}
                value={formatMetricValue("ratio", powerBasic?.coggan?.VI)}
                unit=""
                extraRight={<VariabilityIndexInfo />}
                extraRightPlain
              />
            )}
            {/* VI (Skiba) */}
            {config.power.variabilityIndexSkiba && (
              <PowerStat
                title={`${t("basicStats.variabilityIndex")} (Skiba)`}
                value={formatMetricValue("ratio", powerBasic?.skiba?.VI)}
                unit=""
                extraRight={<VariabilityIndexInfo />}
                extraRightPlain
              />
            )}

            {config.power.powerWeightRatio && (
              <PowerStat
                title={t("basicStats.powerWeightRatio")}
                value={formatMetricValue("wkg", powerBasic?.WKG)}
                unit={powerBasic?.WKG != null ? getMetricDisplayUnit("wkg") : ""}
                extraRight={<PowerWeightRatioInfo />}
                extraRightPlain
              />
            )}

            {config.power.ftp && (
              <PowerStat
                title="FTP"
                value={
                  <>
                    {powerBasic?.ftp != null
                      ? formatMetricValue("power", powerBasic.ftp)
                      : EMPTY_METRIC_VALUE}
                    {powerBasic?.eftp != null ? (
                      <span className="ml-2 text-mobile-caption text-muted-foreground pc:text-caption">
                        eFTP {formatMetricValue("power", powerBasic.eftp)}
                      </span>
                    ) : null}
                  </>
                }
                unit={powerBasic?.ftp != null ? getUnit("power") : ""}
                extraRight={<PowerInfo />}
                extraRightPlain
              />
            )}
            {config.power.cp && (
              <PowerStat
                title="CP"
                value={
                  <>
                    {powerBasic?.cp != null
                      ? formatMetricValue("power", powerBasic.cp)
                      : EMPTY_METRIC_VALUE}
                    {powerBasic?.ecp != null ? (
                      <span className="ml-2 text-mobile-caption text-muted-foreground pc:text-caption">
                        eCP {formatMetricValue("power", powerBasic.ecp)}
                      </span>
                    ) : null}
                  </>
                }
                unit={powerBasic?.cp != null ? getUnit("power") : ""}
                extraRight={<PowerInfo />}
                extraRightPlain
              />
            )}
            {config.power.efficiencyFactor && (
              <PowerStat
                title={t("basicStats.efficiencyFactor")}
                value={formatMetricValue("ratio", powerBasic?.coggan?.EF)}
                unit=""
                extraRight={<EfficiencyFactorInfo />}
                extraRightPlain
              />
            )}
            {config.power.powerHeartRateRatio && (
              <PowerStat
                title={t("basicStats.powerHeartRateRatio")}
                value={formatMetricValue("ratio", powerBasic?.aePower)}
                unit=""
                extraRight={<PowerHeartRateRatioInfo />}
                extraRightPlain
              />
            )}
          </ActivityMetricGrid>
        </CardContent>
      </Card>

      <ActivityZoneTable
        rows={zoneRows}
        isLoading={isZonesLoading}
        zoneLabel={tActivity("zoneTable.zone")}
        rangeLabel={tActivity("zoneTable.range")}
        distributionLabel={tActivity("zoneTable.distribution")}
        durationLabel={tActivity("zoneTable.duration")}
        averageLabel={t("tooltip.avgPower")}
        emptyLabel={t("noData")}
      />

      <PowerPointChartWrapper zones={powerZoneStats?.zones || []} />
      <PowerDurationCurve />
      {/* <AerobicEfficiencyChartWrapper />
      <RunEffectivenessChartWrapper />
      <EfficiencyIndexChartWrapper /> */}
    </div>
  );
});

ActivityPowerPage.displayName = "ActivityPowerPage";

export default ActivityPowerPage;
