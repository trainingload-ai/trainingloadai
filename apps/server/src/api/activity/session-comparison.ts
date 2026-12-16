import type { Prisma } from '@prisma/client';
import { readyActivityWhere } from '@/utils/activity-ready-where';
type Step = {
  id: string;
  parentId: string | null;
  stepType: string;
  intensity: string | null;
  durationType: string;
  durationValue: number | null;
  durationUnit: string | null;
  targetType: string | null;
  targetValueLow: number | null;
  targetValueHigh: number | null;
  targetUnit: string | null;
  targetZoneIndex: number | null;
};
type Session = {
  hashId: string;
  sportType: string | null;
  laps: {
    index: number | null;
    distance: number | null;
    timerTime: number | null;
    elapsedTime?: number | null;
  }[];
  steps?: Step[];
};
type Options = {
  alignment: 'lap' | 'step' | 'distance';
  distanceMeters?: number;
  exclusions?: { activityId: string; lapIndex: number }[];
};
function expand(
  steps: Step[],
  parent: string | null = null,
  depth = 0,
): Step[] {
  if (depth > 5) return [];
  const result: Step[] = [];
  for (const step of steps.filter((s) => s.parentId === parent)) {
    if (step.stepType !== 'REPEAT') result.push(step);
    else {
      const count = step.durationValue;
      if (
        step.durationType !== 'REPEAT_COUNT' ||
        !count ||
        !Number.isInteger(count) ||
        count < 1 ||
        count > 100
      )
        return [];
      const child = expand(steps, step.id, depth + 1);
      if (!child.length || count * child.length + result.length > 500)
        return [];
      for (let i = 0; i < count; i++) result.push(...child);
    }
  }
  return result;
}
const round = (n: number) => Math.round(n * 100) / 100;
export function compareSessions(sessions: Session[], options: Options) {
  const { alignment, distanceMeters, exclusions = [] } = options;
  const indices = [
    ...new Set(sessions.flatMap((s) => s.laps.map((l) => l.index))),
  ].sort((a, b) => (a ?? -1) - (b ?? -1));
  const start = indices[0] === 0 ? 0 : 1;
  const steps = sessions.map((s) => expand(s.steps ?? []));
  const bySession = sessions.map(({ laps }) => {
    const map = new Map<number | null, typeof laps>();
    for (const lap of laps) {
      const bucket = map.get(lap.index) ?? [];
      bucket.push(lap);
      map.set(lap.index, bucket);
    }
    return map;
  });
  // A shorter, renumbered sequence cannot be shifted into place by guessing.
  const ambiguous = sessions.some(
    (s) =>
      s.laps.length !== indices.length &&
      s.laps.every((lap, i) => lap.index === start + i),
  );
  const items = indices.map((index) => {
    const targets = steps.map((s) => s[(index ?? -1) - start]);
    let reason: string | null = null;
    const candidates = sessions.flatMap(({ hashId }, i) => {
      const entries = bySession[i].get(index) ?? [];
      if (entries.length > 1 || index == null) reason = 'AMBIGUOUS_INDEX';
      if (!entries.length) reason = 'MISSING_LAP';
      return entries.map((l) => {
        const seconds = l.timerTime ?? l.elapsedTime ?? null;
        return {
          activityId: hashId,
          distanceMeters: l.distance,
          durationSec: seconds,
          paceSecPerKm:
            l.distance && l.distance > 0 && seconds && seconds > 0
              ? round((seconds * 1000) / l.distance)
              : null,
          ...(alignment === 'step' ? { stepId: targets[i]?.id ?? null } : {}),
        };
      });
    });
    const target = targets[0];
    const distance =
      distanceMeters ??
      (alignment === 'step' &&
      target?.durationType === 'DISTANCE' &&
      target.durationUnit === 'METERS'
        ? target.durationValue
        : candidates[0]?.distanceMeters);
    const signature = (s?: Step) =>
      s &&
      JSON.stringify([
        s.stepType,
        s.intensity,
        s.durationType,
        s.durationValue,
        s.durationUnit,
        s.targetType,
        s.targetValueLow,
        s.targetValueHigh,
        s.targetUnit,
        s.targetZoneIndex,
      ]);
    if (
      exclusions.some(
        (e) =>
          e.lapIndex === index &&
          candidates.some((c) => c.activityId === e.activityId),
      )
    )
      reason = 'EXCLUDED';
    else if (!reason) {
      if (ambiguous) reason = 'AMBIGUOUS_SEQUENCE';
      else if (
        !sessions[0].sportType ||
        sessions.some((s) => s.sportType !== sessions[0].sportType)
      )
        reason = 'SPORT_MISMATCH';
      else if (alignment === 'step' && targets.some((t) => !t))
        reason = 'NO_LINKED_STEP';
      else if (
        alignment === 'step' &&
        targets.some((t) => signature(t) !== signature(target))
      )
        reason = 'TARGET_CHANGED';
      else if (
        alignment === 'step' &&
        (target.stepType !== 'WORK' ||
          ['REST', 'RECOVERY', 'WARMUP', 'COOLDOWN'].includes(
            target.intensity ?? '',
          ))
      )
        reason = 'NON_WORK_STEP';
      else if (candidates.some((c) => c.paceSecPerKm === null))
        reason = 'MISSING_METRIC';
      else if (
        distance &&
        candidates.some(
          (c) => Math.abs(c.distanceMeters! - distance) > distance * 0.03,
        )
      )
        reason = 'DISTANCE_MISMATCH';
    }
    return { index, reason, candidates };
  });
  const comparable = items.filter((r) => !r.reason);
  const stability = sessions.map((s, i) => {
    const paces = comparable.map((group) => group.candidates[i].paceSecPerKm!);
    const mean = paces.reduce((n, p) => n + p, 0) / paces.length;
    return {
      activityId: s.hashId,
      meanPaceSecPerKm: paces.length ? round(mean) : null,
      paceStdDev:
        paces.length > 1
          ? round(
              Math.sqrt(
                paces.reduce((n, p) => n + (p - mean) ** 2, 0) / paces.length,
              ),
            )
          : null,
    };
  });
  return {
    items,
    comparableGroups: comparable.length,
    excludedGroups: items.length - comparable.length,
    stability,
  };
}

