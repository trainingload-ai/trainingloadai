import { McpSourceBrandIcon } from "@/components/mcp/McpBrandIcons";
import styles from "./home-landing.module.css";

const platformIds = [
  "garmin",
  "strava",
  "appleHealth",
  "coros",
  "intervals",
  "wahoo",
  "suunto",
  "polar",
] as const;

export type PlatformNames = Record<(typeof platformIds)[number], string>;

function WahooIcon() {
  return (
    <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-[7px] bg-[#009ddd] text-white">
      {/* W from the official wordmark in public/logo/wahoo.svg */}
      <svg viewBox="0 24.8261 81.804 40.1838" className="w-5" aria-hidden="true">
        <path
          d="M26.3106 46.6057L36.5976 24.8261H45.2064L55.4935 46.6057L65.7805 24.8261H81.804L60.4393 65.0099H51.0317L40.9061 43.0032L30.7804 65.0099H21.3728L0 24.8261H16.1042L26.3106 46.6057Z"
          fill="currentColor"
        />
      </svg>
    </span>
  );
}

export function HomeIntegrationLogos({
  names,
  variant,
}: {
  names: PlatformNames;
  variant: "hero" | "grid";
}) {
  const grid = variant === "grid";
  return (
    <ul
      translate="no"
      className={grid ? styles.platformGrid : styles.platformStrip}
    >
      {platformIds.map((id) => (
        <li
          key={id}
          data-home-card={grid || undefined}
          className={styles.platform}
        >
          {id === "wahoo" ? (
            <WahooIcon />
          ) : (
            <McpSourceBrandIcon id={id} className="size-7" />
          )}
          {names[id]}
        </li>
      ))}
    </ul>
  );
}
