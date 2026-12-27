import { useEffect, useRef } from "react";
import {
  errorHttpStatus,
  shouldRetryTransientQuery,
} from "@shared/runtime-reliability";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "@/lib/api";
import { track } from "@/lib/analytics";
import {
  isAiDataConsentRequired,
  type RuntimeCapabilitySnapshot,
} from "@/api/runtime-capabilities-shared";
import { subscribeToAiDataConsentRequired } from "@/lib/ai-data-consent-events";
import { queryKeys } from "@/lib/query-keys";

export type AiDataConsentState =
  | "UNAVAILABLE"
  | "UNDECIDED"
  | "GRANTED"
  | "DECLINED"
  | "RECONSENT_REQUIRED";

export type AiDataConsentStatus = {
  state: AiDataConsentState;
  granted: boolean;
  promptRequired: boolean;
  required: boolean;
  version: string;
  provider:
    | "openai"
    | "openrouter"
    | "aliyun"
    | "deepseek"
    | "gemini"
    | "xai"
    | "ollama"
    | "custom-openai-compatible"
    | null;
  recipient: string;
  decidedAt: string | null;
};

export type AiDataConsentSource =
  | "ONBOARDING"
  | "HOME_REMINDER"
  | "COACH"
  | "ACCOUNT_SETTINGS"
  | "REVIEW_AUTOMATION";

let consentMutationGeneration = 0;

export function fetchAiDataConsentStatus(signal?: AbortSignal) {
  return apiFetch<AiDataConsentStatus>("/ai/data-consent", { signal });
}

export function useAiDataConsent(options?: {
  enabled?: boolean;
  initialData?: AiDataConsentStatus | null;
  staleTime?: number;
}) {
  const queryClient = useQueryClient();
  const initialDataUpdatedAtRef = useRef<number | undefined>(undefined);
  const hasCachedConsent =
    queryClient.getQueryData<AiDataConsentStatus>(queryKeys.ai.dataConsent()) !==
    undefined;
  const hasInitialData =
    !hasCachedConsent &&
    options?.initialData !== undefined &&
    options?.initialData !== null;
  if (hasInitialData && initialDataUpdatedAtRef.current === undefined) {
    initialDataUpdatedAtRef.current = Date.now();
  }
  const query = useQuery({
    queryKey: queryKeys.ai.dataConsent(),
    queryFn: async ({ signal }) => {
      const generationBeforeFetch = consentMutationGeneration;
      const fetched = await fetchAiDataConsentStatus(signal);
      if (generationBeforeFetch !== consentMutationGeneration) {
        const latest = queryClient.getQueryData<AiDataConsentStatus>(
          queryKeys.ai.dataConsent(),
        );
        if (latest !== undefined) return latest;
      }
      return fetched;
    },
    enabled: options?.enabled ?? true,
    initialData: hasInitialData ? options.initialData! : undefined,
    initialDataUpdatedAt: hasInitialData
      ? initialDataUpdatedAtRef.current
      : undefined,
    // Every activity preview shares this status; decisions and consent-required events update it immediately.
    staleTime: options?.staleTime ?? 60_000,
    gcTime: 5 * 60_000,
    refetchOnMount: true,
    retry: (failureCount, error) =>
      errorHttpStatus(error) !== 429 &&
      shouldRetryTransientQuery(failureCount, error),
  });

  useEffect(
    () =>
      subscribeToAiDataConsentRequired(() => {
        if (
          !isAiDataConsentRequired(
            queryClient.getQueryData<RuntimeCapabilitySnapshot>([
              "runtime-capabilities",
            ]),
          )
        ) {
          return;
        }
        queryClient.setQueryData<AiDataConsentStatus>(
          queryKeys.ai.dataConsent(),
          (current) =>
            current
              ? {
                  ...current,
                  state: "RECONSENT_REQUIRED",
                  granted: false,
                  promptRequired: true,
                  required: true,
                }
              : current,
        );
        void queryClient.invalidateQueries({
          queryKey: queryKeys.ai.dataConsent(),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.home.v2(),
        });
      }),
    [queryClient],
  );

  return query;
}

export async function updateAiDataConsent(input: {
  granted: boolean;
  source: AiDataConsentSource;
  locale?: string;
}) {
  return (await apiFetch<AiDataConsentStatus>("/ai/data-consent", {
    method: "POST",
    body: JSON.stringify(input),
  }))!;
}

export function useUpdateAiDataConsent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateAiDataConsent,
    onMutate: async () => {
      consentMutationGeneration += 1;
      await Promise.all([
        queryClient.cancelQueries(
          { queryKey: queryKeys.ai.dataConsent() },
          { revert: false },
        ),
        queryClient.cancelQueries({ queryKey: queryKeys.home.v2() }),
        queryClient.cancelQueries({ queryKey: ["v2-home-today-advice"] }),
      ]);
    },
    onSuccess: async (status, variables) => {
      consentMutationGeneration += 1;
      queryClient.setQueryData(queryKeys.ai.dataConsent(), status);
      await queryClient.cancelQueries({ queryKey: queryKeys.home.v2() });
      queryClient.setQueriesData<Record<string, unknown>>(
        { queryKey: queryKeys.home.v2() },
        (previous) => {
          if (!previous || typeof previous !== "object") return previous;
          return {
            ...previous,
            aiDataConsent: status,
            ...(status?.granted ? {} : { aiTodaySuggestion: null }),
          };
        },
      );
      void queryClient.invalidateQueries({
        queryKey: queryKeys.home.v2(),
      });
      void queryClient.invalidateQueries({
        queryKey: ["v2-home-today-advice"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["athlete-memory", "preference"],
      });
      track("ai_consent_decided", {
        granted: variables.granted,
        source: variables.source,
        version: status?.version,
        provider: status?.provider,
      });
    },
  });
}
