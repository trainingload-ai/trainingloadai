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
  baselineY?: number;
};

const METRIC_TELEMETRY: Record<string, TelemetryMetricConfig> = {
  CTL: {
    value: "68",
    delta: "+4.2",
    window: "42d",
    strokeVar: "var(--chart-fitness)",
    path: "M 4 58 C 36 56, 62 50, 96 42 C 132 34, 168 25, 216 14",
    areaPath:
      "M 4 58 C 36 56, 62 50, 96 42 C 132 34, 168 25, 216 14 L 216 70 L 4 70 Z",
  },
  ATL: {
    value: "74",
    delta: "+9.1",
    window: "7d",
    strokeVar: "var(--chart-fatigue)",
    path: "M 4 54 C 34 52, 58 34, 92 40 C 126 46, 152 24, 184 18 C 198 16, 208 20, 216 16",
    areaPath:
      "M 4 54 C 34 52, 58 34, 92 40 C 126 46, 152 24, 184 18 C 198 16, 208 20, 216 16 L 216 70 L 4 70 Z",
  },
  TSB: {
    value: "-6",
    delta: "CTL − ATL",
    window: "1d",
    strokeVar: "var(--chart-form)",
    path: "M 4 32 C 34 26, 62 44, 98 48 C 132 52, 166 36, 216 40",
    areaPath:
      "M 4 32 C 34 26, 62 44, 98 48 C 132 52, 166 36, 216 40 L 216 70 L 4 70 Z",
    baselineY: 36,
  },
};

/** Tailark Quartz visual-75% telemetry card for CTL / ATL / TSB. */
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
    <article className="flex min-w-0 flex-col">
      {/* 75% Visual Telemetry Stage */}
      <div className={cn(styles.visualCanvas, "min-w-0 p-4 sm:p-5")}>
        <div className={cn(styles.microCard, "min-w-0 p-4")}>
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-2">
              <span
                className={cn(
                  styles.tabular,
                  "font-display text-3xl font-bold leading-none tracking-[-0.03em] text-foreground",
                )}
              >
                {telemetry.value}
              </span>
              <span
                className={cn(
                  styles.tabular,
                  "text-xs font-semibold",
                )}
                style={{ color: telemetry.strokeVar }}
              >
                {telemetry.delta}
              </span>
            </div>
            <span className="rounded-badge bg-surface px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
              {rangeHint} · {telemetry.window}
            </span>
          </div>

          <svg
            viewBox="0 0 220 72"
            className="mt-4 h-20 w-full overflow-visible"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor={telemetry.strokeVar}
                  stopOpacity="0.22"
                />
                <stop
                  offset="100%"
                  stopColor={telemetry.strokeVar}
                  stopOpacity="0.01"
                />
              </linearGradient>
            </defs>
            {telemetry.baselineY ? (
              <line
                x1="4"
                y1={telemetry.baselineY}
                x2="216"
                y2={telemetry.baselineY}
                stroke="var(--divider)"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
            ) : null}
            <path d={telemetry.areaPath} fill={`url(#${gradId})`} />
            <path
              d={telemetry.path}
              fill="none"
              stroke={telemetry.strokeVar}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <circle
              cx="216"
              cy={code === "CTL" ? 14 : code === "ATL" ? 16 : 40}
              r="3.5"
              fill={telemetry.strokeVar}
            />
          </svg>
        </div>
      </div>

      {/* 25% Minimal Caption: 1 bold title + 1 single short line */}
      <h3 className="font-display mt-4 flex items-baseline gap-2 text-base font-bold tracking-[-0.015em] text-foreground">
        <span className={styles.tabular}>{code}</span>
        <span className="text-sm font-medium text-muted-foreground">
          {name}
        </span>
      </h3>
      <p className="mt-1 text-sm leading-6 text-muted-foreground">
        {description}
      </p>
    </article>
  );
}

