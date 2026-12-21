import { z } from 'zod';
import { reviewInput, reviewOutput } from '../training-review';
import {
  timeWindowSchema,
  distanceWindowSchema,
  activityWindowStatSchema,
  activityWindowDriftSchema,
} from '../activity/window-schemas';

const text = z.string(),
  optionalText = text.nullable(),
  num = z.number(),
  optionalNumber = num.nullable(),
  date = text.date();
const cursor = reviewInput.shape.cursor,
  sport = reviewInput.shape.sport;
const range = reviewInput.shape.period.options[1];
const page = {
  asOf: text,
  timezone: text,
  totalItems: num.int().nonnegative(),
  nextCursor: optionalText,
  limitations: z.array(text),
};
const unique = <T extends z.ZodString | z.ZodEnum>(value: T) =>
  z
    .array(value)
    .min(1)
    .max(12)
    .refine((a) => new Set(a).size === a.length, 'Do not repeat sections.');
const calendarKind = z.enum([
  'workout',
  'independent',
  'competition',
  'marker',
]);
export type Kind = z.infer<typeof calendarKind>;
export const kinds = calendarKind.options;
export const calendarScopes: Record<Kind, string> = {
  workout: 'plan:read',
  independent: 'plan:read',
  competition: 'competition:read',
  marker: 'memory:read',
};
const itemId = text.regex(
  /^(workout|independent|competition|marker):[A-Za-z0-9_-]{1,128}$/,
);
const activityId = text
  .trim()
  .min(1)
  .max(128)
  .regex(/^[^\u0000-\u001f\u007f]+$/)
  .refine(
    (v) => !itemId.safeParse(v).success && v !== '.' && v !== '..',
    'Use an activityId returned by find_activities.',
  );
const calendarId = { itemId, link: optionalText };
export const calendarInput = z
  .strictObject({
    range: range.optional(),
    itemId: itemId.optional(),
    kinds: unique(calendarKind).optional(),
    cursor,
  })
  .refine(
    (v) => (v.range ? !v.itemId : !!v.itemId && !v.kinds),
    'Specify either range with optional kinds or itemId alone.',
  );
export const findInput = z
  .strictObject({
    day: date.optional(),
    range: range.optional(),
    sport,
    query: text.trim().min(1).max(120).optional(),
    sort: z.enum(['oldest', 'newest', 'longest']).optional(),
    cursor,
  })
  .refine((v) => !!v.day !== !!v.range, 'Specify day or range.');
export const inspectInput = z
  .strictObject({
    activityId,
    sections: unique(
      z.enum(['summary', 'laps', 'zones', 'strength', 'windows']),
    ).optional(),
    windows: z
      .array(z.union([timeWindowSchema, distanceWindowSchema]))
      .min(1)
      .max(12)
      .optional(),
    cursor,
  })
  .refine(
    (v) => (v.sections ? !!v.windows === v.sections.includes('windows') : true),
    'Supply windows only together with the windows section.',
  );
export const dayInput = z.strictObject({
  date: date.optional(),
  sport,
  include: unique(z.enum(['plan', 'load', 'health', 'constraints'])).optional(),
  cursor,
});
export const profileInput = z.strictObject({
  sport: z.enum(['RUN', 'CYCLING', 'SWIM', 'STRENGTH']).optional(),
  sections: unique(
    z.enum(['preferences', 'pool', 'thresholds', 'zones']),
  ).optional(),
  cursor,
});
export const healthInput = z.strictObject({
  range,
  categories: unique(
    z.enum(['sleep', 'heart', 'recovery', 'body', 'nutrition', 'activity']),
  ),
  cursor,
});

