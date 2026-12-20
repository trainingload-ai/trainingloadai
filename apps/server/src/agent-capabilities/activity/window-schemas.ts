import { z } from 'zod';
export const timeWindowSchema = z
  .object({
    label: z.string().trim().min(1).max(64).optional(),
    startSec: z.number().finite().min(0),
    endSec: z.number().finite().positive(),
  })
  .strict()
  .refine((w) => w.endSec > w.startSec, 'endSec must be greater than startSec');

export const distanceWindowSchema = z
  .object({
    label: z.string().trim().min(1).max(64).optional(),
    startMeters: z.number().finite().min(0),
    endMeters: z.number().finite().positive(),
  })
  .strict()
  .refine(
    (w) => w.endMeters > w.startMeters,
    'endMeters must be greater than startMeters',
  );

export const activityWindowStatSchema = z.object({
  index: z.number().int().nonnegative(),
  label: z.string(),
  mode: z.enum(['time', 'distance']),
  start: z.number().finite(),
  end: z.number().finite(),
  sampleCount: z.number().int().nonnegative(),
  validCoveragePercent: z.number().finite().min(0).max(100),
  durationSec: z.number().finite().nullable(),
  distanceMeters: z.number().finite().nullable(),
  avgPowerWatts: z.number().finite().nullable(),
  normalizedPowerWatts: z.number().finite().nullable(),
  avgHeartRateBpm: z.number().finite().nullable(),
  avgSpeedMetersPerSecond: z.number().finite().nullable(),
  avgPaceSecPerKm: z.number().finite().nullable(),
  avgCadence: z.number().finite().nullable(),
});

export const activityWindowDriftSchema = z.object({
  comparedFromLabel: z.string(),
  comparedToLabel: z.string(),
  powerFadePercent: z.number().finite().nullable(),
  paceFadePercent: z.number().finite().nullable(),
  heartRateDriftPercent: z.number().finite().nullable(),
  aerobicDecouplingPercent: z.number().finite().nullable(),
});
