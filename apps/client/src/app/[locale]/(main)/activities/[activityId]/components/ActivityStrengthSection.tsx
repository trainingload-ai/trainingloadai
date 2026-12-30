"use client";

import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CheckmarkCircle02Icon,
  DashedLineCircleIcon,
  Loading03Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { STRENGTH_SPORT_ICON } from "@/components/icons/sport-icon";
import { useTranslations } from "next-intl";
import type { Activity } from "@/api/activities";
import { fetchActivityStrength } from "@/api/activity";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { queryKeys } from "@/lib/query-keys";
import { ActivityStrengthFusionBadge } from "./ActivityStrengthFusionBadge";
import { StrengthExerciseThumbnail } from "@/components/strength-library/strength-exercise-thumbnail";
import {
  StrengthExercisePreviewDialog,
  type StrengthExercisePreviewTarget,
} from "@/components/strength-library/strength-exercise-preview-dialog";
import { useLocalizedStrengthExerciseName } from "@/hooks/use-strength-exercise-locale-dict";
import type {
  ActivityStrengthExerciseV1,
  ActivityStrengthResponse,
  ActivityStrengthSetV1,
} from "../../../../../../../../../packages/shared/strength-activity";
import type {
  StrengthLoadV1,
  StrengthSetGroupIrV1,
} from "../../../../../../../../../packages/shared/strength-workout-ir";

type Props = {
  activity: Activity;
  showPlanned?: boolean;
  presentation?: "page" | "embedded";
  readOnly?: boolean;
};

type StrengthTranslator = (
  key: string,
  values?: Record<string, string | number>,
) => string;

const formatLoad = (load: StrengthLoadV1, t: StrengthTranslator) => {
  if (load.kind === "OPEN") return t("load.open");
  if (load.kind === "BODYWEIGHT") return t("load.bodyweight");
  if (load.kind === "PERCENT_1RM") return `${load.value}% 1RM`;
  if (load.kind === "ABSOLUTE")
    return `${load.value}${load.unit.toLowerCase()}`;
  return load.direction === "ASSISTED"
    ? t("load.assisted", { value: load.value, unit: load.unit.toLowerCase() })
    : `+${load.value}${load.unit.toLowerCase()}`;
};

const formatPrescription = (group?: StrengthSetGroupIrV1) => {
  if (!group) return null;
  if (group.prescription.kind === "TIME") {
    return `${group.prescription.durationSeconds}s`;
  }
  const { repsMin, repsMax, amrap } = group.prescription;
  const reps = repsMin === repsMax ? String(repsMin) : `${repsMin}-${repsMax}`;
  return amrap ? `${reps}+` : reps;
};

function materializePlanned(
  response: ActivityStrengthResponse,
): ActivityStrengthExerciseV1[] {
  if (!response.planned) return [];
  return response.planned.structure.exercises.map((exercise) => {
    let setIndex = 0;
    return {
      exerciseCode: exercise.exerciseCode,
      name: exercise.name,
      equipmentCode: exercise.equipmentCode,
      notes: exercise.notes,
      sets: exercise.setGroups.flatMap((group) =>
        Array.from({ length: group.setCount }, () => ({
          plannedSetGroupId: group.id,
          setIndex: setIndex++,
          setType: group.setType,
          load: group.load,
          source: "APP" as const,
          completedAt: null,
        })),
      ),
    };
  });
}

function findPlannedGroup(
  response: ActivityStrengthResponse,
  set: ActivityStrengthSetV1,
) {
  if (!set.plannedSetGroupId || !response.planned) return undefined;
  return response.planned.structure.exercises
    .flatMap((exercise) => exercise.setGroups)
    .find((group) => group.id === set.plannedSetGroupId);
}

