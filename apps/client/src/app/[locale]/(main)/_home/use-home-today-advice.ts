"use client";

import { useMemo, useRef } from "react";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  getAiTodaySuggestion,
  readAuthorizedWeatherLocation,
  type AiTodaySuggestionResponse,
} from "@/api/ai-today-suggestion";
import {
  useAiDataConsent,
  type AiDataConsentStatus,
} from "@/api/ai-data-consent";
import type { V2HomeTodayAdvice } from "@/api/v2-home";
import { queryKeys } from "@/lib/query-keys";
import { createTodaySuggestionRefetchInterval } from "@/lib/today-suggestion-refresh";

export type HomeTodayAdviceStatus =
  | "loading"
  | "ready"
  | "consent_required"
  | "error";

function isTodayAdviceExpired(
  advice: unknown,
  now = Date.now(),
): boolean {
  if (!advice || typeof advice !== "object" || !("validUntil" in advice)) {
    return false;
  }
  const validUntil = (advice as { validUntil?: unknown }).validUntil;
  if (typeof validUntil !== "string" || !validUntil) return false;
  const expiresAt = Date.parse(validUntil);
  return Number.isFinite(expiresAt) && expiresAt <= now;
}

function isUsableV2TodayAdvice(
  advice: V2HomeTodayAdvice | AiTodaySuggestionResponse | null | undefined,
): advice is AiTodaySuggestionResponse {
  return Boolean(
    advice &&
      typeof advice === "object" &&
      "version" in advice &&
      advice.version === 2 &&
      advice.summary?.trim() &&
      !isTodayAdviceExpired(advice),
  );
}

export function useHomeTodayAdvice({
  locale,
  deviceTimezone,
  publicDemoActive,
  serverTodayAdvice,
  serverConsent,
  serverDataUpdatedAt,
}: {
  locale: string;
  deviceTimezone: string | null;
  publicDemoActive: boolean;
  serverTodayAdvice?: V2HomeTodayAdvice | AiTodaySuggestionResponse | null;
  serverConsent?: AiDataConsentStatus | null;
  serverDataUpdatedAt?: number;
}) {
  const queryClient = useQueryClient();
  const fallbackUpdatedAt = useRef(Date.now()).current;
  const cachedConsent = queryClient.getQueryData<AiDataConsentStatus>(
    queryKeys.ai.dataConsent(),
  );
  const aiConsent = useAiDataConsent({
    enabled: !publicDemoActive,
    initialData:
      cachedConsent !== undefined ? undefined : (serverConsent ?? undefined),
    staleTime: 5 * 60_000,
  });
  const effectiveConsent = publicDemoActive
    ? null
    : aiConsent.data !== undefined
      ? aiConsent.data
      : (serverConsent ?? null);
  const hasAiDataConsent = effectiveConsent?.granted === true;
  const isConsentDeclined =
    !publicDemoActive &&
    effectiveConsent !== null &&
    effectiveConsent.granted === false;
  const isConsentPending =
    !publicDemoActive && effectiveConsent === null && aiConsent.isPending;
  const isConsentError =
    !publicDemoActive && effectiveConsent === null && aiConsent.isError;
  const canUseAiSuggestion = publicDemoActive || hasAiDataConsent;

  const consentScope = publicDemoActive
    ? "public-demo"
    : (effectiveConsent?.decidedAt ?? "consented");

  const adviceRefetchInterval = useMemo(
    () => createTodaySuggestionRefetchInterval(),
    // Each query identity owns a separate transient-response retry budget.
    [locale, deviceTimezone, publicDemoActive, consentScope],
  );

  // Public Demo suggestions are deterministic read-only snapshots. Seed the
  // query cache directly from SSR so hydration does not trigger a redundant
  // POST /ai/today-suggestion that would overwrite the first-paint LCP.
  // Non-demo users keep the AS01 background verification contract intact.
  const seededDemoInitialData =
    publicDemoActive && isUsableV2TodayAdvice(serverTodayAdvice)
      ? serverTodayAdvice
      : undefined;

  const adviceQuery = useQuery({
    queryKey: [
      "v2-home-today-advice",
      locale,
      deviceTimezone,
      consentScope,
    ] as const,
    queryFn: async ({ signal }) =>
      getAiTodaySuggestion(
        locale,
        deviceTimezone ?? undefined,
        hasAiDataConsent ? await readAuthorizedWeatherLocation() : null,
        signal,
      ),
    enabled: deviceTimezone !== null && canUseAiSuggestion,
    ...(seededDemoInitialData
      ? {
          initialData: seededDemoInitialData,
          initialDataUpdatedAt: serverDataUpdatedAt ?? fallbackUpdatedAt,
        }
      : {}),
    placeholderData: keepPreviousData,
    meta: { errorSurface: "silent" },
    staleTime: 5 * 60_000,
    refetchInterval: adviceRefetchInterval,
    refetchIntervalInBackground: false,
    refetchOnReconnect: true,
    retry: false,
  });

  const verifiedAdvice =
    adviceQuery.data && !adviceQuery.isPlaceholderData
      ? adviceQuery.data
      : null;
  const verifiedExpired = isTodayAdviceExpired(verifiedAdvice);
  const serverAdviceUsable =
    !adviceQuery.isError &&
    Boolean(serverTodayAdvice?.summary?.trim()) &&
    !isTodayAdviceExpired(serverTodayAdvice);

  const resolvedAdvice =
    isConsentDeclined || isConsentError
      ? null
      : verifiedAdvice && !verifiedExpired
        ? verifiedAdvice
        : !verifiedAdvice && serverAdviceUsable
          ? serverTodayAdvice ?? null
          : null;
  const hasResolvedAdvice = Boolean(resolvedAdvice?.summary?.trim());

  let status: HomeTodayAdviceStatus;
  if (isConsentDeclined) {
    status = "consent_required";
  } else if (isConsentError) {
    status = "error";
  } else if (adviceQuery.isError && (!verifiedAdvice || verifiedExpired)) {
    // Never keep displaying stale/unverified or expired actionable advice when
    // refresh fails; surface explicit error + retry instead.
    status = "error";
  } else if (hasResolvedAdvice) {
    status = "ready";
  } else if (
    isConsentPending ||
    (canUseAiSuggestion && adviceQuery.isPending && !adviceQuery.isError) ||
    (canUseAiSuggestion && verifiedExpired && adviceQuery.isFetching)
  ) {
    status = "loading";
  } else {
    status = "error";
  }

  const isVerified = Boolean(
    verifiedAdvice && !verifiedExpired && status === "ready",
  );

  return {
    status,
    isLoading: status === "loading",
    isError: status === "error",
    isConsentRequired: status === "consent_required",
    isVerified,
    hasAiDataConsent,
    resolvedAdvice: status === "ready" ? resolvedAdvice : null,
    todayAdvice: adviceQuery.data,
    refetch: adviceQuery.refetch,
  };
}
