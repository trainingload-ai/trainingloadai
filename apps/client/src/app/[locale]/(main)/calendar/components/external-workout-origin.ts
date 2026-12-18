import {
  getThirdPartyProviderDisplayName,
  normalizeThirdPartyProviderLogoKey,
  type ThirdPartyProviderLogoKey,
} from "@/components/icons/third-party-provider-logo";
import type { PlanWorkout } from "@/api/plans";
import { isReadOnlyWorkoutOrigin } from "./calendar-move-model";

export type ExternalWorkoutProviderVisual = {
  id: string;
  displayName: string | null;
  logoProvider: ThirdPartyProviderLogoKey | null;
  monogram?: string;
  railClassName: string;
  isExternalAi?: boolean;
};

const REGISTERED_EXTERNAL_PROVIDERS: Record<
  string,
  Omit<ExternalWorkoutProviderVisual, "isExternalAi">
> = {
  intervals_icu: {
    id: "intervals_icu",
    displayName: "Intervals.icu",
    logoProvider: "intervals_icu",
    railClassName: "bg-palette-rose-500/65 dark:bg-palette-rose-400/70",
  },
  garmin: {
    id: "garmin",
    displayName: "Garmin",
    logoProvider: "garmin",
    railClassName: "bg-palette-sky-500/65 dark:bg-palette-sky-400/70",
  },
  wahoo: {
    id: "wahoo",
    displayName: "Wahoo",
    logoProvider: "wahoo",
    railClassName: "bg-palette-blue-500/65 dark:bg-palette-blue-400/70",
  },
  trainingpeaks: {
    id: "trainingpeaks",
    displayName: "TrainingPeaks",
    logoProvider: null,
    monogram: "TP",
    railClassName: "bg-palette-indigo-500/65 dark:bg-palette-indigo-400/70",
  },
  coros: {
    id: "coros",
    displayName: "COROS",
    logoProvider: "coros",
    railClassName: "bg-palette-amber-500/65 dark:bg-palette-amber-400/70",
  },
  strava: {
    id: "strava",
    displayName: "Strava",
    logoProvider: "strava",
    railClassName: "bg-palette-orange-500/65 dark:bg-palette-orange-400/70",
  },
  polar: {
    id: "polar",
    displayName: "Polar",
    logoProvider: "polar",
    railClassName: "bg-palette-red-500/65 dark:bg-palette-red-400/70",
  },
  suunto: {
    id: "suunto",
    displayName: "Suunto",
    logoProvider: "suunto",
    railClassName: "bg-palette-teal-500/65 dark:bg-palette-teal-400/70",
  },
};

const PROVIDER_KEY_ALIASES: Record<string, string> = {
  intervals_icu: "intervals_icu",
  intervalsicu: "intervals_icu",
  garmin: "garmin",
  garmin_connect: "garmin",
  garmin_china: "garmin",
  garmin_global: "garmin",
  garmin_international: "garmin",
  wahoo: "wahoo",
  trainingpeaks: "trainingpeaks",
  training_peaks: "trainingpeaks",
  coros: "coros",
  strava: "strava",
  polar: "polar",
  suunto: "suunto",
};

const FALLBACK_RAIL_CLASS_NAME =
  "bg-palette-zinc-400/70 dark:bg-palette-zinc-400/65";

export function normalizeExternalWorkoutProviderKey(
  provider: string | null | undefined,
): string | null {
  if (!provider) return null;
  const normalized = provider
    .trim()
    .toLowerCase()
    .replace(/[\s.-]+/g, "_");
  if (!normalized) return null;
  return PROVIDER_KEY_ALIASES[normalized] ?? normalized;
}

export function getExternalWorkoutProviderVisual(
  provider: string | null | undefined,
): ExternalWorkoutProviderVisual {
  const key = normalizeExternalWorkoutProviderKey(provider);
  if (key && Object.hasOwn(REGISTERED_EXTERNAL_PROVIDERS, key)) {
    return REGISTERED_EXTERNAL_PROVIDERS[key];
  }
  const logoProvider = normalizeThirdPartyProviderLogoKey(provider);
  const displayName =
    getThirdPartyProviderDisplayName(provider) ??
    (provider?.trim() ? provider.trim() : null);

  return {
    id: key ?? "external",
    displayName,
    logoProvider,
    railClassName: FALLBACK_RAIL_CLASS_NAME,
  };
}

export function resolveExternalWorkoutOriginVisual(
  workout?: Pick<PlanWorkout, "origin" | "sourceProvider"> | null,
): ExternalWorkoutProviderVisual | null {
  if (!workout || !isReadOnlyWorkoutOrigin(workout)) return null;
  if (workout.origin === "EXTERNAL_AI") {
    return {
      id: "external_ai",
      displayName: null,
      logoProvider: null,
      railClassName: FALLBACK_RAIL_CLASS_NAME,
      isExternalAi: true,
    };
  }
  return getExternalWorkoutProviderVisual(workout.sourceProvider);
}