function SetRow({
  response,
  set,
  showPlanned,
  embedded,
}: {
  showPlanned: boolean;
  embedded: boolean;
  response: ActivityStrengthResponse;
  set: ActivityStrengthSetV1;
}) {
  const t = useTranslations("ActivityDetail.strength");
  const planned = showPlanned ? findPlannedGroup(response, set) : undefined;
  const hasActual =
    set.completedAt != null ||
    set.completedReps != null ||
    set.completedDurationSeconds != null ||
    set.actualRpe != null;
  const actualAmounts = [
    set.completedReps != null ? t("reps", { count: set.completedReps }) : null,
    set.completedDurationSeconds != null
      ? t("seconds", { seconds: set.completedDurationSeconds })
      : null,
  ].filter((value): value is string => Boolean(value));

  return (
    <div className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-2 rounded-control px-2 py-2 text-mobile-caption tabular-nums transition-colors hover:bg-muted/60 pc:text-caption">
      <span className="tabular-nums text-muted-foreground">
        #{set.setIndex + 1}
      </span>
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
          {showPlanned
            ? (formatPrescription(planned) ?? t("openSet"))
            : actualAmounts.join(" · ") || t("notRecorded")}
          <span className="font-normal text-muted-foreground">
            {formatLoad(planned?.load ?? set.load, t)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
          {showPlanned ? (
            <span>
              {t("actual", {
                value:
                  actualAmounts.length > 0
                    ? actualAmounts.join(" · ")
                    : t("notRecorded"),
              })}
            </span>
          ) : null}
          {hasActual && planned ? <span>{formatLoad(set.load, t)}</span> : null}
          {set.restAfterSeconds != null ? (
            <span>{t("restDuration", { seconds: set.restAfterSeconds })}</span>
          ) : null}
          {set.actualRpe != null ? (
            <span>{t("rpe", { value: set.actualRpe })}</span>
          ) : null}
          {hasActual && !embedded ? <span>{set.source}</span> : null}
        </div>
      </div>
      {set.completedAt ? (
        <HugeIcon
          icon={CheckmarkCircle02Icon}
          className="h-4 w-4 text-success"
          aria-label={t("completed")}
        />
      ) : (
        <HugeIcon
          icon={DashedLineCircleIcon}
          className="h-4 w-4 text-muted-foreground"
          aria-label={t("notCompleted")}
        />
      )}
    </div>
  );
}

export function ActivityStrengthSection({
  activity,
  showPlanned = true,
  presentation = "page",
  readOnly = false,
}: Props) {
  const embedded = presentation === "embedded";
  const t = useTranslations("ActivityDetail.strength");
  const localizeExerciseName = useLocalizedStrengthExerciseName();
  const [previewExercise, setPreviewExercise] =
    useState<StrengthExercisePreviewTarget | null>(null);
  const previewTriggerRef = useRef<HTMLButtonElement | null>(null);
  const hashId = activity.hashId ?? "";
  const sportCode =
    activity.subSportType ?? activity.sportDefinitionCode ?? activity.sportType;
  const isStrength =
    sportCode === "STRENGTH_TRAINING" || sportCode === "STRENGTH";
  const query = useQuery({
    queryKey: queryKeys.activity.strength(hashId),
    queryFn: () => fetchActivityStrength(hashId),
    enabled: Boolean(hashId && isStrength),
  });
  const response = query.data;

  if (!isStrength || !hashId) return null;
  if (query.isLoading) {
    return (
      <Card className={embedded ? "rounded-none bg-transparent shadow-none" : undefined}>
        <CardContent className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
          <HugeIcon icon={Loading03Icon} className="h-4 w-4 animate-spin" />
          {t("loading")}
        </CardContent>
      </Card>
    );
  }
  if (!response) return null;
  const displayExercises =
    response.exercises.length > 0
      ? response.exercises
      : showPlanned
        ? materializePlanned(response)
        : [];
  const displayedSetCount = displayExercises.reduce(
    (count, exercise) => count + exercise.sets.length,
    0,
  );
  const recordedActiveSeconds = displayExercises.reduce(
    (total, exercise) =>
      total +
      exercise.sets.reduce(
        (sum, set) => sum + Number(set.completedDurationSeconds ?? 0),
        0,
      ),
    0,
  );
  const recordedRestSeconds = displayExercises.reduce(
    (total, exercise) =>
      total +
      exercise.sets.reduce(
        (sum, set) => sum + Number(set.restAfterSeconds ?? 0),
        0,
      ),
    0,
  );

  return (
    <Card className={embedded ? "rounded-none bg-transparent shadow-none" : undefined}>
      {!embedded ? <CardHeader className="flex-row items-center justify-between p-4 pb-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-subheading">
            <HugeIcon icon={STRENGTH_SPORT_ICON} className="h-4 w-4 text-warning/80" />
            {t("title")}
          </CardTitle>
          <p className="mt-1 text-mobile-caption tabular-nums pc:text-caption text-muted-foreground">
            {response.detailsAvailability === "UNKNOWN"
              ? "—"
              : t("summary", {
                  completed: response.summary.completedSetCount,
                  total: response.summary.setCount || displayedSetCount,
                  reps: response.summary.completedReps,
                })}
          </p>
          {recordedActiveSeconds > 0 || recordedRestSeconds > 0 ? (
            <p className="mt-1 text-mobile-caption tabular-nums pc:text-caption text-muted-foreground">
              {t("activeDuration", { seconds: recordedActiveSeconds })}
              {recordedRestSeconds > 0
                ? ` · ${t("restDuration", { seconds: recordedRestSeconds })}`
                : ""}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {activity.strengthFusion ? (
            <ActivityStrengthFusionBadge
              activity={activity}
              strengthSummary={response.summary}
              readOnly={readOnly}
            />
          ) : null}
          <Badge variant="secondary">{t("readOnly")}</Badge>
        </div>
      </CardHeader> : null}
      <CardContent className={embedded ? "flex flex-col gap-3 p-0" : "space-y-3 px-5 pb-5 pt-0"}>
        {showPlanned && response.planned ? (
          <div className="flex flex-wrap gap-2 text-mobile-caption pc:text-caption">
            <Badge variant="outline">
              {t("plan", { count: response.planned.summary.workingSetCount })}
            </Badge>
            {response.planned.summary.plannedSessionRpe != null ? (
              <Badge variant="outline">
                {t("sessionRpe", {
                  value: response.planned.summary.plannedSessionRpe,
                })}
              </Badge>
            ) : null}
          </div>
        ) : null}
        {displayExercises.length === 0 ? (
          <p className="rounded-control bg-surface p-4 text-center text-mobile-caption pc:text-caption text-muted-foreground">
            {showPlanned && response.planned ? t("emptyPlanned") : t("empty")}
          </p>
        ) : (
          displayExercises.map((exercise) => {
            const exerciseName =
              exercise.name === "Unrecognized exercise"
                ? t("unrecognizedExercise")
                : localizeExerciseName(exercise);
            return (
              <div
                key={exercise.id ?? exercise.name}
                className={embedded ? "rounded-control bg-surface px-3 py-1" : "rounded-control bg-surface px-4 py-2"}
              >
                <div className="flex items-center justify-between gap-2 px-2 py-2">
                  <button
                    type="button"
                    onClick={(event) => {
                      previewTriggerRef.current = event.currentTarget;
                      setPreviewExercise({
                        exerciseCode: exercise.exerciseCode,
                        name: exerciseName,
                        equipmentCode: exercise.equipmentCode,
                      });
                    }}
                    className="group/preview flex min-w-0 cursor-pointer items-center gap-2 rounded-control text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <StrengthExerciseThumbnail
                      exercise={exercise}
                      onSurface
                      className="size-8"
                    />
                    <span className="truncate text-body font-semibold text-foreground underline-offset-2 group-hover/preview:underline">
                      {exerciseName}
                    </span>
                  </button>
                  <span className="shrink-0 text-mobile-caption tabular-nums pc:text-caption text-muted-foreground">
                    {exercise.sets.filter((set) => set.completedAt).length}/
                    {exercise.sets.length}
                  </span>
                </div>
                {exercise.sets.map((set) => (
                  <SetRow
                    key={set.id ?? set.setIndex}
                    response={response}
                    set={set}
                    showPlanned={showPlanned}
                    embedded={embedded}
                  />
                ))}
              </div>
            );
          })
        )}
        {!embedded && (response.summary.volumeLoadKg > 0 ||
        response.summary.volumeLoadLb > 0) ? (
          <p className="text-right text-mobile-caption tabular-nums pc:text-caption text-muted-foreground">
            {t("completedVolume", {
              value: [
                response.summary.volumeLoadKg > 0
                  ? `${response.summary.volumeLoadKg} kg`
                  : null,
                response.summary.volumeLoadLb > 0
                  ? `${response.summary.volumeLoadLb} lb`
                  : null,
              ]
                .filter(Boolean)
                .join(" · "),
            })}
          </p>
        ) : null}
      </CardContent>
      <StrengthExercisePreviewDialog
        exercise={previewExercise}
        onOpenChange={(open) => {
          if (!open) setPreviewExercise(null);
        }}
        onRestoreFocus={() => {
          if (previewTriggerRef.current?.isConnected) {
            previewTriggerRef.current.focus({ preventScroll: true });
          }
        }}
      />
    </Card>
  );
}
