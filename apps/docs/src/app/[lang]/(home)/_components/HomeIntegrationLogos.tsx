import Image from "next/image";
import { useId } from "react";
import { platformMarkPaths } from "@/components/platform-mark-paths";
import styles from "./home-landing.module.css";

type PlatformId = keyof typeof platformMarkPaths;
export type PlatformNames = Record<PlatformId, string>;

// Crop to the marks themselves, without the surrounding app badges.
const viewBoxes: Record<PlatformId, string> = {
  garmin: "1 0 22 22",
  strava: "0 0 24 24",
  appleHealth: "70 16 98 98",
  coros: "1 1 22 22",
  intervals: "-2 -2 104 104",
  wahoo: "0 24.8261 81.804 40.1838",
  suunto: "63 -4 23 22",
  polar: "24 -2 24 24",
};

const stripOrder = [
  "garmin",
  "strava",
  "appleHealth",
  "coros",
  "intervals",
  "wahoo",
  "suunto",
  "polar",
] as const;

const devices = ["garmin", "coros", "wahoo", "suunto"] as const;
const platforms = ["polar", "strava", "intervals", "appleHealth"] as const;

function PlatformMark({ id }: { id: PlatformId }) {
  const paths = platformMarkPaths[id];
  return (
    <svg
      data-platform={id}
      viewBox={viewBoxes[id]}
      width="20"
      height="20"
      fill="currentColor"
      aria-hidden="true"
    >
      {typeof paths === "string" ? (
        <path d={paths} />
      ) : (
        paths.map((d, index) => (
          <path
            key={d}
            d={d}
            fillOpacity={id === "strava" && index === 1 ? 0.62 : 1}
          />
        ))
      )}
    </svg>
  );
}

export function HomeIntegrationLogos({ names }: { names: PlatformNames }) {
  return (
    <ul translate="no" className={styles.platformStrip}>
      {stripOrder.map((id) => (
        <li key={id} className={styles.platform}>
          <PlatformMark id={id} />
          {names[id]}
        </li>
      ))}
    </ul>
  );
}

function SyncCurves({ ids }: { ids: readonly PlatformId[] }) {
  const gradient = useId();
  const accent = ids.find((id) => id === "garmin" || id === "strava");
  return (
    <svg
      className={styles.syncCurves}
      viewBox="0 0 200 100"
      preserveAspectRatio="none"
      fill="none"
      strokeWidth="1.25"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradient} data-platform={accent}>
          <stop stopColor="currentColor" stopOpacity="0.48" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0.12" />
        </linearGradient>
      </defs>
      {ids.map((id, index) => {
        const y = ((index + 0.5) * 100) / ids.length;
        return (
          <path
            key={id}
            d={`M0 ${y} C92 ${y}, 102 50, 200 50`}
            vectorEffect="non-scaling-stroke"
            stroke={id === accent ? `url(#${gradient})` : undefined}
          />
        );
      })}
    </svg>
  );
}

export function HomePlatformDiagram({
  names,
  destination,
  formats,
  metrics,
}: {
  names: PlatformNames;
  destination: string;
  formats: string;
  metrics: string;
}) {
  return (
    <figure
      aria-labelledby="home-platforms-title"
      translate="no"
      className={styles.syncDiagram}
    >
      {[devices, platforms].map((ids) => (
        <div key={ids[0]} className={styles.syncBranch}>
          <ul role="list">
            {ids.map((id) => (
              <li key={id} className={styles.platform}>
                <PlatformMark id={id} />
                {names[id]}
              </li>
            ))}
          </ul>
          <SyncCurves ids={ids} />
        </div>
      ))}
      <figcaption className={styles.syncCore}>
        <Image src="/LOGO.png" width={56} height={56} alt="" />
        <div className={styles.syncCaption}>
          {destination}
          <div className={styles.syncTokens}>
            <span>{formats}</span>
            <span>{metrics}</span>
          </div>
        </div>
      </figcaption>
    </figure>
  );
}
