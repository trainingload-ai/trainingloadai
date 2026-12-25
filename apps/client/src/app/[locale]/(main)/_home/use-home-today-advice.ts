"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ApiFetchError } from "@/lib/api";
import {
  getAiTodaySuggestion,
  openTodaySuggestion,
  readAuthorizedWeatherLocation,
  type AiTodaySuggestionResponse,
  type TodaySuggestionAccessState,
  type TodaySuggestionPayloadV3,
  type TodaySuggestionRefreshState,
} from "@/api/ai-today-suggestion";
import {
  useAiDataConsent,
  type AiDataConsentStatus,
} from "@/api/ai-data-consent";
import { useIsAiDataConsentRequired } from "@/api/runtime-capabilities";
import type { V2HomeTodayAdvice } from "@/api/v2-home";
import { queryKeys } from "@/lib/query-keys";
import { createTodaySuggestionRefetchInterval } from "@/lib/today-suggestion-refresh";
import { isTodaySuggestionResponseV3 } from "@shared/ai-today-suggestion-contract";

export type HomeTodayAdviceStatus =
  | "loading"
  | "ready"
  | "consent_required"
  | "ai_not_configured"
  | "access_denied"
  | "syncing"
  | "generating"
  | "error";

function asV3Response(
  value: V2HomeTodayAdvice | AiTodaySuggestionResponse | null | undefined,
): AiTodaySuggestionResponse | null {
  if (!isTodaySuggestionResponseV3(value)) return null;
  return value;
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
  const openingTokensRef = useRef<Set<string>>(new Set());
  const [optimisticallyOpenedTokens, setOptimisticallyOpenedTokens] = useState<
    ReadonlySet<string>
  >(() => new Set());

  const consentRequired = useIsAiDataConsentRequired();
  const cachedConsent = queryClient.getQueryData<AiDataConsentStatus>(
    queryKeys.ai.dataConsent(),
  );
  const aiConsent = useAiDataConsent({
    enabled: consentRequired && !publicDemoActive,
    initialData:
      cachedConsent !== undefined ? undefined : (serverConsent ?? undefined),
    staleTime: 5 * 60_000,
  });
  const effectiveConsent =
    !consentRequired || publicDemoActive
      ? null
      : aiConsent.data !== undefined
        ? aiConsent.data
        : (serverConsent ?? null);
  const hasAiDataConsent = !consentRequired || effectiveConsent?.granted === true;
  const isConsentDeclined =
    consentRequired &&
    !publicDemoActive &&
    effectiveConsent !== null &&
    effectiveConsent.granted === false &&
    effectiveConsent.state !== "UNAVAILABLE";
  const isConsentPending =
    consentRequired &&
    !publicDemoActive &&
    effectiveConsent === null &&
    aiConsent.isPending;
  const isConsentError =
    consentRequired &&
    !publicDemoActive &&
    effectiveConsent === null &&
    aiConsent.isError;
  const canUseAiSuggestion = publicDemoActive || hasAiDataConsent;

  const consentScope = publicDemoActive
    ? "public-demo"
    : !consentRequired
      ? "self-host"
      : (effectiveConsent?.decidedAt ?? "consented");

  const adviceQueryKey = useMemo(
    () =>
      ["v2-home-today-advice", locale, deviceTimezone, consentScope] as const,
    [locale, deviceTimezone, consentScope],
  );

  const adviceRefetchInterval = useMemo(
    () => createTodaySuggestionRefetchInterval(),
    [locale, deviceTimezone, publicDemoActive, consentScope],
  );

  const serverV3 = asV3Response(serverTodayAdvice);
  const seededDemoInitialData =
    publicDemoActive && serverV3 ? serverV3 : undefined;

  const adviceQuery = useQuery({
    queryKey: adviceQueryKey,
    queryFn: async ({ signal }) =>
      getAiTodaySuggestion(
        locale,
        deviceTimezone ?? undefined,
        !publicDemoActive && hasAiDataConsent
          ? await readAuthorizedWeatherLocation()
          : null,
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
    staleTime: (query) =>
      query.state.data?.refreshState === "IDLE" ? 5 * 60_000 : 0,
    refetchInterval: adviceRefetchInterval,
    refetchIntervalInBackground: false,
    refetchOnReconnect: true,
    retry: false,
  });

  const markSuggestionOpened = useCallback(
    (generationToken: string) => {
      const token = generationToken.trim();
      if (!token || publicDemoActive || openingTokensRef.current.has(token)) {
        return;
      }
      openingTokensRef.current.add(token);
      setOptimisticallyOpenedTokens((prev) => {
        if (prev.has(token)) return prev;
        const next = new Set(prev);
        next.add(token);
        return next;
      });
      queryClient.setQueryData<AiTodaySuggestionResponse>(
        adviceQueryKey,
        (current) => {
          if (
            !current?.suggestion ||
            current.suggestion.generationToken !== token
          ) {
            return current;
          }
          if (!current.suggestion.hasUnreadUpdate) return current;
          return {
            ...current,
            suggestion: {
              ...current.suggestion,
              hasUnreadUpdate: false,
            },
          };
        },
      );
      void openTodaySuggestion(token).catch(() => {
        // Idempotent best-effort read marker; next server read reconciles.
      });
    },
    [adviceQueryKey, publicDemoActive, queryClient],
  );

  const verifiedResponse =
    adviceQuery.data && !adviceQuery.isPlaceholderData
      ? adviceQuery.data
      : null;

  const isAuthError =
    adviceQuery.error instanceof ApiFetchError &&
    (adviceQuery.error.status === 401 || adviceQuery.error.status === 403);

  // Preserve valid SSR SWR suggestion on non-401/403 transient client failures
  // so users never lose an existing AI insight during a brief network hiccup.
  const effectiveResponse: AiTodaySuggestionResponse | null =
    isConsentDeclined || isConsentError
      ? null
      : (verifiedResponse ?? (!isAuthError ? serverV3 : null));

  const accessState: TodaySuggestionAccessState = isConsentDeclined
    ? "AI_DISABLED"
    : (effectiveResponse?.accessState ?? "ENABLED");

  const rawSuggestion: TodaySuggestionPayloadV3 | null =
    accessState === "ENABLED" ? (effectiveResponse?.suggestion ?? null) : null;

  const suggestion: TodaySuggestionPayloadV3 | null = rawSuggestion
    ? optimisticallyOpenedTokens.has(rawSuggestion.generationToken) &&
      rawSuggestion.hasUnreadUpdate
      ? { ...rawSuggestion, hasUnreadUpdate: false }
      : rawSuggestion
    : null;

  const hasSuggestion = Boolean(suggestion?.summary?.trim());

  const isClientFetchingOrPending =
    canUseAiSuggestion &&
    (adviceQuery.isFetching ||
      (deviceTimezone !== null &&
        !verifiedResponse &&
        adviceQuery.isPending &&
        !adviceQuery.isError));

  const refreshState: TodaySuggestionRefreshState =
    accessState !== "ENABLED"
      ? "IDLE"
      : !hasSuggestion && isClientFetchingOrPending
        ? "GENERATING"
        : adviceQuery.isError
          ? "ERROR"
          : (effectiveResponse?.refreshState ?? "IDLE");

  let status: HomeTodayAdviceStatus;
  if (accessState === "AI_DISABLED") {
    status = "consent_required";
  } else if (accessState === "AI_NOT_CONFIGURED") {
    status = "ai_not_configured";
  } else if (accessState === "ACCESS_DENIED") {
    status = "access_denied";
  } else if (isConsentError) {
    status = "error";
  } else if (hasSuggestion) {
    // SWR: whenever a valid AI suggestion exists, keep showing it cleanly even
    // while `refreshState` is SYNCING, GENERATING, or ERROR.
    status = "ready";
  } else if (isConsentPending || (canUseAiSuggestion && deviceTimezone === null)) {
    // Cold-cache SSR waiting on consent or device timezone hydration renders a
    // skeleton instead of flashing an error card.
    status = "loading";
  } else if (refreshState === "SYNCING") {
    status = "syncing";
  } else if (refreshState === "GENERATING" || isClientFetchingOrPending) {
    status = "generating";
  } else {
    status = "error";
  }

  const isVerified = Boolean(verifiedResponse && status === "ready");

  return {
    status,
    accessState,
    refreshState,
    suggestion,
    retryAfter: effectiveResponse?.retryAfter ?? null,
    isLoading: status === "loading",
    isError: status === "error",
    isConsentRequired: status === "consent_required",
    isAiNotConfigured: status === "ai_not_configured",
    isAccessDenied: status === "access_denied",
    isVerified,
    hasAiDataConsent,
    resolvedAdvice: effectiveResponse,
    todayAdvice: adviceQuery.data,
    markSuggestionOpened,
    refetch: adviceQuery.refetch,
  };
}
