import Image from "next/image";
import { cn } from "@/lib/utils";

export const THIRD_PARTY_PROVIDER_LOGOS = {
  strava: {
    name: "Strava",
    src: "/logo/providers/strava.png",
  },
  polar: {
    name: "Polar",
    src: "/logo/providers/polar.png",
  },
  wahoo: {
    name: "Wahoo",
    src: "/logo/providers/wahoo.png",
  },
  suunto: {
    name: "Suunto",
    src: "/logo/providers/suunto.png",
  },
  intervals_icu: {
    name: "Intervals.icu",
    src: "/logo/providers/intervals-icu.png",
  },
  coros: {
    name: "COROS",
    src: "/logo/providers/coros.png",
  },
  garmin: {
    name: "Garmin",
    src: "/logo/providers/garmin.png",
  },
  apple_health: {
    name: "Apple Health",
    src: "/logo/providers/apple-health.svg",
  },
  liftosaur: {
    name: "Liftosaur",
    src: "/logo/providers/liftosaur.svg",
  },
  hevy: {
    name: "Hevy",
    src: "/logo/providers/hevy.svg",
  },
  lyfta: {
    name: "Lyfta",
    src: "/logo/providers/lyfta.svg",
  },
  wger: {
    name: "wger",
    src: "/logo/providers/wger.svg",
  },
} as const satisfies Record<string, { name: string; src: string }>;

export type ThirdPartyProviderLogoKey = keyof typeof THIRD_PARTY_PROVIDER_LOGOS;

export type ThirdPartyProviderLogoSize =
  | "xs"
  | "sm"
  | "md"
  | "lg"
  | "xl"
  | "2xl";

const PROVIDER_ALIASES: Record<string, ThirdPartyProviderLogoKey> = {
  strava: "strava",
  polar: "polar",
  wahoo: "wahoo",
  suunto: "suunto",
  intervals_icu: "intervals_icu",
  intervalsicu: "intervals_icu",
  coros: "coros",
  garmin: "garmin",
  garmin_connect: "garmin",
  garmin_china: "garmin",
  garmin_global: "garmin",
  garmin_international: "garmin",
  apple_health: "apple_health",
  applehealth: "apple_health",
  healthkit: "apple_health",
  liftosaur: "liftosaur",
  hevy: "hevy",
  lyfta: "lyfta",
  wger: "wger",
};

const SIZE_SPECS: Record<
  ThirdPartyProviderLogoSize,
  { frameClass: string; radiusClass: string; pixels: number }
> = {
  xs: { frameClass: "size-3.5", radiusClass: "rounded-xs", pixels: 14 },
  sm: { frameClass: "size-4", radiusClass: "rounded-xs", pixels: 16 },
  md: { frameClass: "size-5", radiusClass: "rounded-xs", pixels: 20 },
  lg: { frameClass: "size-8", radiusClass: "rounded-control", pixels: 32 },
  xl: { frameClass: "size-9", radiusClass: "rounded-control-lg", pixels: 36 },
  "2xl": { frameClass: "size-12", radiusClass: "rounded-card", pixels: 48 },
};

export function normalizeThirdPartyProviderLogoKey(
  provider: string | null | undefined,
): ThirdPartyProviderLogoKey | null {
  if (!provider) return null;
  const normalized = provider
    .trim()
    .toLowerCase()
    .replace(/[\s.-]+/g, "_");
  return PROVIDER_ALIASES[normalized] ?? null;
}

export function isThirdPartyProviderLogo(
  provider: string | null | undefined,
): boolean {
  return normalizeThirdPartyProviderLogoKey(provider) !== null;
}

export function getThirdPartyProviderLogoAsset(
  provider: string | null | undefined,
) {
  const key = normalizeThirdPartyProviderLogoKey(provider);
  return key ? THIRD_PARTY_PROVIDER_LOGOS[key] : null;
}

export function getThirdPartyProviderDisplayName(
  provider: string | null | undefined,
): string | null {
  return getThirdPartyProviderLogoAsset(provider)?.name ?? null;
}

export type ThirdPartyProviderLogoProps = {
  provider: string;
  size?: ThirdPartyProviderLogoSize;
  muted?: boolean;
  showName?: boolean;
  label?: string;
  className?: string;
  containerClassName?: string;
  imageClassName?: string;
  labelClassName?: string;
};

/**
 * Single source of truth for official rounded-square third-party app icons.
 * Adds an inset semantic hairline ring over the icon surface so white-ground
 * icons remain distinct in light mode and dark-ground icons remain distinct in
 * dark mode.
 */
