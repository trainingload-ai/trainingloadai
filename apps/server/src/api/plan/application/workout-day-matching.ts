export type MatchingStrengthExercise = {
  exerciseCode?: string | null;
  name?: string | null;
};
export type MatchingSession = {
  sportType: string | null;
  sportDefinitionCode?: string | null;
  title?: string | null;
  durationSeconds: number | null;
  distanceMeters: number | null;
  strengthExercises?: MatchingStrengthExercise[];
};
export type MatchingActivity = MatchingSession & {
  id: number;
  linkedWorkoutId?: string;
};
export type MatchingWorkout = MatchingSession & { id: string };
export type WorkoutMatchingReview = {
  activityId: number;
  reason: 'AMBIGUOUS' | 'INSUFFICIENT_EVIDENCE' | 'COMPLEX_CANDIDATES';
  candidateWorkoutIds: string[];
};

const MIN_ASSIGNMENT_MARGIN = 0.1;
// A recorded activity may be unplanned. Extra pairs must justify their own evidence.
const UNMATCHED_ACTIVITY_COST = 0.35;
const STRENGTH_DURATION_ERROR_LIMIT = 0.75;
const ENDURANCE_UNSPECIFIED_MIN_ACTIVITY_SECONDS = 600;
const EPSILON = 1e-9;
const positive = (value: number | null) =>
  value != null && Number.isFinite(value) && value > 0;

const GENERIC_WORKOUT_TITLES = new Set([
  'run',
  'running',
  'morning run',
  'afternoon run',
  'evening run',
  'night run',
  'lunch run',
  'ride',
  'cycling',
  'morning ride',
  'afternoon ride',
  'evening ride',
  'bike',
  'bike ride',
  'indoor cycling',
  'swim',
  'swimming',
  'morning swim',
  'pool swim',
  'workout',
  'training',
  'morning workout',
  'evening workout',
  'strength',
  'strength training',
  'weight training',
  '跑步',
  '晨跑',
  '夜跑',
  '骑行',
  '游泳',
  '训练',
  '力量训练',
]);

function normalizeWorkoutMatchTitle(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (normalized.length < 4 || GENERIC_WORKOUT_TITLES.has(normalized)) {
    return null;
  }
  return normalized;
}

function hasExactNonGenericTitleMatch(
  activity: MatchingSession,
  workout: MatchingSession,
): boolean {
  const activityTitle = normalizeWorkoutMatchTitle(activity.title);
  const workoutTitle = normalizeWorkoutMatchTitle(workout.title);
  return Boolean(activityTitle && workoutTitle && activityTitle === workoutTitle);
}

const ENDURANCE_FALLBACK_SPORTS = new Set(['RUN', 'CYCLING', 'SWIM']);

function isEnduranceWorkoutMissingMetrics(workout: MatchingSession): boolean {
  return !positive(workout.durationSeconds) && !positive(workout.distanceMeters);
}

function sport(session: MatchingSession) {
  if (
    session.sportDefinitionCode === 'STRENGTH_TRAINING' ||
    session.sportType === 'STRENGTH'
  ) {
    return 'STRENGTH';
  }
  return session.sportType && session.sportType !== 'UNKNOWN'
    ? session.sportType
    : null;
}

function normalizeStrengthExerciseKey(
  exercise: MatchingStrengthExercise,
): string | null {
  const code = exercise.exerciseCode?.trim().toUpperCase();
  if (code) return `code:${code}`;
  const name = exercise.name?.trim().toLowerCase().replace(/\s+/g, ' ');
  if (name) return `name:${name}`;
  return null;
}

