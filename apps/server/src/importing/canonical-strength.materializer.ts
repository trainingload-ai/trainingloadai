import type { Prisma } from '@prisma/client';
import type {
  CanonicalStrengthExerciseLabel,
  CanonicalStrengthSet,
} from './canonical-activity.types';

type ProjectedStrengthSet = {
  sourceSequenceIndex: number;
  completedReps: number | null;
  completedDurationSeconds: number | null;
  startedAt: Date | null;
  completedAt: Date | null;
  restAfterSeconds: number | null;
  loadType: 'OPEN' | 'ABSOLUTE';
  loadValue: number | null;
  loadUnit: 'KG' | null;
};

export type ProjectedStrengthExercise = {
  exerciseCode: string | null;
  name: string;
  notes: string | null;
  sets: ProjectedStrengthSet[];
};

export const FIT_EXERCISE_CODES: Record<string, string> = {
  // Squats & lower push
  squat: 'squat',
  bodyweightSquat: 'squat',
  barbellBackSquat: 'barbell_back_squat',
  backSquat: 'barbell_back_squat',
  barbellFrontSquat: 'barbell-front-squat',
  frontSquat: 'barbell-front-squat',
  gobletSquat: 'goblet_squat',
  hackSquat: 'hack-squat',
  barbellHackSquat: 'hack-squat',
  legPress: 'leg-press',
  legExtension: 'leg-extension',
  sumoSquat: 'dumbbell-sumo-squat',
  barbellBoxSquat: 'box-squat',
  smithMachineSquat: 'smith-machine-squat',
  bodyWeightWallSquat: 'wall-sit',
  wallSit: 'wall-sit',
  pistolSquat: 'pistol-squat',
  zercherSquat: 'zercher-squat',

  // Hinges, deadlifts & posterior chain
  deadlift: 'deadlift',
  barbellDeadlift: 'deadlift',
  conventionalDeadlift: 'deadlift',
  sumoDeadlift: 'sumo-deadlift',
  trapBarDeadlift: 'trap-bar-deadlift',
  romanianDeadlift: 'romanian_deadlift',
  barbellRomanianDeadlift: 'romanian_deadlift',
  dumbbellStraightLegDeadlift: 'dumbbell_romanian_deadlift',
  dumbbellRomanianDeadlift: 'dumbbell_romanian_deadlift',
  singleLegRomanianDeadliftWithDumbbell: 'single-leg-romanian-deadlift',
  barbellStraightLegDeadlift: 'barbell-stiff-leg-deadlift',
  hipRaise: 'hipThrust',
  barbellHipThrustOnFloor: 'hipThrust',
  barbellHipThrust: 'hipThrust',
  gluteBridge: 'glute_bridge',
  singleLegHipRaise: 'single-leg-glute-bridge',
  kettlebellSwing: 'kettlebell-swing',
  singleArmKettlebellSwing: 'kettlebell-swing',
  goodMorning: 'good-morning',
  backExtension: 'back-extension',
  backExtensionWithOppositeArmAndLegReach: 'back-extension',
  legCurl: 'lying-leg-curl',
  lyingLegCurl: 'lying-leg-curl',
  seatedLegCurl: 'seated-leg-curl',
  nordicHamstringCurl: 'nordic-hamstring-curl',
  hipAbduction: 'hip-abduction-machine',
  hipAdduction: 'hip-adduction-machine',

  // Lunges, step-ups & calves
  lunge: 'lunge',
  forwardLunge: 'lunge',
  reverseLunge: 'reverse-lunge',
  walkingLunge: 'dumbbell-walking-lunge',
  sideLunge: 'lateral-lunge',
  curtsyLunge: 'curtsy-lunge',
  bulgarianSplitSquat: 'bulgarian-split-squat',
  splitSquat: 'split_squat',
  stepUp: 'step_up',
  dumbbellStepUp: 'step_up',
  standingCalfRaise: 'calf_raise',
  seatedCalfRaise: 'seated-calf-raise',
  singleLegStandingCalfRaise: 'single-leg-calf-raise',
  donkeyCalfRaise: 'donkey-calf-raise',

  // Horizontal & vertical push
  benchPress: 'benchPress',
  barbellBenchPress: 'benchPress',
  dumbbellBenchPress: 'dumbbell-bench-press',
  inclineBarbellBenchPress: 'incline-barbell-bench-press',
  inclineDumbbellBenchPress: 'incline-dumbbell-press',
  declineBarbellBenchPress: 'decline-barbell-bench-press',
  declineDumbbellBenchPress: 'decline-dumbbell-bench-press',
  smithMachineBenchPress: 'smith-machine-bench-press',
  closeGripBarbellBenchPress: 'close-grip-bench-press',
  dumbbellFloorPress: 'dumbbell-floor-press',
  machineChestPress: 'machine-chest-press',
  dumbbellFlye: 'dumbbell-chest-fly',
  cableCrossover: 'cable-chest-fly',
  pecDeckFlye: 'pec-deck-fly',
  pushUp: 'push_up',
  inclinePushUp: 'incline-push-up',
  declinePushUp: 'decline-push-up',
  diamondPushUp: 'diamond-push-up',
  bodyWeightDip: 'chest-dip',
  benchDip: 'bench-dip',
  shoulderPress: 'overheadPress',
  overheadBarbellPress: 'overheadPress',
  dumbbellShoulderPress: 'dumbbell-shoulder-press',
  seatedDumbbellShoulderPress: 'seated-dumbbell-shoulder-press',
  arnoldPress: 'arnold-press',
  barbellPushPress: 'barbell-push-press',
  dumbbellLateralRaise: 'dumbbell-lateral-raise',
  cableLateralRaise: 'cable-lateral-raise',
  frontRaise: 'dumbbell-front-raise',
  bentOverLateralRaise: 'rear-delt-dumbbell-fly',
  uprightRow: 'upright-row',
  dumbbellShrug: 'dumbbell-shrug',
  barbellShrug: 'barbell-shrug',

  // Horizontal & vertical pull
  seatedCableRow: 'row',
  barbellRow: 'barbell-bent-over-row',
  bentOverBarbellRow: 'barbell-bent-over-row',
  dumbbellRow: 'dumbbell_row',
  oneArmBentOverRow: 'dumbbell_row',
  chestSupportedDumbbellRow: 'chest-supported-dumbbell-row',
  tBarRow: 't-bar-row',
  invertedRow: 'inverted-row',
  facePull: 'face-pull',
  pullUp: 'pull_up',
  chinUp: 'chin-up',
  neutralGripPullUp: 'neutral-grip-pull-up',
  latPulldown: 'lat_pulldown',
  wideGripLatPulldown: 'lat_pulldown',
  closeGripLatPulldown: 'close-grip-lat-pulldown',
  straightArmPulldown: 'straight-arm-pulldown',
  dumbbellPullover: 'dumbbell-pullover',

  // Arms
  barbellBicepsCurl: 'barbell-bicep-curl',
  ezBarBicepsCurl: 'ez-bar-bicep-curl',
  dumbbellBicepsCurl: 'dumbbell-bicep-curl',
  alternatingDumbbellBicepsCurl: 'dumbbell-bicep-curl',
  hammerCurl: 'hammer-curl',
  inclineDumbbellCurl: 'incline-dumbbell-curl',
  ezBarPreacherCurl: 'preacher-curl',
  concentrationCurl: 'concentration-curl',
  cableBicepsCurl: 'cable-bicep-curl',
  tricepsPressdown: 'triceps-pushdown',
  tricepsPushdown: 'triceps-pushdown',
  ropePressdown: 'triceps-rope-pushdown',
  overheadDumbbellTricepsExtension: 'dumbbell-overhead-triceps-extension',
  lyingEzBarTricepsExtension: 'skull-crusher',
  dumbbellTricepsKickback: 'dumbbell-triceps-kickback',
  wristCurl: 'wrist-curl',

  // Core, carries & conditioning
  plank: 'plank',
  sidePlank: 'side_plank',
  deadBug: 'dead_bug',
  birdDog: 'bird-dog',
  armAndLegExtensionOnKnees: 'bird-dog',
  pallofPress: 'pallof-press',
  crunch: 'bodyweight-crunch',
  cableCrunch: 'cable-crunch',
  reverseCrunch: 'reverse-crunch',
  bicycleCrunch: 'bicycle-crunch',
  russianTwist: 'russian-twist',
  hangingLegRaise: 'hanging-leg-raise',
  abWheelRollout: 'ab-wheel-rollout',
  mountainClimber: 'mountain-climber',
  farmersWalk: 'farmers-walk',
  suitcaseCarry: 'suitcase-carry',
  boxJump: 'box-jump',
  burpee: 'burpee',
  powerClean: 'barbell-power-clean',
  turkishGetUp: 'kettlebell-turkish-get-up',
};

