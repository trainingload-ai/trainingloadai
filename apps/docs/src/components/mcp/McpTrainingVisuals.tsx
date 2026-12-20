import { useId } from "react";
import type messages from "@trainingloadai/messages/docs/en.json";
import { FeaturesPlatformBrandIcon } from "@/components/features/FeaturesBrandIcons";
import styles from "./mcp-client-page.module.css";

type Charts = typeof messages.mcpClientPages.common.charts;
type Props = { copy: Charts };

// Illustrated training week. Bar widths encode minutes, heights encode intensity.
const workout = [
  [15, 2],
  [8, 4],
  [3, 1],
  [8, 4],
  [3, 1],
  [8, 4],
  [3, 1],
  [8, 4],
  [10, 1],
];
const zone = (n: number) => "var(--visual-zones-" + (n - 1) + ")";
const fitness = "var(--chart-fitness)";
const fatigue = "var(--chart-fatigue)";
const recovery = "var(--chart-recovery)";

function Load({ copy }: Props) {
  return (
    <div className={styles.load} role="group" aria-label={copy.load}>
      <span>
        <i style={{ background: fitness }} />
        CTL <b>68</b> <small>+4.2</small>
      </span>
      <span>
        <i style={{ background: fatigue }} />
        ATL <b>74</b>
      </span>
      <span>
        <i style={{ background: recovery }} />
        TSB <b>−6</b> <small>{copy.optimal}</small>
      </span>
    </div>
  );
}

function Skyline({ mini = false }: { mini?: boolean }) {
  return (
    <svg
      viewBox="0 0 396 84"
      preserveAspectRatio="none"
      height={mini ? 20 : 84}
      width="100%"
      aria-hidden="true"
    >
      {!mini && (
        <path
          d="M0 12H396 M0 41H396 M0 70H396"
          stroke="var(--divider)"
          strokeDasharray="3 4"
        />
      )}
      {workout.map(([minutes, z], i) => {
        const x = workout.slice(0, i).reduce((acc, [m]) => acc + m * 6, 0);
        const height = z * 18;
        return (
          <rect
            key={x}
            x={x}
            width={minutes * 6 - (mini ? 5 : 2)}
            y={84 - height}
            height={height}
            rx={mini ? 5 : 3}
            fill={zone(z)}
          />
        );
      })}
    </svg>
  );
}

function Schedule({
  rows,
  mini = false,
}: {
  rows: string[][];
  mini?: boolean;
}) {
  return (
    <div className={styles.schedule}>
      {rows.map(([day, session, detail]) => (
        <div key={day}>
          <span>{day}</span>
          <b>{session}</b>
          {mini && (
            <span className="w-1/5">
              {detail === "Z4" ? (
                <Skyline mini />
              ) : detail === "Z2" ? (
                <span
                  className="block h-2 rounded-xs"
                  style={{ background: zone(2) }}
                />
              ) : null}
            </span>
          )}
          <span>{detail}</span>
        </div>
      ))}
    </div>
  );
}

export function WeekPreview({ copy }: Props) {
  return (
    <>
      <Load copy={copy} />
      <div>
        <Skyline />
        <div className={styles.legend}>
          <span>{copy.warmup}</span>
          <b>{copy.intervals}</b>
          <span>{copy.cooldown}</span>
        </div>
      </div>
      <Schedule rows={copy.week} />
      <div className={styles.legend}>
        <span>{copy.push}</span>
        <b>Garmin · COROS</b>
      </div>
    </>
  );
}

export function CalendarPreview({ copy }: Props) {
  return (
    <>
      <Schedule rows={copy.calendar} mini />
      <div className={styles.legend}>
        <b>{copy.push}</b>
        <div
          className="flex items-center gap-2"
          role="img"
          aria-label="Garmin, COROS, Wahoo, Suunto, Intervals.icu"
        >
          {(["garmin", "coros", "wahoo", "suunto", "intervals"] as const).map(
            (id) => (
              <FeaturesPlatformBrandIcon
                key={id}
                id={id}
                className={
                  id === "intervals"
                    ? "size-7 rounded-[7px] bg-[#dd0447]/10 dark:bg-[#dd0447]/16"
                    : "size-7 rounded-[7px]"
                }
              />
            ),
          )}
        </div>
      </div>
    </>
  );
}

