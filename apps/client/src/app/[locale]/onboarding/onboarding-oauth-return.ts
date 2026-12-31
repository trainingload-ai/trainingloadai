import {
  ONBOARDING_STEP_SLUGS,
  type OnboardingStepNumber,
} from "@shared/onboarding-contract";
import { buildThirdPartyOAuthReturnUrl } from "@/lib/third-party-oauth-result";

export const ONBOARDING_STEP_QUERY_PARAM = "step";
export const ONBOARDING_CONNECTED_QUERY_PARAM = "connected";

const STEP_BY_SLUG: Record<string, OnboardingStepNumber> = {
  // Canonical 3-step slugs
  "data-source": 1,
  data_source: 1,
  profile: 2,
  goal: 3,
  goal_and_finish: 3,
  "goal-and-finish": 3,
  // Legacy 8-step slugs mapped cleanly to the closest 3-step equivalent
  intro: 1,
  import: 1,
  sport: 2,
  "display-units": 2,
  display_units: 2,
  basics: 2,
  "heart-rate": 2,
  heart_rate: 2,
  thresholds: 2,
  "ai-data-consent": 3,
  ai_data_consent: 3,
  "ai-provider": 3,
  ai_provider: 3,
  "operation-analytics-consent": 3,
  operation_analytics_consent: 3,
};

export function parseOnboardingStepParam(
  value: string | null,
): OnboardingStepNumber | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (STEP_BY_SLUG[normalized]) {
    return STEP_BY_SLUG[normalized];
  }
  const numeric = Number(normalized);
  if (numeric === 1 || numeric === 2 || numeric === 3) {
    return numeric;
  }
  return null;
}

export function readOnboardingStepFromLocation(): OnboardingStepNumber {
  if (typeof window === "undefined") return 1;
  const params = new URLSearchParams(window.location.search);
  return parseOnboardingStepParam(params.get(ONBOARDING_STEP_QUERY_PARAM)) ?? 1;
}

export function getOnboardingStepUrl(step: OnboardingStepNumber): string {
  const slug = ONBOARDING_STEP_SLUGS[step];
  if (typeof window === "undefined") {
    return `/onboarding?${ONBOARDING_STEP_QUERY_PARAM}=${slug}`;
  }
  const url = new URL(window.location.href);
  url.searchParams.set(ONBOARDING_STEP_QUERY_PARAM, slug);
  return url.toString();
}

export function replaceOnboardingStepUrl(step: OnboardingStepNumber): void {
  if (typeof window === "undefined") return;
  const nextUrl = getOnboardingStepUrl(step);
  if (nextUrl !== window.location.href) {
    window.history.replaceState(window.history.state, "", nextUrl);
  }
}

/**
 * Builds the exact same-origin OAuth callback URL so every provider returns
 * cleanly to Step 2 (`/onboarding?step=profile&connected=<provider>`) instead
 * of kicking the user to `/account#third-party-connections`.
 */
export function getOnboardingOAuthReturnUrl(
  provider: string,
  options?: { useBetterAuthProviderParam?: boolean },
): string {
  const fallbackPath = `/onboarding?${ONBOARDING_STEP_QUERY_PARAM}=${ONBOARDING_STEP_SLUGS[2]}&${ONBOARDING_CONNECTED_QUERY_PARAM}=${encodeURIComponent(provider)}`;
  if (typeof window === "undefined") {
    return fallbackPath;
  }
  const url = new URL(window.location.href);
  url.searchParams.set(ONBOARDING_STEP_QUERY_PARAM, ONBOARDING_STEP_SLUGS[2]);
  url.searchParams.set(ONBOARDING_CONNECTED_QUERY_PARAM, provider);
  url.hash = "";
  if (options?.useBetterAuthProviderParam) {
    return buildThirdPartyOAuthReturnUrl(url.toString(), provider);
  }
  return url.toString();
}