const observation = z.strictObject({
  date,
  value: num,
  unit: optionalText,
  provider: optionalText,
});
const healthMetric = z.strictObject({
  category: text,
  metric: text,
  validDays: num,
  latest: observation.nullable(),
  sources: z.array(optionalText),
  mixedUnits: z.boolean(),
  average: optionalNumber,
});
export const healthOutput = z.strictObject({
  ...page,
  range,
  items: z.array(healthMetric),
});
const activityTitleSource = z.enum([
  'AUTO',
  'PROVIDER_DEFAULT',
  'PROVIDER_CUSTOM',
  'USER_CUSTOM',
]);
const linkedWorkout = z.strictObject({
  id: text,
  planId: optionalText,
  name: optionalText,
});
const activitySummary = {
  activityName: optionalText,
  displayTitle: optionalText.optional(),
  titleSource: activityTitleSource.nullable().optional(),
  linkedWorkout: linkedWorkout.nullable().optional(),
  sportType: optionalText,
  startTime: optionalText,
  timerTime: optionalNumber,
  elapsedTime: optionalNumber,
  distance: optionalNumber,
};
export const findOutput = z.strictObject({
  ...page,
  range,
  items: z.array(
    z.strictObject({ activityId, link: text, ...activitySummary }),
  ),
});
const withLoad = {
  setType: text,
  loadType: text,
  loadValue: optionalNumber,
  loadUnit: optionalText,
  bodyweightOffsetDirection: optionalText,
};
const sectionRecord = <S extends string, T extends z.ZodRawShape>(
  section: S,
  shape: T,
) => z.strictObject({ section: z.literal(section), ...shape });
const inspection = z.union([
  sectionRecord('summary', {
    ...activitySummary,
    endTime: optionalText,
    avgPower: optionalNumber,
    avgHeartRate: optionalNumber,
    avgSpeed: optionalNumber,
    poolLength: optionalNumber,
    poolLengthUnit: optionalText,
  }),
  sectionRecord('laps', {
    index: optionalNumber,
    startTime: optionalText,
    distance: optionalNumber,
    timerTime: optionalNumber,
    elapsedTime: optionalNumber,
    avgPower: optionalNumber,
    avgHeartRate: optionalNumber,
  }),
  sectionRecord('zones', {
    zoneType: text,
    order: num,
    name: optionalText,
    min: optionalNumber,
    max: optionalNumber,
    duration: optionalNumber,
    percent: optionalNumber,
  }),
  sectionRecord('strength', {
    ...withLoad,
    exercise: text,
    orderIndex: num,
    setIndex: num,
    completedReps: optionalNumber,
    completedDurationSeconds: optionalNumber,
    restAfterSeconds: optionalNumber,
    actualRpe: optionalNumber,
    actualRir: optionalNumber,
    source: text,
  }),
  sectionRecord('windows', activityWindowStatSchema.shape),
]);
export const inspectOutput = z.strictObject({
  ...page,
  activityId,
  link: text,
  source: optionalText,
  drift: activityWindowDriftSchema.nullable().optional(),
  items: z.array(inspection),
});
const zone = {
  order: num,
  name: optionalText,
  min: optionalNumber,
  max: optionalNumber,
};
export const profileOutput = z.strictObject({
  ...page,
  items: z.array(
    z.union([
      sectionRecord('preferences', {
        preferredSports: z.array(text),
        unitSystem: z.enum(['METRIC', 'IMPERIAL']),
        zoneModels: z.strictObject({
          heartRate: text,
          pace: text,
          power: text,
        }),
        loadSources: z.array(text),
        updatedAt: optionalText,
      }),
      sectionRecord('pool', {
        poolLength: num,
        poolLengthUnit: text,
        isCustomConfigured: z.boolean(),
        updatedAt: optionalText,
      }),
      sectionRecord('thresholds', {
        sport: text,
        status: z.enum([
          'NO_HISTORY',
          'MISSING_THRESHOLDS',
          'NOT_APPLICABLE',
          'READY',
        ]),
        missing: z.array(text),
        values: z.array(
          z.strictObject({
            type: text,
            value: num,
            unit: text,
            source: text,
            sourceSport: text,
            provider: optionalText,
            changeSource: optionalText,
            recordedAt: text,
          }),
        ),
        defaultZoneReadiness: z.strictObject({
          heartRate: z.boolean(),
          pace: z.boolean(),
          power: z.boolean(),
          notes: z.array(text),
        }),
      }),
      sectionRecord('zones', {
        sportType: text,
        zoneType: text,
        source: z.enum(['explicit', 'default', 'auto_estimated']),
        model: optionalText,
        benchmark: optionalText,
        benchmarkValue: optionalNumber,
        benchmarkUnit: optionalText,
        benchmarkSource: optionalText,
        unit: text,
        paceSemantics: z.literal('LOWER_VALUE_IS_FASTER').optional(),
        updatedAt: optionalText,
        changeSource: optionalText,
        originProvider: optionalText,
        ...zone,
        displayRange: text.optional(),
        paceRangePerKm: text.optional(),
        paceRangePerMi: text.optional(),
      }),
    ]),
  ),
});
const workout = sectionRecord('workout', {
  ...calendarId,
  date: date.nullable(),
  sessionIndex: num,
  name: optionalText,
  sportType: text,
  status: text,
  plannedDurationSeconds: optionalNumber,
  revision: num,
  origin: z.enum(['TRAININGLOADAI', 'EXTERNAL_AI', 'THIRD_PARTY']),
  sourceProvider: optionalText.optional(),
  readOnly: z.boolean(),
  poolLength: optionalNumber,
  poolLengthUnit: optionalText,
});
const marker = sectionRecord('marker', { ...calendarId, date, type: text });
const omissions = z.array(
  z.strictObject({
    section: text,
    reason: z.literal('MISSING_SCOPE'),
    scope: text,
  }),
);
const calendarItem = z.union([
  workout,
  marker,
  sectionRecord('step', {
    itemId,
    id: text,
    parentId: optionalText,
    orderIndex: num,
    stepType: text,
    name: optionalText,
    intensity: optionalText,
    durationType: text,
    durationValue: optionalNumber,
    durationUnit: optionalText,
    targetType: optionalText,
    targetValueLow: optionalNumber,
    targetValueHigh: optionalNumber,
    targetUnit: optionalText,
    targetZoneIndex: optionalNumber,
  }),
  sectionRecord('setGroup', {
    itemId,
    ...withLoad,
    exercise: text,
    exerciseIndex: num,
    orderIndex: num,
    setCount: num,
    prescriptionType: text,
    repsMin: optionalNumber,
    repsMax: optionalNumber,
    durationSeconds: optionalNumber,
    amrap: z.boolean(),
    targetRpe: optionalNumber,
    targetRir: optionalNumber,
    restSeconds: optionalNumber,
  }),
  sectionRecord('competition', {
    ...calendarId,
    title: text,
    sportType: text,
    status: text,
    startDate: date,
    endDate: date.nullable(),
    importance: text,
    version: num,
    timezone: optionalText.optional(),
    startTimeMinute: optionalNumber.optional(),
    distanceMeters: optionalNumber.optional(),
    goalType: text.optional(),
    targetTimeSeconds: optionalNumber.optional(),
  }),
]);
export const calendarOutput = z.strictObject({
  ...page,
  range: range.optional(),
  included: z.array(calendarKind),
  omitted: omissions,
  primary: z
    .strictObject({
      id: text,
      title: text,
      startDate: date.nullable(),
      endDate: date.nullable(),
    })
    .nullable()
    .optional(),
  items: z.array(calendarItem),
});
const review = reviewOutput.shape;
export const dayOutput = z.strictObject({
  ...page,
  range,
  observedThrough: text,
  activities: review.activities.omit({ ids: true }),
  load: review.load,
  plan: review.plan
    .unwrap()
    .pick({
      hasPlan: true,
      completed: true,
      assessableDue: true,
      completionRate: true,
    })
    .optional(),
  recent: z.strictObject({
    range,
    count: num,
    durationMinutes: num,
    lastStart: optionalText,
    load: review.load,
    limitations: review.limitations,
  }),
  omitted: omissions,
  items: z.array(
    z.union([
      sectionRecord('activity', { activityId, link: text }),
      workout.extend({ evidence: text }),
      marker,
      sectionRecord('health', healthMetric.shape),
    ]),
  ),
});
