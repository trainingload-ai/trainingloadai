import type {
  StrengthLoadV1,
  StrengthSetType,
  StrengthWorkoutIrV1,
} from "./strength-workout-ir";
import type { StrengthWorkoutSummary } from "./workout-summary";

export type StrengthActualSetSource = "APP" | "FIT" | "EXTERNAL" | "MANUAL";

export type ActivityStrengthSetV1 = {
  id?: string;
  plannedSetGroupId?: string;
  setIndex: number;
  sourceSequenceIndex?: number;
  setType: StrengthSetType;
  completedReps?: number;
  completedDurationSeconds?: number;
  startedAt?: string | null;
  restAfterSeconds?: number;
  load: StrengthLoadV1;
  actualRpe?: number;
  actualRir?: number;
  completedAt?: string | null;
  source: StrengthActualSetSource;
};

export type ActivityStrengthExerciseV1 = {
  id?: string;
  exerciseCode?: string;
  name: string;
  equipmentCode?: string;
  supersetKey?: string;
  notes?: string;
  sets: ActivityStrengthSetV1[];
};

export type ActivityStrengthFusionSummary = {
  fusionId: string;
  physiologyProvider: string;
  strengthProvider: string;
  canUnmerge: boolean;
  physiologyStartedAt?: string | null;
  physiologyDurationSeconds?: number | null;
  strengthStartedAt?: string | null;
  strengthDurationSeconds?: number | null;
  strengthExerciseCount?: number | null;
  strengthSetCount?: number | null;
  strengthVolumeLoadKg?: number | null;
  strengthVolumeLoadLb?: number | null;
};

export type ActivityStrengthActualSummary = {
  kind: "STRENGTH_ACTUAL";
  exerciseCount: number;
  setCount: number;
  completedSetCount: number;
  workingSetCount: number;
  completedReps: number;
  timedSetSeconds: number;
  volumeLoadKg: number;
  volumeLoadLb: number;
};

export type ActivityStrengthResponse = {
  activityId: number;
  activityHashId: string;
  exercises: ActivityStrengthExerciseV1[];
  summary: ActivityStrengthActualSummary;
  /** Counts describe recorded rows; absent provider details do not establish zero sets. */
  detailsAvailability?: "RECORDED" | "UNKNOWN";
  planned: {
    workoutId: string;
    structure: StrengthWorkoutIrV1;
    summary: StrengthWorkoutSummary;
  } | null;
};

/** The offline session and its uploaded activity must share one owner-scoped identity. */
export async function strengthActivitySessionHashId(
  userId: string,
  clientSessionId: string,
  sha256: (value: string) => string | Promise<string>,
): Promise<string> {
  return `strength_${(await sha256(`${userId}:${clientSessionId}`)).toLowerCase()}`;
}