export function ThirdPartyProviderLogo({
  provider,
  size = "lg",
  muted = false,
  showName = false,
  label,
  className,
  containerClassName,
  imageClassName,
  labelClassName,
}: ThirdPartyProviderLogoProps) {
  const key = normalizeThirdPartyProviderLogoKey(provider);
  if (!key) return null;

  const asset = THIRD_PARTY_PROVIDER_LOGOS[key];
  const spec = SIZE_SPECS[size];
  const displayLabel = label ?? asset.name;

  const icon = (
    <span
      data-provider-logo={key}
      className={cn(
        "relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden",
        spec.frameClass,
        spec.radiusClass,
        className,
      )}
    >
      <Image
        src={asset.src}
        alt=""
        width={spec.pixels}
        height={spec.pixels}
        unoptimized
        aria-hidden="true"
        className={cn(
          "block h-full w-full select-none object-cover",
          muted && "grayscale opacity-50",
          imageClassName,
        )}
      />
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0 ring-1 ring-inset ring-foreground/10",
          spec.radiusClass,
        )}
      />
    </span>
  );

  if (!showName && label === undefined) {
    return icon;
  }

  return (
    <span
      className={cn(
        "inline-flex min-w-0 items-center gap-2",
        containerClassName,
      )}
    >
      {icon}
      <span
        translate={label ? undefined : "no"}
        className={cn("truncate", labelClassName)}
      >
        {displayLabel}
      </span>
    </span>
  );
}

type ProviderIconShortcutProps = {
  className?: string;
  size?: ThirdPartyProviderLogoSize;
  muted?: boolean;
};

export function StravaIcon({
  className,
  size = "xl",
  muted,
}: ProviderIconShortcutProps) {
  return (
    <ThirdPartyProviderLogo
      provider="strava"
      size={size}
      muted={muted}
      className={className}
    />
  );
}

export function PolarIcon({
  className,
  size = "xl",
  muted,
}: ProviderIconShortcutProps) {
  return (
    <ThirdPartyProviderLogo
      provider="polar"
      size={size}
      muted={muted}
      className={className}
    />
  );
}

export function WahooIcon({
  className,
  size = "xl",
  muted,
}: ProviderIconShortcutProps) {
  return (
    <ThirdPartyProviderLogo
      provider="wahoo"
      size={size}
      muted={muted}
      className={className}
    />
  );
}

export function SuuntoIcon({
  className,
  size = "xl",
  muted,
}: ProviderIconShortcutProps) {
  return (
    <ThirdPartyProviderLogo
      provider="suunto"
      size={size}
      muted={muted}
      className={className}
    />
  );
}

export function IntervalsIcuIcon({
  className,
  size = "xl",
  muted,
}: ProviderIconShortcutProps) {
  return (
    <ThirdPartyProviderLogo
      provider="intervals_icu"
      size={size}
      muted={muted}
      className={className}
    />
  );
}

export function CorosIcon({
  className,
  size = "xl",
  muted,
}: ProviderIconShortcutProps) {
  return (
    <ThirdPartyProviderLogo
      provider="coros"
      size={size}
      muted={muted}
      className={className}
    />
  );
}

export function GarminIcon({
  className,
  size = "xl",
  muted,
}: ProviderIconShortcutProps) {
  return (
    <ThirdPartyProviderLogo
      provider="garmin"
      size={size}
      muted={muted}
      className={className}
    />
  );
}

export function AppleHealthIcon({
  className,
  size = "xl",
  muted,
}: ProviderIconShortcutProps) {
  return (
    <ThirdPartyProviderLogo
      provider="apple_health"
      size={size}
      muted={muted}
      className={className}
    />
  );
}

export function LiftosaurIcon({
  className,
  size = "xl",
  muted,
}: ProviderIconShortcutProps) {
  return (
    <ThirdPartyProviderLogo
      provider="liftosaur"
      size={size}
      muted={muted}
      className={className}
    />
  );
}

export function HevyIcon({
  className,
  size = "xl",
  muted,
}: ProviderIconShortcutProps) {
  return (
    <ThirdPartyProviderLogo
      provider="hevy"
      size={size}
      muted={muted}
      className={className}
    />
  );
}

export function LyftaIcon({
  className,
  size = "xl",
  muted,
}: ProviderIconShortcutProps) {
  return (
    <ThirdPartyProviderLogo
      provider="lyfta"
      size={size}
      muted={muted}
      className={className}
    />
  );
}

export function WgerIcon({
  className,
  size = "xl",
  muted,
}: ProviderIconShortcutProps) {
  return (
    <ThirdPartyProviderLogo
      provider="wger"
      size={size}
      muted={muted}
      className={className}
    />
  );
}
