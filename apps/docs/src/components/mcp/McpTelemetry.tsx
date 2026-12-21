import { ArrowRight, Check, ShieldCheck } from "lucide-react";
import { PlanIcon, SleepIcon } from "@/components/icons/client-icons";
import { MCP_CAPABILITY_COUNTS, type McpPromptCardId } from "@/lib/mcp-landing";
import { McpSourceBrandIcon } from "./McpBrandIcons";
import {
  Skyline,
  curve,
  zone,
  fitness,
  fatigue,
  recovery,
} from "./McpChartPrimitives";
import styles from "./mcp-landing.module.css";

// Illustrations use the same palette and interval profile as the client pages.
const stress = [
  28, 10, 40, 32, 14, 7, 36, 52, 19, 12, 25, 35, 59, 14, 31, 11, 7, 58, 28, 46,
  19, 14, 52, 17, 6, 48, 56, 18,
];
const ctl = curve(
  [
    52, 52, 50, 48, 49, 50, 48, 45, 44, 45, 45, 43, 39, 40, 38, 39, 40, 36, 35,
    33, 34, 36, 32, 31, 32, 29, 26, 27,
  ],
  420,
);
const atl = curve(
  [
    45, 51, 30, 24, 34, 45, 31, 17, 26, 42, 44, 33, 12, 26, 19, 31, 46, 16, 22,
    11, 22, 35, 14, 28, 40, 19, 7, 16,
  ],
  420,
);
const taper = [48, 26, 42, 16, 38, 22, 10, 28, 14, 22, 7, 14, 6, 3];

function Projection({ race }: { race: boolean }) {
  const bars = race ? taper : stress;
  const step = 420 / bars.length;
  return (
    <>
      <div className={styles.metrics}>
        <span>
          <i style={{ background: fitness }} />
          CTL <b>{race ? "68 → 65" : 68}</b>
        </span>
        {!race && (
          <span>
            <i style={{ background: fatigue }} />
            ATL <b>74</b>
          </span>
        )}
        <span>
          <i style={{ background: recovery }} />
          TSB <b>{race ? "−6 → +9" : "−6"}</b>
        </span>
      </div>
      <svg
        viewBox="0 0 420 70"
        width="100%"
        height="72"
        preserveAspectRatio="none"
        fill="none"
      >
        <path
          d="M0 12H420 M0 35H420 M0 58H420"
          stroke="var(--divider)"
          strokeDasharray="4 4"
        />
        {bars.map((h, i) => (
          <rect
            key={i}
            x={(i + 0.18) * step}
            y={70 - h}
            width={step * 0.64}
            height={h}
            rx={2}
            fill="currentColor"
            opacity=".09"
          />
        ))}
        <path
          stroke={fitness}
          strokeWidth="2.5"
          d={
            race
              ? curve(
                  [23, 23, 22, 23, 23, 24, 26, 25, 27, 27, 29, 30, 32, 34],
                  420,
                )
              : ctl
          }
        />
        <path
          stroke={race ? recovery : fatigue}
          strokeWidth="2.2"
          d={
            race
              ? curve(
                  [55, 56, 54, 46, 49, 42, 33, 35, 29, 31, 24, 20, 12, 7],
                  420,
                )
              : atl
          }
        />
      </svg>
    </>
  );
}

function Zones({ comparison }: { comparison: boolean }) {
  const shares = [18, 56, 14, 9, 3];
  return (
    <>
      <div className={styles.metrics}>
        <span>
          <b>{comparison ? "4:12 → 4:05 /km" : "265 W · 4:05/km"}</b>
        </span>
      </div>
      <div className={styles.zoneBar}>
        {shares.map((pct, i) => (
          <span key={i} style={{ flex: pct, background: zone(i + 1) }} />
        ))}
      </div>
      <div className={styles.metrics}>
        {shares.map((pct, i) => (
          <span key={i}>
            <i style={{ background: zone(i + 1) }} />Z{i + 1} <b>{pct}%</b>
          </span>
        ))}
      </div>
    </>
  );
}

function Readiness({ scopes }: { scopes?: string }) {
  return (
    <>
      <div className="grid grid-cols-2 items-center gap-x-6 gap-y-2">
        <div className="flex items-center gap-2">
          <SleepIcon size={15} />
          <b>7h 48m</b>
        </div>
        <div>
          HRV <b>64 ms</b>
        </div>
        <div className="flex h-4 gap-px overflow-hidden rounded">
          {[
            "core",
            "deep",
            "core",
            "rem",
            "deep",
            "core",
            "rem",
            "core",
            "rem",
          ].map((stage, i) => (
            <span
              key={i}
              style={{
                background: `var(--visual-sleep-${stage})`,
                flex: [6, 12, 10, 6, 9, 16, 7, 22, 12][i],
              }}
            />
          ))}
        </div>
        <svg
          viewBox="0 0 180 32"
          width="100%"
          height="32"
          preserveAspectRatio="none"
        >
          <path
            d={curve([22, 15, 24, 13, 10, 16, 5], 180)}
            stroke={recovery}
            strokeWidth={2.6}
            fill="none"
          />
        </svg>
      </div>
      {scopes && (
        <span className="flex items-center gap-1.5">
          <ShieldCheck size={15} /> OAuth 2.1 · {MCP_CAPABILITY_COUNTS.scopes}{" "}
          {scopes}
        </span>
      )}
    </>
  );
}

export type McpTelemetryLabels = {
  confirm: string;
  scopes: string;
};

export function McpTelemetry({
  id,
  lang,
  labels,
  capability = false,
}: {
  id: McpPromptCardId;
  lang: string;
  labels: McpTelemetryLabels;
  capability?: boolean;
}) {
  function chart() {
    switch (id) {
      case "weeklyFatigue":
      case "racePrep":
        return <Projection race={id === "racePrep"} />;
      case "blockComparison":
        return <Zones comparison={!capability} />;
      case "sessionReview":
        return (
          <>
            <div className={styles.metrics}>
              <span>15m Z2</span>
              <b>4 × 8m Z4 · 4:05/km</b>
              <span>10m Z1</span>
            </div>
            <Skyline />
          </>
        );
      case "planAdherence": {
        const weekday = new Intl.DateTimeFormat(lang, {
          weekday: "short",
          timeZone: "UTC",
        });
        return (
          <>
            <div className={styles.metrics}>
              <span>
                <PlanIcon size={16} />
                {weekday.format(Date.UTC(2026, 0, capability ? 6 : 8))}
                <b>4 × 8m Z4</b>
                {!capability && (
                  <>
                    <ArrowRight size={14} />
                    <b>{weekday.format(Date.UTC(2026, 0, 9))}</b>
                  </>
                )}
              </span>
              <Skyline mini />
            </div>
            <div className={styles.metrics}>
              <span>
                <McpSourceBrandIcon id="garmin" />
                Garmin
              </span>
              <span>
                <McpSourceBrandIcon id="coros" />
                COROS
              </span>
              <span className={styles.confirm}>
                <Check size={14} />
                {labels.confirm}
              </span>
            </div>
          </>
        );
      }
      case "healthReadiness":
        return <Readiness scopes={capability ? labels.scopes : undefined} />;
    }
  }
  return (
    <div className={styles.telemetry} aria-hidden="true" data-telemetry={id}>
      {chart()}
    </div>
  );
}
