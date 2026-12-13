"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";

export type CalendarDayMarkerType =
  | "REST"
  | "SICK"
  | "INJURED"
  | "VACATION"
  | "AVAILABILITY"
  | "NOTE";

export interface CalendarDayMarker {
  id: string;
  date: string; // YYYY-MM-DD
  type: CalendarDayMarkerType;
  note: string | null;
  source: string;
}

export interface PlanWorkoutComment {
  id: string;
  workoutId: string;
  authorRole: "USER" | "COACH";
  content: string;
  createdAt: string;
}

export const CALENDAR_MARKER_QUERY_KEY = [
  "plans",
  "calendar",
  "day-markers",
] as const;

export function useCalendarDayMarkers(
  start?: string,
  end?: string,
  enabled = true,
) {
  return useQuery<CalendarDayMarker[]>({
    queryKey: [...CALENDAR_MARKER_QUERY_KEY, start ?? "", end ?? ""],
    enabled: enabled && Boolean(start && end),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const qs = new URLSearchParams();
      if (start) qs.set("start", start);
      if (end) qs.set("end", end);
      const res = await apiFetch<{ markers?: CalendarDayMarker[] }>(
        `/plans/calendar/day-markers?${qs.toString()}`,
      );
      return res?.markers ?? [];
    },
  });
}

export function useReplaceCalendarDayMarkersRange() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      previousDates: string[];
      previousType?: CalendarDayMarkerType;
      previousNote?: string | null;
      dates: string[];
      type: CalendarDayMarkerType | null;
      note?: string | null;
    }) => {
      return await apiFetch<{ markers: CalendarDayMarker[]; cleared: number }>(
        "/plans/calendar/day-markers/replace",
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        },
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: CALENDAR_MARKER_QUERY_KEY,
      });
      void queryClient.invalidateQueries({
        queryKey: ["v2-home-today-advice"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["v2-home"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["calendar-working-draft"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["coach-pending-course-changes"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["independent-workout-drafts"],
      });
    },
  });
}

export function useBatchUpsertCalendarDayMarkers() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      dates: string[];
      type: CalendarDayMarkerType | null;
      note?: string | null;
    }) => {
      return await apiFetch<{ markers: CalendarDayMarker[]; cleared: number }>(
        "/plans/calendar/day-markers/batch",
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        },
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: CALENDAR_MARKER_QUERY_KEY,
      });
      void queryClient.invalidateQueries({
        queryKey: ["v2-home-today-advice"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["v2-home"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["calendar-working-draft"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["coach-pending-course-changes"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["independent-workout-drafts"],
      });
    },
  });
}

export function useWorkoutComments(workoutId: string | null | undefined) {
  return useQuery<PlanWorkoutComment[]>({
    queryKey: ["plans", "workout-comments", workoutId ?? ""],
    enabled: Boolean(workoutId),
    staleTime: 30_000,
    queryFn: async () => {
      if (!workoutId) return [];
      const res = await apiFetch<{ comments?: PlanWorkoutComment[] }>(
        `/plans/workouts/${encodeURIComponent(workoutId)}/comments`,
      );
      return res?.comments ?? [];
    },
  });
}

export function useCreateWorkoutComment(workoutId: string | null | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (content: string) => {
      if (!workoutId) throw new Error("Missing workoutId");
      return await apiFetch<{ comment: PlanWorkoutComment }>(
        `/plans/workouts/${encodeURIComponent(workoutId)}/comments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content }),
        },
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["plans", "workout-comments", workoutId ?? ""],
      });
    },
  });
}

export function useDeleteWorkoutComment(workoutId: string | null | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (commentId: string) => {
      if (!workoutId) throw new Error("Missing workoutId");
      return await apiFetch<{ deleted: boolean }>(
        `/plans/workouts/${encodeURIComponent(workoutId)}/comments/${encodeURIComponent(commentId)}`,
        { method: "DELETE" },
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["plans", "workout-comments", workoutId ?? ""],
      });
    },
  });
}
