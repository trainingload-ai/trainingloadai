import { z } from 'zod';
import type { PrismaService } from '@/prisma/prisma.service';
import type { UserService } from '@/api/user/user.service';

export const thresholdWarningSchema = z.object({
  sportType: z.enum(['RUN', 'CYCLING', 'SWIM']),
  missingFields: z.array(z.string()),
  message: z.string(),
});

export const profileReadinessSchema = z.object({
  activeSportsLast90d: z.array(z.string()),
  ready: z.boolean(),
  thresholdWarnings: z.array(thresholdWarningSchema),
});

export type ProfileReadiness = z.infer<typeof profileReadinessSchema>;

export const dataLimitationSchema = z.object({
  code: z.enum([
    'STRAVA_API_RESTRICTED',
    'NO_SENSOR_STREAM',
    'MANUAL_SUMMARY_ONLY',
  ]),
  source: z.string().nullable(),
  message: z.string(),
});

export type DataLimitation = z.infer<typeof dataLimitationSchema>;

const THRESHOLD_CHECKED_SPORTS = ['RUN', 'CYCLING', 'SWIM'] as const;
type ThresholdCheckedSport = (typeof THRESHOLD_CHECKED_SPORTS)[number];

/**
 * Sport-aware threshold readiness self-check.
 * Only inspects sports the athlete actually recorded in the last 90 days so a
 * pure runner is never nagged about missing cycling FTP.
 */
export async function assessAthleteProfileReadiness(args: {
  userId: string;
  prisma?: PrismaService;
  users?: UserService;
  knownProfileBySport?: Partial<
    Record<
      ThresholdCheckedSport,
      {
        ftp?: number | null;
        cp?: number | null;
        lthr?: number | null;
        tp?: number | null;
        cs?: number | null;
      }
    >
  >;
}): Promise<ProfileReadiness | undefined> {
  if (!args.prisma?.activity?.findMany && !args.knownProfileBySport) {
    return undefined;
  }

  let activeSports: string[] = [];
  if (args.prisma?.activity?.findMany) {
    const since = new Date(Date.now() - 90 * 86_400_000);
    const rows = await args.prisma.activity
      .findMany({
        where: {
          userId: args.userId,
          state: 1,
          startTime: { gte: since },
        },
        distinct: ['sportType'],
        select: { sportType: true },
        take: 12,
      })
      .catch(() => null);
    if (!rows) return undefined;
    activeSports = [
      ...new Set<string>(
        rows
          .map((row) => String(row.sportType ?? '').toUpperCase())
          .filter(Boolean),
      ),
    ];
  } else if (args.knownProfileBySport) {
    activeSports = Object.keys(args.knownProfileBySport);
  }

  const sportsToCheck = activeSports.filter((sport): sport is ThresholdCheckedSport =>
    (THRESHOLD_CHECKED_SPORTS as readonly string[]).includes(sport),
  );

  const warnings: Array<z.infer<typeof thresholdWarningSchema>> = [];
  for (const sport of sportsToCheck) {
    const profile =
      args.knownProfileBySport?.[sport] ??
      (args.users
        ? await args.users
            .getComposedUserProfile(args.userId, sport)
            .catch(() => null)
        : null);
    if (!profile) return undefined;

    const missingFields: string[] = [];
    if (sport === 'RUN') {
      if (profile.tp == null && profile.cs == null) {
        missingFields.push('thresholdPace');
      }
      if (profile.lthr == null) {
        missingFields.push('lthr');
      }
    } else if (sport === 'CYCLING') {
      if (profile.ftp == null && profile.cp == null) {
        missingFields.push('ftpWatts');
      }
      if (profile.lthr == null) {
        missingFields.push('lthr');
      }
    } else if (sport === 'SWIM') {
      if (profile.tp == null && profile.cs == null) {
        missingFields.push('swimThresholdPace');
      }
    }

    if (missingFields.length > 0) {
      warnings.push({
        sportType: sport,
        missingFields,
        message: `${sport} activities were recorded in the last 90 days, but ${missingFields.join(' and ')} are not configured yet; pace/power/HR zone accuracy and load calibration may be reduced.`,
      });
    }
  }

  return {
    activeSportsLast90d: activeSports,
    ready: sportsToCheck.length > 0 && warnings.length === 0,
    thresholdWarnings: warnings,
  };
}

export function buildActivityDataLimitation(args: {
  sourceKind?: string | null;
  provider?: string | null;
  hasStreamData?: boolean;
}): DataLimitation | null {
  const source = (args.provider ?? args.sourceKind ?? '').toUpperCase();
  if (source === 'STRAVA') {
    return {
      code: 'STRAVA_API_RESTRICTED',
      source: 'strava',
      message:
        'Imported via Strava. Strava API terms restrict raw FIT stream redistribution and some physiological fields; missing stream metrics do not mean the athlete skipped training. Prefer direct device sync (Garmin, COROS, Suunto, Wahoo, Apple Health) for full telemetry.',
    };
  }
  if (source === 'MANUAL' || source === 'MANUAL_ENTRY') {
    return {
      code: 'MANUAL_SUMMARY_ONLY',
      source: 'manual',
      message:
        'Manually logged activity with summary fields only; time-series sensor streams are unavailable.',
    };
  }
  if (args.hasStreamData === false) {
    return {
      code: 'NO_SENSOR_STREAM',
      source: source ? source.toLowerCase() : null,
      message:
        'No per-second sensor stream is stored for this activity; summary and lap metrics remain available.',
    };
  }
  return null;
}