export async function compareActivities(
  db: Prisma.TransactionClient,
  userId: string,
  input: Options & { activityIds: string[] },
) {
  const rows = await db.activity.findMany({
    where: readyActivityWhere({
      userId,
      hashId: { in: input.activityIds },
      mergedIntoActivityId: null,
    }),
    select: {
      hashId: true,
      sportType: true,
      laps: {
        orderBy: [{ index: 'asc' }, { id: 'asc' }],
        select: {
          index: true,
          distance: true,
          timerTime: true,
          elapsedTime: true,
        },
      },
      ...(input.alignment === 'step'
        ? {
            planWorkoutLinks: {
              where: {
                role: 'PRIMARY',
                unlinkedAt: null,
                planWorkout: { userId },
              },
              take: 2,
              select: {
                planWorkout: {
                  select: {
                    steps: {
                      orderBy: [{ orderIndex: 'asc' }, { id: 'asc' }],
                      select: {
                        id: true,
                        parentId: true,
                        stepType: true,
                        intensity: true,
                        durationType: true,
                        durationValue: true,
                        durationUnit: true,
                        targetType: true,
                        targetUnit: true,
                        targetZoneIndex: true,
                        targetValueLow: true,
                        targetValueHigh: true,
                      },
                    },
                  },
                },
              },
            },
          }
        : {}),
    },
  });
  if (rows.length !== input.activityIds.length) return null;
  return compareSessions(
    input.activityIds.map((id) => {
      const row = rows.find((r) => r.hashId === id)!;
      return {
        ...row,
        steps:
          row.planWorkoutLinks?.length === 1
            ? row.planWorkoutLinks[0].planWorkout.steps
            : undefined,
      };
    }),
    input,
  );
}