function strengthExerciseOverlap(
  activity: MatchingSession,
  workout: MatchingSession,
): { hasBothLists: boolean; jaccard: number; intersection: number } {
  const activityKeys = new Set(
    (activity.strengthExercises ?? [])
      .map(normalizeStrengthExerciseKey)
      .filter((key): key is string => Boolean(key)),
  );
  const workoutKeys = new Set(
    (workout.strengthExercises ?? [])
      .map(normalizeStrengthExerciseKey)
      .filter((key): key is string => Boolean(key)),
  );
  if (!activityKeys.size || !workoutKeys.size) {
    return { hasBothLists: false, jaccard: 0, intersection: 0 };
  }
  let intersection = 0;
  for (const key of activityKeys) {
    if (workoutKeys.has(key)) intersection += 1;
  }
  const union = activityKeys.size + workoutKeys.size - intersection;
  return {
    hasBothLists: true,
    jaccard: union > 0 ? intersection / union : 0,
    intersection,
  };
}

type MatchEdge = {
  cost: number;
  supported: boolean;
  strengthConflict?: boolean;
};

function matchEdge(
  activity: MatchingSession,
  workout: MatchingSession,
): MatchEdge | null {
  const activitySport = sport(activity);
  const workoutSport = sport(workout);
  if (activitySport && workoutSport && activitySport !== workoutSport)
    return null;

  if (activitySport === 'STRENGTH' && workoutSport === 'STRENGTH') {
    const overlap = strengthExerciseOverlap(activity, workout);
    const hasBothDurations =
      positive(activity.durationSeconds) && positive(workout.durationSeconds);
    const durationError = hasBothDurations
      ? Math.abs(activity.durationSeconds! - workout.durationSeconds!) /
        workout.durationSeconds!
      : null;

    if (overlap.hasBothLists) {
      if (overlap.intersection === 0) {
        // Both sessions recorded exercises with zero overlap: do not auto-link, surface for review.
        return {
          cost: UNMATCHED_ACTIVITY_COST,
          supported: false,
          strengthConflict: true,
        };
      }
      const exerciseCost = (1 - overlap.jaccard) * 0.22;
      const durationTieBreaker =
        durationError != null ? Math.min(durationError, 1) * 0.08 : 0;
      return {
        cost: exerciseCost + durationTieBreaker,
        supported: true,
      };
    }

    if (durationError != null) {
      if (durationError > STRENGTH_DURATION_ERROR_LIMIT + EPSILON) return null;
      return {
        cost: durationError * 0.3,
        supported: true,
      };
    }

    // Strength pair with no exercise detail on at least one side and missing duration.
    // Eligible for unambiguous same-day 1:1 strength fallback; otherwise surfaced for review.
    return {
      cost: 0,
      supported: false,
    };
  }

  const errors: number[] = [];
  for (const [key, limit] of [
    ['durationSeconds', 0.5],
    ['distanceMeters', 0.25],
  ] as const) {
    if (!positive(activity[key]) || !positive(workout[key])) continue;
    const error = Math.abs(activity[key]! - workout[key]!) / workout[key]!;
    if (error > limit + EPSILON) return null;
    errors.push(error);
  }
  if (
    errors.length === 0 &&
    activitySport &&
    workoutSport &&
    hasExactNonGenericTitleMatch(activity, workout)
  ) {
    return {
      cost: 0.05,
      supported: true,
    };
  }
  // Missing evidence is a possible competing relationship, never permission to link.
  return {
    cost: errors.length
      ? errors.reduce((sum, value) => sum + value, 0) / errors.length
      : 0,
    supported: Boolean(activitySport && workoutSport) && errors.length > 0,
  };
}

