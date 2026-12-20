import { z } from 'zod';
import { reviewInput } from '../training-review';
import { inspectInput } from '../context/contract';
const num = z.number(),
  text = z.string(),
  n = num.nullable(),
  date = text.date(),
  t = text.nullable();
const { cursor } = reviewInput.shape;
const activityId = inspectInput.shape.activityId;
const range = reviewInput.shape.period.options[1];
const sport = z.enum(['RUN', 'SWIM', 'CYCLING']);
const page = {
  asOf: text,
  timezone: text,
  totalItems: num.int().nonnegative(),
  nextCursor: t,
  limitations: z.array(text),
};
const metric = z.enum(['power', 'heartRate', 'pace']);
const boundary = z.strictObject({
  startSec: num.nonnegative(),
  endSec: num.positive().max(604800),
});
const rule = z.union([
  z.strictObject({ above: num.nonnegative(), minSeconds: num.positive() }),
  z.strictObject({ below: num.positive(), minSeconds: num.positive() }),
]);
export const intervalsInput = z
  .strictObject({
    activityId,
    metric,
    windows: z.array(boundary).min(1).max(12),
    rule: rule.optional(),
    cursor,
  })
  .refine(
    ({ windows }) =>
      windows.every(
        (w, i) =>
          w.startSec < w.endSec && (!i || windows[i - 1].endSec <= w.startSec),
      ),
    'Order half-open windows without overlap.',
  );
export const intervalsOutput = z.strictObject({
  ...page,
  activityId,
  link: text,
  metric,
  unit: text,
  source: t,
  nominalSampleSec: n,
  eventCount: n,
  windows: z.array(
    boundary.extend({
      index: num,
      mean: n,
      drift: n,
      eventCount: n,
      coverage: z.array(
        z.strictObject({
          metric,
          validSeconds: num,
          validPercent: num,
          longestGapSec: num,
        }),
      ),
    }),
  ),
  items: z.array(
    boundary.extend({ eventId: text, windowIndex: num, durationSec: num }),
  ),
});
export const compareInput = z
  .strictObject({
    activityIds: z.array(activityId).min(2).max(5),
    alignment: z.enum(['lap', 'step', 'distance']),
    distanceMeters: num.positive().optional(),
    exclusions: z
      .array(
        z.strictObject({
          activityId,
          lapIndex: num.int().nonnegative().max(2147483647),
        }),
      )
      .max(100)
      .optional(),
    cursor,
  })
  .refine(
    (q) =>
      new Set(q.activityIds).size === q.activityIds.length &&
      (q.alignment !== 'distance' || q.distanceMeters !== undefined) &&
      !q.exclusions?.some((e) => !q.activityIds.includes(e.activityId)),
    'Use distinct activities, explicit distance for distance alignment and exclusions within those activities.',
  );
export const compareOutput = z.strictObject({
  ...page,
  alignment: compareInput.shape.alignment,
  comparableGroups: num,
  excludedGroups: num,
  stability: z.array(
    z.strictObject({ activityId, meanPaceSecPerKm: n, paceStdDev: n }),
  ),
  items: z.array(
    z.strictObject({
      index: n,
      reason: t,
      candidates: z.array(
        z.strictObject({
          activityId,
          distanceMeters: n,
          durationSec: n,
          paceSecPerKm: n,
          stepId: t.optional(),
        }),
      ),
    }),
  ),
});
export const strengthInput = z.strictObject({
  range,
  exercise: text.trim().min(1).max(120).optional(),
  groupBy: z.enum(['exercise', 'week']).optional(),
  cursor,
});
const volume = z.strictObject({
  sets: num,
  sessions: num,
  warmups: num,
  reps: num,
  missingReps: num,
  knownLoadSets: num,
  volumeKg: n,
});
export const strengthOutput = z.strictObject({
  ...page,
  range,
  groupBy: text,
  totals: volume,
  items: z.array(
    volume.extend({
      group: text,
      activityId: activityId.optional(),
      section: z.enum(['summary', 'evidence']),
    }),
  ),
});
const track = z.enum(['MANUAL', 'AUTO', 'ESTIMATED']);
const fitness = z.enum([
  'FTP',
  'CP',
  'CS',
  'TP',
  'W_PRIME',
  'P_MAX',
  'AET_PACE',
  'LTHR',
  'AET_HR',
  'RESTING_HR',
  'MAX_HR',
  'VO2_MAX',
]);
export const trendsInput = z.strictObject({
  range,
  sport,
  metric: fitness,
  source: track,
  cursor,
});
export const trendsOutput = z.strictObject({
  ...page,
  range,
  sport: text,
  metric: fitness,
  source: track,
  unit: text,
  items: z.array(
    z.strictObject({
      pointId: text,
      recordedAt: text,
      value: n,
      secondaryValue: n,
      provider: t,
      changeSource: t,
    }),
  ),
});
const target = z.strictObject({
  type: z.enum(['TIME', 'DISTANCE']),
  value: num.int().positive().max(1000000),
});
export const bestsInput = z.strictObject({
  range,
  sport,
  targets: z.array(target).min(1).max(24),
  cursor,
});
export const bestsOutput = z.strictObject({
  ...page,
  range,
  sport,
  items: z.array(
    z.strictObject({
      target,
      activityId: activityId.nullable(),
      observedAt: t,
      distanceMeters: n,
      timeSeconds: n,
      paceBaseMeters: num,
      paceSeconds: n,
      coverageRatio: n,
    }),
  ),
});
const proposed = z
  .strictObject({
    date,
    itemId: text
      .regex(/^(workout|independent):[a-zA-Z0-9_-]{1,128}$/)
      .optional(),
    load: num.nonnegative().max(10000).optional(),
  })
  .refine(
    (s) => s.itemId !== undefined || s.load !== undefined,
    'New sessions require an explicit load.',
  );
export const projectionInput = z
  .strictObject({
    asOf: date,
    horizon: num.int().min(1).max(28),
    proposedSessions: z.array(proposed).max(100).optional(),
    cursor,
  })
  .refine(
    (request) =>
      !request.proposedSessions?.some(
        (s) =>
          s.date <= request.asOf ||
          Date.parse(s.date) - Date.parse(request.asOf) >
            request.horizon * 86400000,
      ),
    'Use dates within the future horizon.',
  );
const state = z.strictObject({ count: num, load: n, ctl: n, atl: n, tsb: n });
export const projectionOutput = z.strictObject({
  ...page,
  baselineDate: date,
  baseline: z.strictObject({ ctl: num, atl: num }).nullable(),
  model: z.strictObject({
    version: text,
    ctlTimeConstant: num,
    atlTimeConstant: num,
  }),
  assumptions: z.array(text),
  items: z.array(z.strictObject({ date, scheduled: state, proposed: state })),
});
