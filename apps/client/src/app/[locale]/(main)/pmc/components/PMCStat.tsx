"use client";
import { palette as tokenPalette } from '@trainingloadai/design-tokens/colors';


import React, { useMemo } from "react";
import { calcClampedPercent, clamp, cn } from "@/lib/utils";
import {
  EMPTY_METRIC_VALUE,
  formatMetricValue,
} from "@/lib/metric-display";
import { useStore } from "@/lib/store";
import type { PMCData } from "@/api/usePMC";
import { HelpCircleIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface PMCStatProps {
  title: string;
  type: "fitness" | "fatigue" | "form";
  data: PMCData[] | [];
  isLoading?: boolean;
  extremes?: { ctl?: number; atl?: number } | null;
  className?: string;
}

const PMCStat: React.FC<PMCStatProps> = ({
  title,
  type,
  data,
  isLoading,
  extremes,
  className,
}) => {
  const { pmcSelectedStat, setPmcSelectedStat } = useStore();
  const t = useTranslations("PMC");

  const { value, unit } = useMemo(() => {
    // Get today's data (latest data point)
    const todayData = data && data.length > 0 ? data[data.length - 1] : null;

    if (!todayData) {
      return { value: EMPTY_METRIC_VALUE, unit: "" };
    }

    const rawValue = todayData[type];
    const metricKey =
      type === "fitness" ? "ctl" : type === "fatigue" ? "atl" : "tsb";
    return { value: formatMetricValue(metricKey, rawValue), unit: "" };
  }, [data, type]);

  const acmp = useMemo(() => {
    const todayData = data && data.length > 0 ? data[data.length - 1] : null;
    if (!todayData) return null;
    const ctl = todayData.fitness;
    const atl = todayData.fatigue;
    if (!isFinite(ctl) || !isFinite(atl) || ctl <= 0) return null;
    const ratio = atl / ctl;
    return Math.round(ratio * 100) / 100;
  }, [data]);

  const typeAbbr =
    type === "fitness"
      ? t("abbr.fitness")
      : type === "fatigue"
        ? t("abbr.fatigue")
        : t("abbr.form");

  const maxValue = useMemo(() => {
    if (type === "fitness") return extremes?.ctl;
    if (type === "fatigue") return extremes?.atl;
    return undefined;
  }, [extremes, type]);

  const fallbackMax = useMemo(() => {
    if (!data || data.length === 0) return undefined;
    if (type === "fitness") {
      const max = Math.max(
        ...data.map((d) => (Number.isFinite(d.fitness) ? d.fitness : 0)),
      );
      return max > 0 ? max : undefined;
    }
    if (type === "fatigue") {
      const max = Math.max(
        ...data.map((d) => (Number.isFinite(d.fatigue) ? d.fatigue : 0)),
      );
      return max > 0 ? max : undefined;
    }
    return undefined;
  }, [data, type]);

  const todayData = useMemo(() => {
    return data && data.length > 0 ? data[data.length - 1] : undefined;
  }, [data]);

  const barPercent = useMemo(() => {
    if (type === "fitness")
      return calcClampedPercent(todayData?.fitness, maxValue ?? fallbackMax);
    if (type === "fatigue")
      return calcClampedPercent(todayData?.fatigue, maxValue ?? fallbackMax);
    return 0;
  }, [fallbackMax, maxValue, todayData, type]);

  const tsbValue =
    todayData?.form !== undefined && Number.isFinite(todayData.form)
      ? todayData.form
      : 0;
  const tsbDomainMin = -40;
  const tsbDomainMax = 40;
  const tsbFillPercent = clamp(
    ((tsbValue - tsbDomainMin) / (tsbDomainMax - tsbDomainMin)) * 100,
    0,
    100,
  );
  const tsbZone =
    tsbValue < -30
      ? "danger"
      : tsbValue < -10
        ? "optimal"
        : tsbValue < 5
          ? "neutral"
          : tsbValue < 25
            ? "fresh"
            : "transition";

  // Set color based on type
  const getTypeColor = (type: string) => {
    switch (type) {
      case "fitness":
        return "text-sky-600 dark:text-sky-400";
      case "fatigue":
        return "text-violet-600 dark:text-violet-400";
      case "form":
        return "text-slate-600 dark:text-slate-400";
      default:
        return "text-foreground";
    }
  };

  const getAcmpSwatchColor = (v: number | null) => {
    if (v == null) return tokenPalette["gray-400"];
    if (v >= 1.5) return tokenPalette["red-500"];
    if (v >= 0.8 && v <= 1.3) return tokenPalette["green-500"];
    return tokenPalette["gray-400"];
  };

  const isSelected = pmcSelectedStat?.id === type;
  const selectedClass =
    type === "fitness"
      ? "bg-info-soft ring-1 ring-info/30"
      : type === "fatigue"
        ? "bg-load-soft ring-1 ring-load/30"
        : "bg-muted ring-1 ring-foreground/15";
  const focusClass =
    type === "fitness"
      ? "focus-visible:ring-sky-400/45"
      : type === "fatigue"
        ? "focus-visible:ring-violet-400/45"
        : "focus-visible:ring-slate-300/60";

  const selectMetric = () => {
    if (!isSelected) setPmcSelectedStat(type, type);
  };

  return (
    <div
      role="radio"
      aria-checked={isSelected}
      aria-label={`${title} (${typeAbbr})`}
      tabIndex={0}
      className={cn(
        "flex min-w-0 cursor-pointer flex-col rounded-card bg-card shadow-card transition-[background-color,box-shadow] hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
        focusClass,
        isSelected && selectedClass,
        className,
      )}
      onClick={selectMetric}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        selectMetric();
      }}
    >
      <div className="flex flex-col gap-3 px-3 py-2 md:gap-4">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 text-sm font-medium text-muted-foreground">
            <span className="min-w-0 truncate">{title}</span>
            <span
              className={cn(
                "rounded-badge bg-muted px-2 py-1 text-caption text-muted-foreground",
                isSelected && getTypeColor(type),
              )}
            >
              {typeAbbr}
            </span>
          </div>
          <Dialog>
            <DialogTrigger asChild>
              <button
                type="button"
                className="inline-flex cursor-pointer items-center justify-center text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={t("metricsExplanation")}
                onClick={(event) => event.stopPropagation()}
              >
                <HugeIcon icon={HelpCircleIcon} className="h-4 w-4" aria-hidden="true" />
              </button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>{t(`${type}.title`)}</DialogTitle>
                <DialogDescription>
                  <span>{t(`${type}.description`)}</span>
                </DialogDescription>
              </DialogHeader>
            </DialogContent>
          </Dialog>
        </div>
        <div className="flex items-center justify-between gap-2 text-2xl font-medium">
          <div className="relative flex min-w-0 items-baseline gap-1">
            <span
              className={cn(
                "truncate font-medium transition-opacity duration-200",
                getTypeColor(type),
                isLoading && "opacity-30",
              )}
            >
              {value || EMPTY_METRIC_VALUE}
            </span>
            {unit && (
              <span
                className={cn(
                  "text-muted-foreground text-mobile-caption pc:text-xs transition-opacity duration-200",
                  isLoading && "opacity-30",
                )}
              >
                {unit}
              </span>
            )}
          </div>
          {type === "form" && (
            <Dialog>
              <DialogTrigger asChild>
                <Button
                  size={"sm"}
                  type="button"
                  variant={"ghost"}
                  className="gap-2"
                  onClick={(event) => event.stopPropagation()}
                >
                  <span
                    className={cn("text-mobile-caption pc:text-xs font-medium")}
                    style={{ color: getAcmpSwatchColor(acmp) }}
                  >
                    {formatMetricValue("acRatio", acmp)}
                  </span>
                  <span className="text-mobile-caption pc:text-xs">ACMP</span>
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>{t("acmpHelp.title")}</DialogTitle>
                  <DialogDescription>
                    <div className="space-y-2 text-sm">
                      <p>{t("acmpHelp.formula")}</p>
                      <p>{t("acmpHelp.sweet")}</p>
                      <p>{t("acmpHelp.danger")}</p>
                      <p>{t("acmpHelp.advice")}</p>
                    </div>
                  </DialogDescription>
                </DialogHeader>
              </DialogContent>
            </Dialog>
          )}
        </div>

        {type !== "form" && (
          <div className="relative h-4 bg-muted rounded-micro w-full overflow-hidden">
            <div
              className={cn(
                "absolute inset-0",
                type === "fitness"
                  ? "bg-[hsl(var(--sky-500)/0.16)]"
                  : "bg-[hsl(var(--violet-500)/0.16)]",
              )}
            />
            <div
              className={cn(
                "absolute left-0 top-0 h-4 rounded-micro",
                type === "fitness"
                  ? "bg-[hsl(var(--sky-500)/0.85)]"
                  : "bg-[hsl(var(--violet-500)/0.85)]",
              )}
              style={{ width: `${barPercent}%` }}
            />
          </div>
        )}

        {type === "form" && (
          <div className="relative h-4 bg-muted rounded-micro w-full overflow-hidden">
            <div
              className="absolute left-0 top-0 h-4 bg-[hsl(var(--red-400)/0.16)]"
              style={{
                width: `${((-30 - tsbDomainMin) / (tsbDomainMax - tsbDomainMin)) * 100}%`,
              }}
            />
            <div
              className="absolute top-0 h-4 bg-[hsl(var(--emerald-500)/0.16)]"
              style={{
                left: `${((-30 - tsbDomainMin) / (tsbDomainMax - tsbDomainMin)) * 100}%`,
                width: `${((-10 - -30) / (tsbDomainMax - tsbDomainMin)) * 100}%`,
              }}
            />
            <div
              className="absolute top-0 h-4 bg-[hsl(var(--slate-300)/0.16)]"
              style={{
                left: `${((-10 - tsbDomainMin) / (tsbDomainMax - tsbDomainMin)) * 100}%`,
                width: `${((5 - -10) / (tsbDomainMax - tsbDomainMin)) * 100}%`,
              }}
            />
            <div
              className="absolute top-0 h-4 bg-[hsl(var(--sky-500)/0.16)]"
              style={{
                left: `${((5 - tsbDomainMin) / (tsbDomainMax - tsbDomainMin)) * 100}%`,
                width: `${((25 - 5) / (tsbDomainMax - tsbDomainMin)) * 100}%`,
              }}
            />
            <div
              className="absolute top-0 h-4 bg-[hsl(var(--amber-500)/0.16)]"
              style={{
                left: `${((25 - tsbDomainMin) / (tsbDomainMax - tsbDomainMin)) * 100}%`,
                width: `${Math.max(
                  0,
                  100 -
                    ((-30 - tsbDomainMin) / (tsbDomainMax - tsbDomainMin)) *
                      100 -
                    ((-10 - -30) / (tsbDomainMax - tsbDomainMin)) * 100 -
                    ((5 - -10) / (tsbDomainMax - tsbDomainMin)) * 100 -
                    ((25 - 5) / (tsbDomainMax - tsbDomainMin)) * 100,
                )}%`,
              }}
            />
            <div
              className={cn(
                "absolute left-0 top-0 h-4 rounded-micro",
                tsbZone === "danger"
                  ? "bg-[hsl(var(--red-400)/0.85)]"
                  : tsbZone === "optimal"
                    ? "bg-[hsl(var(--emerald-500)/0.85)]"
                    : tsbZone === "neutral"
                      ? "bg-[hsl(var(--slate-300)/0.85)]"
                      : tsbZone === "fresh"
                        ? "bg-[hsl(var(--sky-500)/0.85)]"
                        : "bg-[hsl(var(--amber-500)/0.85)]",
              )}
              style={{ width: `${tsbFillPercent}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
};

export default PMCStat;
