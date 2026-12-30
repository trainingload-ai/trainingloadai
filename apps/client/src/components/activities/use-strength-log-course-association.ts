"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  getIndependentWorkoutDetail,
  getPlanWorkoutDetail,
  getScheduledWorkouts,
  type PlanWorkout,
} from "@/api/plans";
import type { StrengthWorkoutIrV1 } from "@shared/strength-workout-ir";

export type PlannedStrengthLogSource = {
  planId?: string | null;
  workoutId: string;
  name?: string | null;
  notes?: string | null;
  scheduledDate?: string | null;
  structure?: StrengthWorkoutIrV1 | null;
  durationSeconds?: number | null;
  status?: PlanWorkout["status"];
  calendarTodayYmd?: string | null;
};

export function strengthLogCourse(
  workout: PlanWorkout,
): PlannedStrengthLogSource {
  return {
    planId: workout.planId,
    workoutId: workout.id,
    name: workout.name,
    notes: workout.notes,
    scheduledDate: workout.scheduledDate,
    structure:
      workout.structure?.kind === "STRENGTH" ? workout.structure : null,
    durationSeconds: workout.summary?.durationSeconds,
    status: workout.status,
    calendarTodayYmd: workout.calendarTodayYmd,
  };
}

type AssociationState = {
  course: PlannedStrengthLogSource | null;
  candidates: PlannedStrengthLogSource[];
  phase: "loading" | "ready" | "error";
  choosing: boolean;
  declined: boolean;
};

export function useStrengthLogCourseAssociation({
  open,
  date,
  initial,
  onLinked,
  onUnlinked,
}: {
  open: boolean;
  date: string;
  initial?: PlannedStrengthLogSource | null;
  onLinked: (source: PlannedStrengthLogSource) => void;
  onUnlinked: () => void;
}) {
  const [state, setState] = useState<AssociationState>({
    course: initial ?? null,
    candidates: [],
    phase: initial?.structure ? "ready" : "loading",
    choosing: false,
    declined: false,
  });
  const [refresh, setRefresh] = useState(0);
  const generation = useRef(0);
  const declinedDate = useRef<string | null>(null);
  const currentCourse = useRef(initial ?? null);
  const latest = useRef({ open, date, initial, onLinked, onUnlinked });
  latest.current = { open, date, initial, onLinked, onUnlinked };
  const initialId = initial?.workoutId;
  const currentRequest = useCallback(
    (request: number, expectedDate: string) =>
      generation.current === request &&
      latest.current.open &&
      latest.current.date === expectedDate,
    [],
  );

  const select = useCallback(
    async (source: PlannedStrengthLogSource) => {
      const request = ++generation.current;
      const expectedDate = latest.current.date;
      declinedDate.current = null;
      setState((previous) => ({
        ...previous,
        phase: "loading",
        declined: false,
        choosing: false,
      }));
      try {
        let resolved = source;
        if (!source.structure) {
          const workout = source.planId
            ? await getPlanWorkoutDetail(source.planId, source.workoutId, {
                suppressErrorToast: true,
              })
            : await getIndependentWorkoutDetail(source.workoutId, {
                suppressErrorToast: true,
              });
          if (!workout || workout.structure?.kind !== "STRENGTH")
            throw new Error("Strength course details are unavailable");
          resolved = strengthLogCourse(workout);
        }
        if (!currentRequest(request, expectedDate)) return;
        currentCourse.current = resolved;
        setState((previous) => ({
          ...previous,
          course: resolved,
          phase: "ready",
          choosing: false,
          declined: false,
        }));
        latest.current.onLinked(resolved);
      } catch {
        if (currentRequest(request, expectedDate))
          setState((previous) => ({ ...previous, phase: "error" }));
      }
    },
    [currentRequest],
  );

  useEffect(() => {
    ++generation.current;
    declinedDate.current = null;
    currentCourse.current = latest.current.initial ?? null;
    setState({
      course: currentCourse.current,
      candidates: [],
      phase: currentCourse.current?.structure ? "ready" : "loading",
      choosing: false,
      declined: false,
    });
  }, [open, initialId]);

  useEffect(() => {
    if (!open) return;
    const request = ++generation.current;
    if (currentCourse.current) {
      if (!currentCourse.current.structure) void select(currentCourse.current);
      return () => {
        ++generation.current;
      };
    }
    const declined = declinedDate.current === date;
    setState((previous) => ({ ...previous, phase: "loading", declined }));
    void getScheduledWorkouts(date, date, { suppressErrorToast: true })
      .then((result) => {
        if (!currentRequest(request, date)) return;
        const candidates = [
          ...(result?.inPlan ?? []),
          ...(result?.independent ?? []),
        ]
          .filter(
            (workout) =>
              // scheduledDate is a calendar DATE, not an instant to convert.
              workout.scheduledDate?.slice(0, 10) === date &&
              workout.structureKind === "STRENGTH" &&
              (workout.status === "PLANNED" ||
                workout.status === "IN_PROGRESS") &&
              !workout.links?.some(
                (link) => link.role === "PRIMARY" && !link.unlinkedAt,
              ),
          )
          .map(strengthLogCourse);
        const declined = declinedDate.current === date;
        setState((previous) => ({
          ...previous,
          candidates,
          phase: "ready",
          declined,
        }));
        if (!declined && candidates.length === 1) void select(candidates[0]);
      })
      .catch(() => {
        if (currentRequest(request, date))
          setState((previous) => ({ ...previous, phase: "error" }));
      });
    return () => {
      ++generation.current;
    };
  }, [open, date, initialId, refresh, currentRequest, select]);

  const skip = () => {
    ++generation.current;
    declinedDate.current = date;
    currentCourse.current = null;
    setState((previous) => ({
      ...previous,
      course: null,
      phase: "ready",
      declined: true,
      choosing: false,
    }));
    latest.current.onUnlinked();
    setRefresh((value) => value + 1);
  };
  return {
    ...state,
    busy: state.phase === "loading" && !state.declined,
    blocked: !state.declined && state.phase !== "ready",
    ready: state.phase === "ready" || state.declined,
    select,
    skip,
    retry: () => setRefresh((value) => value + 1),
    showChoices: () => {
      declinedDate.current = date;
      setState((previous) => ({
        ...previous,
        declined: true,
        choosing: true,
        phase: previous.phase === "error" ? "loading" : previous.phase,
      }));
      if (state.phase === "error") setRefresh((value) => value + 1);
    },
    hideChoices: () => {
      declinedDate.current = date;
      setState((previous) => ({
        ...previous,
        declined: true,
        choosing: false,
      }));
    },
  };
}
