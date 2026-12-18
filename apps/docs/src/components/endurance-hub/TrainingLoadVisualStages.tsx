import {
  TRAINING_LOAD_AUTO_PUSH_PLATFORMS,
  TRAINING_LOAD_IMPORT_SOURCES,
} from "@/lib/training-load-hub";
import { EndurancePlatformBrandIcon } from "./EnduranceHubBrandIcons";
import styles from "./endurance-hub.module.css";
import { cn } from "@/lib/utils";

type TelemetryMetricConfig = {
  value: string;
  delta: string;
  window: string;
  strokeVar: string;
  path: string;
  areaPath: string;
  endY: number;
  baselineY?: number;
};

const METRIC_TELEMETRY: Record<string, TelemetryMetricConfig> = {
  CTL: {
    value: "68",
    delta: "+4.2",
    window: "42d",
    strokeVar: "var(--chart-fitness)",
    path: "M 2 62 C 36 59, 66 52, 104 42 C 142 32, 178 22, 238 12",
    areaPath:
      "M 2 62 C 36 59, 66 52, 104 42 C 142 32, 178 22, 238 12 L 238 74 L 2 74 Z",
    endY: 12,
  },
  ATL: {
    value: "74",
    delta: "+9.1",
    window: "7d",
    strokeVar: "var(--chart-fatigue)",
    path: "M 2 56 C 36 54, 64 34, 100 40 C 138 46, 166 22, 202 16 C 218 14, 228 18, 238 15",
    areaPath:
      "M 2 56 C 36 54, 64 34, 100 40 C 138 46, 166 22, 202 16 C 218 14, 228 18, 238 15 L 238 74 L 2 74 Z",
    endY: 15,
  },
  TSB: {
    value: "-6",
    delta: "CTL − ATL",
    window: "1d",
    strokeVar: "var(--chart-form)",
    path: "M 2 34 C 38 28, 70 46, 108 50 C 146 54, 184 36, 238 42",
    areaPath:
      "M 2 34 C 38 28, 70 46, 108 50 C 146 54, 184 36, 238 42 L 238 74 L 2 74 Z",
    endY: 42,
    baselineY: 38,
  },
};

/** Single-layer borderless apps/client telemetry card (p-5, 0 border, 0 nested boxes). */
export function LoadTelemetryCard({
  code,
  name,
  description,
  rangeHint,
}: {
  code: string;
  name: string;
  description: string;
  rangeHint: string;
}) {
  const telemetry = METRIC_TELEMETRY[code] ?? METRIC_TELEMETRY.CTL;
  const gradId = `tl-spark-${code.toLowerCase()}`;

  return (
    <article
      data-hub-card="telemetry"
      className={cn(styles.flatCard, "flex min-w-0 flex-col p-5")}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: telemetry.strokeVar }}
          />
          <h3 className="truncate text-sm font-semibold text-foreground">
            <span className={styles.tabular}>{code}</span>
            <span className="ml-1.5 font-normal text-muted-foreground">
              {name}
            </span>
          </h3>
        </div>
        <span
          className={cn(
            styles.tabular,
            "shrink-0 text-xs font-medium text-muted-foreground",
          )}
        >
          {rangeHint} · {telemetry.window}
        </span>
      </div>

      <div className="mt-3 flex items-baseline gap-2">
        <span
          className={cn(
            styles.tabular,
            "font-display text-3xl font-bold leading-none tracking-[-0.03em] text-foreground",
          )}
        >
          {telemetry.value}
        </span>
        <span
          className={cn(styles.tabular, "text-xs font-semibold")}
          style={{ color: telemetry.strokeVar }}
        >
          {telemetry.delta}
        </span>
      </div>

      {/* Direct client-style curve with soft area gradient & faint chart grid — zero inner box */}
      <svg
        viewBox="0 0 240 76"
        className="mt-4 h-20 w-full overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop
              offset="0%"
              stopColor={telemetry.strokeVar}
              stopOpacity="0.2"
            />
            <stop
              offset="100%"
              stopColor={telemetry.strokeVar}
              stopOpacity="0"
            />
          </linearGradient>
        </defs>
        <line
          x1="2"
          y1="20"
          x2="238"
          y2="20"
          stroke="var(--chart-grid)"
          strokeWidth="1"
        />
        <line
          x1="2"
          y1={telemetry.baselineY ?? 46}
          x2="238"
          y2={telemetry.baselineY ?? 46}
          stroke="var(--chart-grid)"
          strokeDasharray={telemetry.baselineY ? "3 3" : undefined}
          strokeWidth="1"
        />
        <line
          x1="2"
          y1="72"
          x2="238"
          y2="72"
          stroke="var(--chart-grid)"
          strokeWidth="1"
        />
        <path d={telemetry.areaPath} fill={`url(#${gradId})`} />
        <path
          d={telemetry.path}
          fill="none"
          stroke={telemetry.strokeVar}
          strokeWidth="2.25"
          strokeLinecap="round"
        />
        <circle
          cx="238"
          cy={telemetry.endY}
          r="3.25"
          fill={telemetry.strokeVar}
        />
      </svg>

      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        {description}
      </p>
    </article>
  );
}