function finiteNonNegative(value: number | undefined) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

function parseDate(value: string | undefined) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function humanizeIdentifier(value: string) {
  const words = value
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  return words ? `${words[0]?.toUpperCase()}${words.slice(1)}` : '';
}

function exerciseLabels(labels: CanonicalStrengthExerciseLabel[]) {
  const known = labels.filter(
    (label) => label.category.trim().toLowerCase() !== 'unknown',
  );
  if (known.length === 0) return ['unrecognizedExercise'];
  const selected = known;
  const identifiers = Array.from(
    new Set(
      selected
        .map((label) => label.name?.trim() || label.category.trim())
        .filter(Boolean),
    ),
  );
  return identifiers.length > 0 ? identifiers : ['unrecognizedExercise'];
}

function restAfter(
  ordered: CanonicalStrengthSet[],
  activeIndex: number,
): number | null {
  let seconds = 0;
  let found = false;
  for (let index = activeIndex + 1; index < ordered.length; index += 1) {
    const next = ordered[index];
    if (!next || next.setType === 'ACTIVE') break;
    if (next.setType !== 'REST') continue;
    const duration = finiteNonNegative(next.durationSeconds);
    if (duration === undefined) continue;
    seconds += duration;
    found = true;
  }
  return found ? Math.round(seconds) : null;
}

