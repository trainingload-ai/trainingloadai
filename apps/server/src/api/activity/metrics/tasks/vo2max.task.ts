import { Injectable } from '@nestjs/common';
import { $Enums, PeakType, ScaleType } from '@prisma/client';
import { round } from 'lodash';
import type { MetricsContext, PeakMetricKey } from '../context';
import type { MetricsTask } from '../task';
import { ActivityMetricsPreloaderService } from '../preloader.service';
import { UserService } from '@/api/user/user.service';
import { Vo2MaxEngineService } from '@/analyze/vo2max/vo2max-engine.service';
import { PrismaService } from '@/prisma/prisma.service';
import type { SensorData } from '@/analyze/analyze.interface';

/**
 * Only trust configured/observed global user MAX_HR for HR-based VO2max estimation.
 * Never fall back to a single activity's 1s peak HR, which inflates %HRmax on easy runs.
 */
function resolveMaxHeartRate(args: {
  hrThreshold?: { maxHeartRate?: number | null } | null;
  profile?: { maxHeartRate?: number } | null;
}): number | undefined {
  const userMhr = args.hrThreshold?.maxHeartRate ?? args.profile?.maxHeartRate;
  if (typeof userMhr === 'number' && Number.isFinite(userMhr) && userMhr > 0) {
    return userMhr;
  }
  return undefined;
}

@Injectable()
export class Vo2MaxTask implements MetricsTask {
  key = 'vo2Max' as const;

  constructor(
    private readonly preloader: ActivityMetricsPreloaderService,
    private readonly userService: UserService,
    private readonly vo2maxEngine: Vo2MaxEngineService,
    private readonly prisma: PrismaService,
  ) {}

  async pre(ctx: MetricsContext): Promise<MetricsContext> {
    const { activity, userId } = ctx.inputs;
    if (!userId) return ctx;

    // Cache-first: previous tasks in the same metrics pipeline may have loaded these already.
    const cachedProfile = ctx.cache.profile;
    const cachedHrThreshold = ctx.cache.hrThreshold;

    const [profile, hrThreshold] = await Promise.all([
      cachedProfile ??
        this.userService.getComposedUserProfile(
          userId,
          activity.sportType || undefined,
          activity.startTime ?? undefined,
        ),
      cachedHrThreshold ??
        this.userService.getUserHeartRateThreshold(
          userId,
          activity.sportType,
          activity.startTime ?? undefined,
        ),
    ]);

    let next: MetricsContext = {
      ...ctx,
      cache: { ...ctx.cache, profile, hrThreshold },
    };

    if (activity.sportType === $Enums.SportType.CYCLING) {
      next = await this.preloader.ensurePeakMetric(next, {
        sport: $Enums.SportType.CYCLING,
        type: PeakType.power,
        scaleType: ScaleType.TIME,
        scaleValue: 300,
      });
    }

    return next;
  }

  async exec(ctx: MetricsContext): Promise<MetricsContext> {
    const { activity } = ctx.inputs;
    const profile = ctx.cache.profile;
    const hrThreshold = ctx.cache.hrThreshold;

    if (activity.sportType === $Enums.SportType.CYCLING) {
      const mmp5 =
        ctx.cache.peakMetrics?.[
          `${PeakType.power}:${ScaleType.TIME}:300` as PeakMetricKey
        ];
      const MAP =
        typeof mmp5 === 'number' && Number.isFinite(mmp5) && mmp5 > 0
          ? round(mmp5 * 0.92, 2)
          : undefined;
      const vo2 = this.vo2maxEngine.calculateCyclingActivityVo2Max(
        MAP,
        profile?.weight ?? 0,
      );
      return {
        ...ctx,
        outputs: { ...ctx.outputs, vo2max: { vo2maxVdotByHr: vo2 ?? null } },
      };
    }

    if (activity.sportType === $Enums.SportType.RUN) {
      const records =
        ctx.inputs.canonicalRecords
          ?.filter(
            (r) => r.speed != null && r.heartRate != null && r.distance != null,
          )
          .map(
            (r) =>
              ({
                time: r.time,
                tMs: r.tMs,
                distance: String(r.distance),
                speed: r.speed,
                heartRate: r.heartRate,
              }) satisfies SensorData,
          ) ?? [];
      const effectiveDistance =
        activity.effectiveDistance ?? activity.distance ?? 0;
      const durationSec = activity.elapsedTime ?? 0;
      // Use this run's computed inputs. HEAVY persists the rounded summary
      // later, so reading the old row here makes the first replay differ from the next.
      const avgSpeed = ctx.outputs.paceBase?.avgSpeed ?? activity.avgSpeed ?? 0;
      const avgHeartRate =
        ctx.outputs.heartRateBase?.avg ?? activity.avgHeartRate ?? 0;

      const res = this.vo2maxEngine.calculateRunActivityVo2Max(
        effectiveDistance || 0,
        durationSec || 0,
        avgSpeed || 0,
        avgHeartRate || 0,
        records,
        {
          MHR: resolveMaxHeartRate({
            hrThreshold,
            profile,
          }),
          vo2maxCorrectionFactor: profile?.vo2maxCorrectionFactor ?? 1,
        },
      );

      return { ...ctx, outputs: { ...ctx.outputs, vo2max: res ?? null } };
    }

    return ctx;
  }

  async post(ctx: MetricsContext): Promise<MetricsContext> {
    const { activity } = ctx.inputs;
    const result = ctx.outputs.vo2max;
    if (!result) return ctx;

    await (ctx.persistenceTx ?? this.prisma).activityVO2Max.upsert({
      where: { activityId: activity.id },
      update: {
        sport: activity.sportType ?? $Enums.SportType.UNKNOWN,
        vo2maxVdotByRace: result.vo2maxVdotByRace ?? null,
        vo2maxVdotByHr: result.vo2maxVdotByHr ?? null,
        vo2maxVdotByFactor: result.vo2maxVdotByFactor ?? null,
        vo2maxCorrectionFactor: result.vo2maxCorrectionFactor ?? null,
        calculatedAt: new Date(),
      },
      create: {
        activityId: activity.id,
        sport: activity.sportType ?? $Enums.SportType.UNKNOWN,
        vo2maxVdotByRace: result.vo2maxVdotByRace ?? null,
        vo2maxVdotByHr: result.vo2maxVdotByHr ?? null,
        vo2maxVdotByFactor: result.vo2maxVdotByFactor ?? null,
        vo2maxCorrectionFactor: result.vo2maxCorrectionFactor ?? null,
      },
    });

    return ctx;
  }
}