/** Frameless multi-device official brand pills sitting directly on --background (0 outer box). */
export function UnifiedDeviceArrayStage({
  autoPushLabel,
  importLabel,
}: {
  autoPushLabel: string;
  importLabel: string;
}) {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <span>{autoPushLabel}</span>
          <span className="rounded-badge bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand-text">
            7d ⇄
          </span>
        </div>
        <ul className="mt-3 flex flex-wrap items-center gap-2.5">
          {TRAINING_LOAD_AUTO_PUSH_PLATFORMS.map((platform) => (
            <li
              key={platform.id}
              className="inline-flex items-center gap-2 rounded-control bg-surface px-3 py-2 text-xs font-semibold text-foreground"
            >
              <EndurancePlatformBrandIcon id={platform.id} className="size-5" />
              <span translate="no">{platform.name}</span>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <div className="text-xs font-medium text-muted-foreground">
          {importLabel}
        </div>
        <ul className="mt-2.5 flex flex-wrap items-center gap-2.5">
          {TRAINING_LOAD_IMPORT_SOURCES.map((source) => (
            <li
              key={source.id}
              className="inline-flex items-center gap-2 rounded-control bg-surface px-3 py-2 text-xs font-medium text-muted-foreground"
            >
              <EndurancePlatformBrandIcon id={source.id} className="size-4" />
              <span translate="no">{source.name}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

type ReadinessPreset = {
  dotClass: string;
  textClass: string;
  fillVar: string;
  trackVar: string;
  percent: number;
  summaryMetric: string;
};

const READINESS_PRESETS: Record<"build" | "hold" | "recover", ReadinessPreset> = {
  build: {
    dotClass: "bg-success",
    textClass: "text-success",
    fillVar: "var(--progress-optimal-fill)",
    trackVar: "var(--progress-optimal-track)",
    percent: 84,
    summaryMetric: "TSB -12 · HRV ✓ · RHR 48",
  },
  hold: {
    dotClass: "bg-warning",
    textClass: "text-warning",
    fillVar: "var(--progress-warning-fill)",
    trackVar: "var(--progress-warning-track)",
    percent: 52,
    summaryMetric: "TSB -24 · HRV -9% · +4%",
  },
  recover: {
    dotClass: "bg-info",
    textClass: "text-info",
    fillVar: "var(--progress-fitness-fill)",
    trackVar: "var(--progress-fitness-track)",
    percent: 24,
    summaryMetric: "TSB -31 · RHR +5 · BB 34",
  },
};

/** Single-layer borderless apps/client readiness metric card (p-5, 0 border, 0 nested boxes). */
export function ReadinessSignalCard({
  id,
  badge,
  title,
  loadSignal,
  recoverySignal,
  coachAction,
}: {
  id: "build" | "hold" | "recover";
  badge: string;
  title: string;
  loadSignal: string;
  recoverySignal: string;
  coachAction: string;
}) {
  const preset = READINESS_PRESETS[id];

  return (
    <article
      data-hub-card="readiness"
      className={cn(styles.flatCard, "flex min-w-0 flex-col p-5")}
    >
      {/* Top single row: status dot + label + key telemetry + readiness % */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className={cn("size-2 shrink-0 rounded-full", preset.dotClass)}
          />
          <span className={cn("text-xs font-semibold", preset.textClass)}>
            {badge}
          </span>
        </div>
        <span
          className={cn(
            styles.tabular,
            "shrink-0 text-sm font-bold text-foreground",
          )}
        >
          {preset.percent}%
        </span>
      </div>

      {/* Inline telemetry readout directly on bg-surface */}
      <div
        translate="no"
        className={cn(
          styles.tabular,
          "mt-2.5 truncate text-xs font-semibold text-foreground",
        )}
      >
        {preset.summaryMetric}
      </div>

      {/* Calibrated client progress bar directly on bg-surface */}
      <div
        aria-hidden="true"
        className="mt-2.5 h-2 w-full overflow-hidden rounded-micro"
        style={{ backgroundColor: preset.trackVar }}
      >
        <div
          className="h-full rounded-micro"
          style={{
            width: `${preset.percent}%`,
            backgroundColor: preset.fillVar,
          }}
        />
      </div>

      <h3 className="font-display mt-4 text-base font-bold leading-snug tracking-[-0.015em] text-foreground">
        {title}
      </h3>
      <p className="mt-1 text-sm leading-6 text-muted-foreground">
        {coachAction}
      </p>
      <p className="mt-auto pt-3 text-xs leading-5 text-muted-foreground">
        {loadSignal} · {recoverySignal}
      </p>
    </article>
  );
}