export function FuelPreview({
  copy,
  race = false,
}: Props & { race?: boolean }) {
  const km = race ? [0, 10, 20, 32, 42.2] : [0, 7, 14, 21, 26];
  const distance = km[4];
  const duration = race ? 200 : 125;
  const gelTimes = Array.from(
    { length: duration / 25 - 1 },
    (_, i) => (i + 1) * 25,
  );
  return (
    <>
      <div className={styles.fuel}>
        {[65, 620, race ? 500 : 520].map((n, i) => (
          <div key={n}>
            {copy.fuel[i]}
            <span>
              <b>{n}</b> {["g", "ml", "mg"][i]}/hr
            </span>
          </div>
        ))}
      </div>
      {!race && (
        <div>
          <div className={styles.legend}>
            <span>{copy.drift}</span>
            <b>2.8% · 166 bpm</b>
          </div>
          <svg
            width="100%"
            height="52"
            viewBox="0 0 400 52"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M0 8H400 M0 32H400"
              stroke="var(--divider)"
              strokeDasharray="4 4"
            />
            <path
              d={curve(
                [46, 30, 26, 29, 23, 25, 21, 24, 22, 16, 18, 14, 16, 10],
                400,
              )}
              stroke={zone(4)}
              strokeWidth={2.4}
              fill="none"
            />
          </svg>
        </div>
      )}
      <div>
        <div className={styles.legend}>
          <span>{copy.gel}</span>
          <b>
            {race ? copy.raceGels : gelTimes.map((t) => t + "m").join(" · ")}
          </b>
        </div>
        <div className={styles.timeline}>
          {km.slice(1).map((end, i) => (
            <span
              key={end}
              style={{ flex: end - km[i], background: zone(i + 1) }}
            />
          ))}
          {gelTimes.map((t) => (
            <i key={t} style={{ left: (100 * t) / duration + "%" }} />
          ))}
        </div>
        <div className={styles.distance}>
          {km.map((n) => (
            <span key={n} style={{ left: (100 * n) / distance + "%" }}>
              {n} km
            </span>
          ))}
        </div>
      </div>
      {!race && <div className={styles.rule}>{copy.profile}</div>}
    </>
  );
}

// Cubic midpoints avoid overshooting the sampled peaks in the load curves.
function curve(points: number[], width: number) {
  const step = width / (points.length - 1);
  return points
    .map((y, i) => {
      if (!i) return `M0 ${y}`;
      const mid = (i - 0.5) * step;
      return `C${mid} ${points[i - 1]} ${mid} ${y} ${i * step} ${y}`;
    })
    .join(" ");
}

const stress = [
  45, 21, 76, 55, 14, 10, 42, 65, 32, 6, 24, 51, 71, 22, 46, 15, 9, 72, 33, 54,
  29,
];
const ctl = curve(
  [
    62, 62, 57, 55, 56, 57, 54, 50, 48, 49, 49, 46, 41, 41, 39, 40, 42, 36, 35,
    33, 32,
  ],
  420,
);
const atl = curve(
  [
    53, 60, 32, 20, 32, 46, 39, 17, 22, 43, 49, 34, 11, 21, 16, 30, 45, 15, 20,
    10, 17,
  ],
  420,
);

export function RecoveryPreview({ copy }: Props) {
  const gradient = useId();
  return (
    <>
      <Load copy={copy} />
      <svg
        viewBox="0 0 420 92"
        width="100%"
        height="92"
        preserveAspectRatio="none"
        role="img"
        aria-label={copy.loadChart}
      >
        <defs>
          <linearGradient id={gradient} x2="0" y2="1">
            <stop stopColor={fitness} stopOpacity=".25" />
            <stop offset="1" stopColor={fitness} stopOpacity=".02" />
          </linearGradient>
        </defs>
        <path
          d="M0 16H420 M0 46H420 M0 76H420"
          stroke="var(--divider)"
          strokeDasharray="4 4"
        />
        {stress.map((height, i) => (
          <rect
            key={i}
            x={i * 20 + 4}
            width={12}
            height={height}
            y={92 - height}
            rx={2}
            fill="currentColor"
            opacity=".09"
          />
        ))}
        <path d={ctl + " L420 92H0Z"} fill={"url(#" + gradient + ")"} />
        <path d={ctl} stroke={fitness} fill="none" strokeWidth={2.6} />
        <path d={atl} stroke={fatigue} fill="none" strokeWidth={2.2} />
      </svg>
      <div className={styles.sleep}>
        <div>
          <div className={styles.legend}>
            {copy.sleep}
            <b>7h 48m</b>
          </div>
          <div className="mt-3 flex h-3 gap-px overflow-hidden rounded-sm">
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
                  background: "var(--visual-sleep-" + stage + ")",
                  flex: [6, 12, 10, 6, 9, 16, 7, 22, 12][i],
                }}
              />
            ))}
          </div>
        </div>
        <div>
          <div className={styles.legend}>
            {copy.hrv}
            <b>64 ms</b>
          </div>
          <svg
            viewBox="0 0 180 32"
            width="100%"
            height="32"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d={curve([9, 15, 4, 13, 10, 19, 24], 180)}
              stroke={recovery}
              fill="none"
              strokeWidth={2.4}
            />
          </svg>
        </div>
      </div>
    </>
  );
}

export function ZonesPreview({ copy }: Props) {
  const shares = [18, 56, 14, 9, 3];
  return (
    <>
      <div>
        <div className={styles.legend}>
          <b>{copy.zones}</b>
          {copy.period}
        </div>
        <div className="mt-5 mb-3 flex h-7 gap-0.5">
          {shares.map((n, i) => (
            <span
              key={n}
              className="rounded-sm"
              style={{ flex: n, background: zone(i + 1) }}
            />
          ))}
        </div>
        <div className={styles.zones}>
          {shares.map((n, i) => (
            <span key={n}>
              <i style={{ background: zone(i + 1) }} />Z{i + 1} <b>{n}%</b>
            </span>
          ))}
        </div>
      </div>
      <div className={styles.schedule}>
        {copy.progress.map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <b>{value}</b>
          </div>
        ))}
      </div>
    </>
  );
}
