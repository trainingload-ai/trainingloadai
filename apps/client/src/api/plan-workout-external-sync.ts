"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";

export type PlanWorkoutExternalSyncProvider =
  | "garmin"
  | "wahoo"
  | "intervals_icu"
  | "suunto"
  | "coros";

export type PlanWorkoutExternalSyncWindowEligibility =
  | "ELIGIBLE"
  | "PAST_DATE"
  | "OUT_OF_WINDOW"
  | "NOT_PLANNED";

export type PlanWorkoutExternalSyncItemStatus =
  | "SYNCED"
  | "DEGRADED"
  | "NOT_SYNCED"
  | "PENDING"
  | "FAILED"
  | "CONFLICT"
  | "UNSUPPORTED"
  | "OUT_OF_WINDOW"
  | "PAST_DATE";

export type PlanWorkoutExternalSyncItem = {
  provider: PlanWorkoutExternalSyncProvider;
  status: PlanWorkoutExternalSyncItemStatus;
  canSync: boolean;
  deliveryQuality?: "LOSSLESS" | "DEGRADED" | null;
  lastSyncedAt?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
};

export type PlanWorkoutExternalSyncStatusResponse = {
  workoutId: string;
  scheduledDate: string | null;
  timezone: string;
  localToday: string;
  windowEndExclusive: string;
  windowEligibility: PlanWorkoutExternalSyncWindowEligibility;
  providers: PlanWorkoutExternalSyncItem[];
};

export type PlanWorkoutExternalSyncTriggerResponse =
  PlanWorkoutExternalSyncStatusResponse & {
    provider: PlanWorkoutExternalSyncProvider;
    item: PlanWorkoutExternalSyncItem | null;
  };

export function planWorkoutExternalSyncQueryKey(workoutId: string) {
  return ["plan-workout-external-sync-status", workoutId] as const;
}

export async function fetchPlanWorkoutExternalSyncStatus(
  workoutId: string,
): Promise<PlanWorkoutExternalSyncStatusResponse> {
  const data = await apiFetch<PlanWorkoutExternalSyncStatusResponse>(
    `/plan-workouts/${encodeURIComponent(workoutId)}/external-sync-status`,
  );
  if (!data) {
    throw new Error("Empty external sync status response");
  }
  return data;
}

export async function triggerPlanWorkoutExternalSync(
  workoutId: string,
  provider: PlanWorkoutExternalSyncProvider,
): Promise<PlanWorkoutExternalSyncTriggerResponse> {
  const data = await apiFetch<PlanWorkoutExternalSyncTriggerResponse>(
    `/plan-workouts/${encodeURIComponent(workoutId)}/external-sync/${encodeURIComponent(provider)}`,
    { method: "POST" },
  );
  if (!data) {
    throw new Error("Empty external sync trigger response");
  }
  return data;
}

export function usePlanWorkoutExternalSyncStatus(
  workoutId?: string | null,
  enabled = true,
) {
  return useQuery<PlanWorkoutExternalSyncStatusResponse>({
    queryKey: planWorkoutExternalSyncQueryKey(workoutId ?? ""),
    enabled: Boolean(enabled && workoutId),
    staleTime: 30_000,
    retry: false,
    refetchInterval: (query) => {
      const providers = query.state.data?.providers;
      return providers?.some((item) => item.status === "PENDING") ? 2500 : false;
    },
    queryFn: () => fetchPlanWorkoutExternalSyncStatus(workoutId!),
  });
}

export function useTriggerPlanWorkoutExternalSync(workoutId: string) {
  const queryClient = useQueryClient();
  return useMutation<
    PlanWorkoutExternalSyncTriggerResponse,
    Error,
    PlanWorkoutExternalSyncProvider
  >({
    mutationFn: (provider) =>
      triggerPlanWorkoutExternalSync(workoutId, provider),
    onSuccess: (data) => {
      queryClient.setQueryData(
        planWorkoutExternalSyncQueryKey(workoutId),
        data,
      );
    },
  });
}
