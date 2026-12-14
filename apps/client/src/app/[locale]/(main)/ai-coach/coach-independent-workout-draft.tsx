"use client";

import dynamic from "next/dynamic";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  fetchIndependentWorkoutDraft,
  type IndependentWorkoutDraft,
} from "@/api/plans";
import { parseWorkoutDefinition } from "@/api/workout";
import { WorkoutRenderer } from "@/components/workout/WorkoutRenderer";
import { LoadErrorState } from "@/components/ui/load-error-state";

const CalendarWorkoutPreviewDetails = dynamic(
  () =>
    import("../calendar/components/CalendarWorkoutPreviewDetails").then(
      (mod) => mod.CalendarWorkoutPreviewDetails,
    ),
  { ssr: false },
);

function useDraft(id: string) {
  return useQuery({
    queryKey: ["independent-workout-draft", id],
    queryFn: () => fetchIndependentWorkoutDraft(id),
    retry: false,
    meta: { errorSurface: "inline" },
  });
}

export function DraftWorkoutPreview({
  workout,
}: {
  workout: IndependentWorkoutDraft["workout"];
}) {
  const t = useTranslations("ViewWorkoutDialog");
  const structure =
    workout.definition?.source === "STRUCTURE"
      ? workout.definition.structure
      : undefined;
  const parsed = useQuery({
    queryKey: [
      "independent-draft-definition",
      workout.definition,
      workout.text,
    ],
    queryFn: () =>
      parseWorkoutDefinition(
        workout.definition ?? {
          kind: "ENDURANCE",
          version: 1,
          source: "TEXT",
          text: workout.text || "",
        },
      ),
    enabled: !structure,
    retry: false,
    meta: { errorSurface: "inline" },
  });
  if (!structure && parsed.isError)
    return (
      <LoadErrorState
        compact
        retrying={parsed.isFetching}
        onRetry={() => void parsed.refetch({ cancelRefetch: false })}
      />
    );
  if (!structure && !parsed.data)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t("loading")}
      </p>
    );
  return (
    <WorkoutRenderer
      density="DETAIL"
      workout={{
        sportType: workout.sportType,
        text: parsed.data?.text ?? workout.text ?? "",
        structure: structure ?? parsed.data?.structure,
        summary: parsed.data?.summary,
      }}
    />
  );
}

export function CoachIndependentWorkoutDraftPanel({
  id,
  onClose,
}: {
  id: string;
  onClose: () => void;
}) {
  const query = useDraft(id);
  if (query.data?.calendarWorkout)
    return (
      <CalendarWorkoutPreviewDetails
        workout={query.data.calendarWorkout}
        onClose={onClose}
      />
    );
  return query.isError ? (
    <LoadErrorState
      compact
      retrying={query.isFetching}
      onRetry={() => void query.refetch()}
    />
  ) : null;
}
