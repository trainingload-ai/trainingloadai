export const EMPTY_METRIC_VALUE = "—";

/** The API reports fractional days. Match the native estimate, including a genuine zero. */
export function formatRestEstimate(
  days: number | null | undefined,
  t: (key: "restDays.hourUnit" | "restDays.unit") => string,
) {
  if (days == null || !Number.isFinite(days) || days < 0) {
    return { value: EMPTY_METRIC_VALUE, unit: "" };
  }
  if (days > 0 && days < 1) {
    return {
      value: String(Math.max(1, Math.round(days * 24))),
      unit: t("restDays.hourUnit"),
    };
  }
  return { value: String(days), unit: t("restDays.unit") };
}

export type UnifiedMetricKey =
  | "load"
  | "tss"
  | "ctl"
  | "atl"
  | "tsb"
  | "acRatio"
  | "monotony"
  | "intensity"
  | "vo2Max"
  | "restDays"
  | "power"
  | "wkg"
  | "heartRate"
  | "ratio";

export interface MetricDisplaySpec {
  zhLabel: string;
  enLabel: string;
  abbr?: string;
  unit: string;
  zhUnit?: string;
  decimals: number;
  signed?: boolean;
  useGrouping?: boolean;
}

export const METRIC_DISPLAY_SPECS: Record<UnifiedMetricKey, MetricDisplaySpec> =
  {
    load: {
      zhLabel: "训练负荷",
      enLabel: "Training Load",
      abbr: "TSS",
      unit: "TSS",
      zhUnit: "负荷",
      decimals: 0,
      useGrouping: true,
    },
    tss: {
      zhLabel: "训练负荷",
      enLabel: "Training Load",
      abbr: "TSS",
      unit: "TSS",
      zhUnit: "负荷",
      decimals: 0,
      useGrouping: true,
    },
    ctl: {
      zhLabel: "体能 CTL",
      enLabel: "Fitness CTL",
      abbr: "CTL",
      unit: "",
      decimals: 1,
    },
    atl: {
      zhLabel: "疲劳 ATL",
      enLabel: "Fatigue ATL",
      abbr: "ATL",
      unit: "",
      decimals: 1,
    },
    tsb: {
      zhLabel: "状态 TSB",
      enLabel: "Form TSB",
      abbr: "TSB",
      unit: "",
      decimals: 1,
      signed: true,
    },
    acRatio: {
      zhLabel: "急慢性负荷比 ACWR",
      enLabel: "ACWR",
      abbr: "ACWR",
      unit: "",
      decimals: 2,
    },
    monotony: {
      zhLabel: "训练单调性",
      enLabel: "Monotony",
      unit: "",
      decimals: 2,
    },
    intensity: {
      zhLabel: "综合压力 Strain",
      enLabel: "Training Strain",
      abbr: "Strain",
      unit: "",
      decimals: 0,
      useGrouping: true,
    },
    vo2Max: {
      zhLabel: "最大摄氧量 VO2max",
      enLabel: "VO2max",
      abbr: "VO2max",
      unit: "ml/kg/min",
      decimals: 1,
    },
    restDays: {
      zhLabel: "建议休息",
      enLabel: "Suggested Rest",
      unit: "",
      decimals: 0,
    },
    power: {
      zhLabel: "功率",
      enLabel: "Power",
      abbr: "W",
      unit: "W",
      decimals: 0,
      useGrouping: true,
    },
    wkg: {
      zhLabel: "功体比",
      enLabel: "W/kg",
      abbr: "W/kg",
      unit: "W/kg",
      decimals: 2,
    },
    heartRate: {
      zhLabel: "心率",
      enLabel: "Heart Rate",
      abbr: "HR",
      unit: "bpm",
      decimals: 0,
    },
    ratio: {
      zhLabel: "比率",
      enLabel: "Ratio",
      unit: "",
      decimals: 2,
    },
  };

export function getMetricDisplayName(
  metric: UnifiedMetricKey,
  locale: string = "zh",
): string {
  const spec = METRIC_DISPLAY_SPECS[metric];
  return locale.startsWith("zh") ? spec.zhLabel : spec.enLabel;
}

export function getMetricDisplayUnit(
  metric: UnifiedMetricKey,
  locale?: string,
): string {
  const spec = METRIC_DISPLAY_SPECS[metric];
  if (locale?.startsWith("zh") && spec.zhUnit) {
    return spec.zhUnit;
  }
  return spec.unit;
}

export function formatLoadWithUnit(
  value: number | null | undefined,
  locale: string = "en",
): string {
  if (value == null || !Number.isFinite(value)) return EMPTY_METRIC_VALUE;
  return `${Math.round(value)} ${getMetricDisplayUnit("load", locale)}`;
}

export function normalizeLoadUnitLabel(
  unit: string | undefined,
  locale: string,
): string | undefined {
  if (!unit) return unit;
  if (locale.startsWith("zh") && unit.trim().toUpperCase() === "TSS") {
    return getMetricDisplayUnit("load", locale);
  }
  return unit;
}

export function formatSignedMetricValue(
  value: number | null | undefined,
  decimals: number = 1,
): string {
  if (value == null || !Number.isFinite(value)) return EMPTY_METRIC_VALUE;
  const threshold = 0.5 * Math.pow(10, -decimals);
  if (Math.abs(value) < threshold) {
    return (0).toFixed(decimals);
  }
  const formatted = Math.abs(value).toFixed(decimals);
  return value > 0 ? `+${formatted}` : `-${formatted}`;
}

export function formatMetricValue(
  metric: UnifiedMetricKey,
  value: number | null | undefined,
): string {
  if (value == null || !Number.isFinite(value)) return EMPTY_METRIC_VALUE;
  const spec = METRIC_DISPLAY_SPECS[metric];

  if (spec.signed) {
    return formatSignedMetricValue(value, spec.decimals);
  }

  if (spec.decimals === 0) {
    const rounded = Math.round(value);
    if (spec.useGrouping && Math.abs(rounded) >= 1000) {
      return rounded.toLocaleString("en-US");
    }
    return String(rounded);
  }

  return value.toFixed(spec.decimals);
}

/**
 * Format pace duration in seconds per km/mi, returning em-dash when missing
 * or non-positive instead of misleading "0:00".
 */
export function formatPositivePaceSeconds(
  seconds: number | null | undefined,
): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) {
    return EMPTY_METRIC_VALUE;
  }
  const totalSeconds = Math.round(seconds);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}