/**
 * Projects ordered FIT strength phases into the existing exercise/set model.
 * The canonical snapshot remains the lossless source of active/rest phases;
 * this projection groups equal device labels for normal product display.
 */
export function projectCanonicalStrengthExercises(
  phases: CanonicalStrengthSet[],
): ProjectedStrengthExercise[] {
  const ordered = [...phases].sort(
    (left, right) => left.sequenceIndex - right.sequenceIndex,
  );
  const groups = new Map<string, ProjectedStrengthExercise>();

  ordered.forEach((phase, phaseIndex) => {
    if (phase.setType !== 'ACTIVE') return;
    const identifiers = exerciseLabels(phase.exercises);
    const onlyUnknown = identifiers[0] === 'unrecognizedExercise';
    const groupKey = onlyUnknown
      ? `unknown:${phase.sequenceIndex}`
      : identifiers.join('|');
    const exactCode =
      identifiers.length === 1
        ? FIT_EXERCISE_CODES[identifiers[0]!]
        : undefined;
    const name = onlyUnknown
      ? 'Unrecognized exercise'
      : identifiers.map(humanizeIdentifier).join(' / ');
    let group = groups.get(groupKey);
    if (!group) {
      group = {
        exerciseCode: exactCode ?? null,
        name,
        notes:
          identifiers.length > 1
            ? 'Multiple exercise labels were supplied by the FIT device.'
            : null,
        sets: [],
      };
      groups.set(groupKey, group);
    }

    const weightKg = finiteNonNegative(phase.weightKg);
    const startedAt = parseDate(phase.startTime ?? phase.timestamp);
    const durationSeconds = finiteNonNegative(phase.durationSeconds);
    group.sets.push({
      sourceSequenceIndex: phase.sequenceIndex,
      completedReps:
        finiteNonNegative(phase.repetitions) === undefined
          ? null
          : Math.round(phase.repetitions!),
      completedDurationSeconds:
        durationSeconds === undefined ? null : Math.round(durationSeconds),
      startedAt,
      completedAt:
        startedAt && durationSeconds !== undefined
          ? new Date(startedAt.getTime() + durationSeconds * 1000)
          : startedAt,
      restAfterSeconds: restAfter(ordered, phaseIndex),
      loadType: weightKg !== undefined && weightKg > 0 ? 'ABSOLUTE' : 'OPEN',
      loadValue: weightKg !== undefined && weightKg > 0 ? weightKg : null,
      loadUnit: weightKg !== undefined && weightKg > 0 ? 'KG' : null,
    });
  });

  return [...groups.values()];
}

/** Replaces only FIT-owned strength rows inside the caller's transaction. */
export async function replaceCanonicalStrengthRows(
  tx: Prisma.TransactionClient,
  activityId: number,
  phases: CanonicalStrengthSet[],
) {
  await tx.activityStrengthExercise.deleteMany({
    where: {
      activityId,
      sets: { some: { source: 'FIT' }, every: { source: 'FIT' } },
    },
  });
  const latest = await tx.activityStrengthExercise.findFirst({
    where: { activityId },
    orderBy: { orderIndex: 'desc' },
    select: { orderIndex: true },
  });
  const baseOrderIndex = Number(latest?.orderIndex ?? -1) + 1;
  const exercises = projectCanonicalStrengthExercises(phases);

  for (const [exerciseOffset, exercise] of exercises.entries()) {
    const created = await tx.activityStrengthExercise.create({
      data: {
        activityId,
        orderIndex: baseOrderIndex + exerciseOffset,
        exerciseCode: exercise.exerciseCode,
        name: exercise.name,
        equipmentCode: null,
        notes: exercise.notes,
      },
    });
    if (exercise.sets.length === 0) continue;
    await tx.activityStrengthSet.createMany({
      data: exercise.sets.map((set, setIndex) => ({
        exerciseId: created.id,
        plannedSetGroupId: null,
        setIndex,
        sourceSequenceIndex: set.sourceSequenceIndex,
        setType: 'WORK',
        completedReps: set.completedReps,
        completedDurationSeconds: set.completedDurationSeconds,
        startedAt: set.startedAt,
        restAfterSeconds: set.restAfterSeconds,
        loadType: set.loadType,
        loadValue: set.loadValue,
        loadUnit: set.loadUnit,
        bodyweightOffsetDirection: null,
        actualRpe: null,
        actualRir: null,
        completedAt: set.completedAt,
        source: 'FIT',
      })),
    });
  }
}