/** All sessions belong to the same athlete-local calendar day. Parent plans carry no preference. */
export function matchWorkoutDay(
  activityInput: MatchingActivity[],
  workoutInput: MatchingWorkout[],
) {
  const workoutsById = new Map(
    workoutInput.map((workout) => [workout.id, workout]),
  );
  const retained = new Map<number, string>();
  const occupied = new Set<string>();
  // An existing inferred link reserves both endpoints only while its evidence still supports
  // automatic matching (no exercise conflict and still supported, or unambiguous 1:1 strength fallback).
  const isRetainedEdgeStillValid = (
    activity: MatchingActivity,
    linked: MatchingWorkout,
  ): boolean => {
    const edge = matchEdge(activity, linked);
    if (!edge || edge.strengthConflict) return false;
    if (edge.supported) return true;
    if (sport(activity) === 'STRENGTH' && sport(linked) === 'STRENGTH') {
      const activityCandidateCount = workoutInput.filter(
        (workout) => matchEdge(activity, workout) != null,
      ).length;
      const workoutCandidateCount = activityInput.filter(
        (candidate) => matchEdge(candidate, linked) != null,
      ).length;
      return activityCandidateCount === 1 && workoutCandidateCount === 1;
    }
    const activitySport = sport(activity);
    if (
      activitySport &&
      ENDURANCE_FALLBACK_SPORTS.has(activitySport) &&
      sport(linked) === activitySport &&
      isEnduranceWorkoutMissingMetrics(linked) &&
      positive(activity.durationSeconds) &&
      activity.durationSeconds! >= ENDURANCE_UNSPECIFIED_MIN_ACTIVITY_SECONDS
    ) {
      const activityCandidateCount = workoutInput.filter(
        (workout) => matchEdge(activity, workout) != null,
      ).length;
      const workoutCandidateCount = activityInput.filter(
        (candidate) => matchEdge(candidate, linked) != null,
      ).length;
      return activityCandidateCount === 1 && workoutCandidateCount === 1;
    }
    return false;
  };
  for (const activity of activityInput) {
    const linked = activity.linkedWorkoutId
      ? workoutsById.get(activity.linkedWorkoutId)
      : undefined;
    if (
      linked &&
      !occupied.has(linked.id) &&
      isRetainedEdgeStillValid(activity, linked)
    ) {
      retained.set(activity.id, linked.id);
      occupied.add(linked.id);
    }
  }
  const retainedMatches = [...retained].map(([activityId, workoutId]) => ({
    activityId,
    workoutId,
  }));
  const activities = activityInput
    .filter(({ id }) => !retained.has(id))
    .sort((a, b) => a.id - b.id);
  const workouts = workoutInput
    .filter(({ id }) => !occupied.has(id))
    .sort((a, b) => a.id.localeCompare(b.id));
  const edges = activities.map((activity) =>
    workouts.map((workout) => matchEdge(activity, workout)),
  );
  const candidates = (index: number) =>
    workouts.filter((_workout, j) => edges[index][j] != null);
  if (workouts.length > 12 || activities.length > 24) {
    return {
      matches: retainedMatches,
      reviews: activities.flatMap((activity, i) =>
        candidates(i).length
          ? [
              {
                activityId: activity.id,
                reason: 'COMPLEX_CANDIDATES' as const,
                candidateWorkoutIds: candidates(i).map((workout) => workout.id),
              },
            ]
          : [],
      ),
    };
  }

  type Assignment = { cost: number; pairs: Array<[number, number]> };
  const solve = (
    excluded?: [number, number],
  ): Assignment & { score: number } => {
    let states = new Map<number, Assignment>([[0, { cost: 0, pairs: [] }]]);
    for (let i = 0; i < activities.length; i++) {
      const next = new Map(states);
      for (const [mask, state] of states) {
        for (let j = 0; j < workouts.length; j++) {
          const edge = edges[i][j];
          if (
            !edge ||
            mask & (1 << j) ||
            (excluded?.[0] === i && excluded[1] === j)
          )
            continue;
          const key = mask | (1 << j);
          const cost = state.cost + edge.cost;
          if (!next.has(key) || cost < next.get(key)!.cost - EPSILON)
            next.set(key, { cost, pairs: [...state.pairs, [i, j]] });
        }
      }
      states = next;
    }
    let best: Assignment = { cost: 0, pairs: [] };
    const score = (state: Assignment) =>
      state.cost +
      (activities.length - state.pairs.length) * UNMATCHED_ACTIVITY_COST;
    for (const state of states.values()) {
      if (
        score(state) < score(best) - EPSILON ||
        (Math.abs(score(state) - score(best)) <= EPSILON &&
          state.pairs.length > best.pairs.length)
      )
        best = state;
    }
    return { ...best, score: score(best) };
  };

  const best = solve();
  const isUnambiguousStrengthFallback = (i: number, j: number) => {
    const edge = edges[i][j];
    if (!edge || edge.strengthConflict) return false;
    if (sport(activities[i]) !== 'STRENGTH' || sport(workouts[j]) !== 'STRENGTH')
      return false;
    const activityCandidateCount = edges[i].filter((e) => e != null).length;
    const workoutCandidateCount = edges.filter((row) => row[j] != null).length;
    return activityCandidateCount === 1 && workoutCandidateCount === 1;
  };
  const isUnambiguousMetriclessEnduranceFallback = (i: number, j: number) => {
    const edge = edges[i][j];
    if (!edge || edge.supported) return false;
    const activity = activities[i];
    const workout = workouts[j];
    const activitySport = sport(activity);
    if (
      !activitySport ||
      !ENDURANCE_FALLBACK_SPORTS.has(activitySport) ||
      sport(workout) !== activitySport
    ) {
      return false;
    }
    if (!isEnduranceWorkoutMissingMetrics(workout)) return false;
    if (
      !positive(activity.durationSeconds) ||
      activity.durationSeconds! < ENDURANCE_UNSPECIFIED_MIN_ACTIVITY_SECONDS
    ) {
      return false;
    }
    const activityCandidateCount = edges[i].filter((e) => e != null).length;
    const workoutCandidateCount = edges.filter((row) => row[j] != null).length;
    return activityCandidateCount === 1 && workoutCandidateCount === 1;
  };
  const accepted = best.pairs.filter(([i, j]) => {
    if (
      isUnambiguousStrengthFallback(i, j) ||
      isUnambiguousMetriclessEnduranceFallback(i, j)
    ) {
      return true;
    }
    if (!edges[i][j]!.supported) return false;
    // An unconstrained competitor cannot become evidence through maximum cardinality.
    if (
      edges[i].some(
        (edge) => edge && !edge.supported && !edge.strengthConflict,
      ) ||
      edges.some(
        (row) => row[j] && !row[j]!.supported && !row[j]!.strengthConflict,
      )
    )
      return false;
    const alternative = solve([i, j]);
    return alternative.score - best.score >= MIN_ASSIGNMENT_MARGIN - EPSILON;
  });
  const matches = accepted.map(([i, j]) => ({
    activityId: activities[i].id,
    workoutId: workouts[j].id,
  }));
  const matchedActivities = new Set(matches.map((match) => match.activityId));
  const matchedWorkouts = new Set(matches.map((match) => match.workoutId));
  const reviews: WorkoutMatchingReview[] = activities.flatMap((activity, i) => {
    if (matchedActivities.has(activity.id)) return [];
    const possible = candidates(i).filter(
      (workout) => !matchedWorkouts.has(workout.id),
    );
    if (!possible.length) return [];
    const insufficient =
      !sport(activity) ||
      possible.every(
        (workout) =>
          (edges[i][workouts.indexOf(workout)]?.cost ?? 0) >
          UNMATCHED_ACTIVITY_COST - MIN_ASSIGNMENT_MARGIN,
      ) ||
      possible.some(
        (workout) =>
          !edges[i][workouts.indexOf(workout)]?.supported ||
          edges.some(
            (row) =>
              row[workouts.indexOf(workout)] != null &&
              !row[workouts.indexOf(workout)]!.supported,
          ),
      );
    return [
      {
        activityId: activity.id,
        reason: insufficient ? 'INSUFFICIENT_EVIDENCE' : 'AMBIGUOUS',
        candidateWorkoutIds: possible.map((workout) => workout.id),
      },
    ];
  });
  return { matches: [...retainedMatches, ...matches], reviews };
}
