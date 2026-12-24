"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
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
import type { V2HomeTodayAdvice } from "@/api/v2-home";
import { queryKeys } from "@/lib/query-keys";
import { createTodaySuggestionRefetchInterval } from "@/lib/today-suggestion-refresh";
import { isTodaySuggestionResponseV3 } from "@shared/ai-today-suggestion-contract";

export type HomeTodayAdviceStatus =
  | "loading"
  | "ready"
  | "consent_required"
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
  const [optimisticallyOpenedTokens, setOptimisticallyOpenedTokens] = useState<
    ReadonlySet<string>
  >(() => new Set());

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

  const markSuggestionOpened = useCallback(
    (generationToken: string) => {
      const token = generationToken.trim();
      if (!token || publicDemoActive) return;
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

  const effectiveResponse: AiTodaySuggestionResponse | null =
    isConsentDeclined || isConsentError
      ? null
      : (verifiedResponse ?? (!adviceQuery.isError ? serverV3 : null));

  const accessState: TodaySuggestionAccessState = isConsentDeclined
    ? "AI_DISABLED"
    : (effectiveResponse?.accessState ?? "ENABLED");

  const refreshState: TodaySuggestionRefreshState =
    accessState !== "ENABLED"
      ? "IDLE"
      : adviceQuery.isError
        ? "ERROR"
        : (effectiveResponse?.refreshState ??
          (canUseAiSuggestion && adviceQuery.isPending
            ? "GENERATING"
            : "IDLE"));

  const rawSuggestion: TodaySuggestionPayloadV3 | null =
    accessState === "ENABLED" ? (effectiveResponse?.suggestion ?? null) : null;

  const suggestion: TodaySuggestionPayloadV3 | null = rawSuggestion
    ? optimisticallyOpenedTokens.has(rawSuggestion.generationToken) &&
      rawSuggestion.hasUnreadUpdate
      ? { ...rawSuggestion, hasUnreadUpdate: false }
      : rawSuggestion
    : null;

  const hasSuggestion = Boolean(suggestion?.summary?.trim());

  let status: HomeTodayAdviceStatus;
  if (accessState === "AI_DISABLED") {
    status = "consent_required";
  } else if (accessState === "ACCESS_DENIED") {
    status = "access_denied";
  } else if (isConsentError) {
    status = "error";
  } else if (hasSuggestion) {
    // SWR: whenever a valid AI suggestion exists, keep showing it cleanly even
    // while `refreshState` is SYNCING, GENERATING, or ERROR.
    status = "ready";
  } else if (isConsentPending) {
    status = "loading";
  } else if (refreshState === "SYNCING") {
    status = "syncing";
  } else if (
    refreshState === "GENERATING" ||
    (canUseAiSuggestion && adviceQuery.isPending && !adviceQuery.isError)
  ) {
    status = "generating";
  } else if (adviceQuery.isError || refreshState === "ERROR") {
    status = "error";
  } else if (canUseAiSuggestion && deviceTimezone === null) {
    status = "loading";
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
    isAccessDenied: status === "access_denied",
    isVerified,
    hasAiDataConsent,
    resolvedAdvice: effectiveResponse,
    todayAdvice: adviceQuery.data,
    markSuggestionOpened,
    refetch: adviceQuery.refetch,
  };
}