/** Frameless multi-device brand icon visual array for Section 2 Left. */
export function UnifiedDeviceArrayStage({
  autoPushLabel,
  importLabel,
}: {
  autoPushLabel: string;
  importLabel: string;
}) {
  return (
    <div className={cn(styles.visualCanvas, "p-4 sm:p-5")}>
      <div className={cn(styles.microCard, "p-4 sm:p-5")}>
        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-muted-foreground">
          <span>{autoPushLabel}</span>
          <span className="rounded-badge bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-brand-text">
            7d ⇄
          </span>
        </div>

        <ul className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {TRAINING_LOAD_AUTO_PUSH_PLATFORMS.map((platform) => (
            <li
              key={platform.id}
              className="flex items-center gap-2 rounded-control bg-surface px-3 py-2 text-xs font-semibold text-foreground"
            >
              <EndurancePlatformBrandIcon id={platform.id} className="size-5" />
              <span translate="no" className="truncate">
                {platform.name}
              </span>
            </li>
          ))}
        </ul>

        <div className="mt-4 border-t border-divider pt-3.5">
          <div className="text-[11px] font-medium text-muted-foreground">
            {importLabel}
          </div>
          <ul className="mt-2.5 flex flex-wrap items-center gap-2.5">
            {TRAINING_LOAD_IMPORT_SOURCES.map((source) => (
              <li
                key={source.id}
                className="inline-flex items-center gap-1.5 rounded-control bg-surface px-2.5 py-1.5 text-xs font-medium text-muted-foreground"
              >
                <EndurancePlatformBrandIcon
                  id={source.id}
                  className="size-4"
                />
                <span translate="no">{source.name}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

type ReadinessPreset = {
  barClass: string;
  badgeClass: string;
  percent: number;
  metrics: ReadonlyArray<string>;
};

const READINESS_PRESETS: Record<"build" | "hold" | "recover", ReadinessPreset> = {
  build: {
    barClass: "bg-success",
    badgeClass: "bg-success-soft text-success",
    percent: 84,
    metrics: ["TSB -12", "HRV ✓", "RHR 48"],
  },
  hold: {
    barClass: "bg-warning",
    badgeClass: "bg-warning-soft text-warning",
    percent: 52,
    metrics: ["TSB -24", "HRV -9%", "Drift +4%"],
  },
  recover: {
    barClass: "bg-info",
    badgeClass: "bg-info-soft text-info",
    percent: 24,
    metrics: ["TSB -31", "RHR +5", "BB 34"],
  },
};

/** 3-State Physiological Readiness Signal Card (green / amber / slate-blue indicator bar + intuitive metric chips + crisp action). */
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
    <article className="flex min-w-0 flex-col">
      {/* Visual Signal Stage */}
      <div className={cn(styles.visualCanvas, "min-w-0 overflow-hidden p-4 sm:p-5")}>
        {/* Colored top readiness indicator bar */}
        <div
          aria-hidden="true"
          className={cn("mb-3.5 h-1 w-14 rounded-badge", preset.barClass)}
        />

        <div className={cn(styles.microCard, "min-w-0 p-4")}>
          <div className="flex items-center justify-between gap-2">
            <span
              className={cn(
                "rounded-badge px-2.5 py-0.5 text-xs font-semibold",
                preset.badgeClass,
              )}
            >
              {badge}
            </span>
            <span
              className={cn(
                styles.tabular,
                "text-xs font-semibold text-muted-foreground",
              )}
            >
              {preset.percent}%
            </span>
          </div>

          {/* Metric badges row */}
          <div className="mt-3.5 flex flex-wrap gap-1.5">
            {preset.metrics.map((item) => (
              <span
                key={item}
                translate="no"
                className={cn(
                  styles.tabular,
                  "rounded-control bg-surface px-2 py-1 text-[11px] font-semibold text-foreground",
                )}
              >
                {item}
              </span>
            ))}
          </div>

          {/* Readiness gauge bar */}
          <div
            aria-hidden="true"
            className="mt-3.5 h-1.5 w-full overflow-hidden rounded-badge bg-track"
          >
            <div
              className={cn("h-full rounded-badge", preset.barClass)}
              style={{ width: `${preset.percent}%` }}
            />
          </div>

          <p className="mt-3 truncate text-xs text-muted-foreground">
            {loadSignal} · {recoverySignal}
          </p>
        </div>
      </div>

      {/* Crisp Action Conclusion + 1 Short Action Sentence */}
      <h3 className="font-display mt-4 text-lg font-bold leading-snug tracking-[-0.015em] text-foreground">
        {title}
      </h3>
      <p className="mt-1 text-sm leading-6 text-muted-foreground">
        {coachAction}
      </p>
    </article>
  );
}
