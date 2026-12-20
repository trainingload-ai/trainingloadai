import { Injectable } from '@nestjs/common';
import {
  $Enums,
  Prisma,
  UserFitnessMetricType,
  type UserAnalysisConfigVersion,
  type UserAutoUpdateConfigVersion,
} from '@prisma/client';
import { fitnessTimelineFingerprint } from '@/algorithm/fitness-timeline';
import { PrismaService } from '@/prisma/prisma.service';
import type { PrismaTx } from '@/prisma/prisma-db';
import {
  DEFAULT_ZONE_MODELS,
  parseLoadSourcesCsv,
  type LoadSource,
} from './composed-user-profile';
import { UserQueryService } from './user-query.service';

export type ResolvedAnalysisConfig = {
  versionId: string | null;
  version: number;
  effectiveAt: Date;
  fingerprint: string;
  loadSources: LoadSource[];
  altitudeOptimizationModel: $Enums.AltitudeOptimizationModel;
  altitudeThreshold: number | null;
  defaultVdotSource: $Enums.DefaultVdotSource;
  vo2maxCorrectionFactor: number | null;
  heartRateZoneModel: $Enums.HeartRateZoneModel;
  paceZoneModel: $Enums.PaceZoneModel;
  powerZoneModel: $Enums.PowerZoneModel;
};

const BASELINE_AT = new Date('1970-01-01T00:00:00.000Z');

function configPayload(row: {
  loadSources?: string | null;
  altitudeOptimizationModel?: $Enums.AltitudeOptimizationModel | null;
  altitudeThreshold?: number | null;
  defaultVdotSource?: $Enums.DefaultVdotSource | null;
  vo2maxCorrectionFactor?: number | null;
  heartRateZoneModel?: $Enums.HeartRateZoneModel | null;
  paceZoneModel?: $Enums.PaceZoneModel | null;
  powerZoneModel?: $Enums.PowerZoneModel | null;
}) {
  const loadSources = parseLoadSourcesCsv(row.loadSources);
  return {
    loadSources,
    altitudeOptimizationModel:
      row.altitudeOptimizationModel ??
      $Enums.AltitudeOptimizationModel.THRESHOLDMETHOD,
    altitudeThreshold: row.altitudeThreshold ?? null,
    defaultVdotSource: row.defaultVdotSource ?? $Enums.DefaultVdotSource.FACTOR,
    vo2maxCorrectionFactor: row.vo2maxCorrectionFactor ?? 1,
    heartRateZoneModel: row.heartRateZoneModel ?? DEFAULT_ZONE_MODELS.heartRate,
    paceZoneModel: row.paceZoneModel ?? DEFAULT_ZONE_MODELS.pace,
    powerZoneModel: row.powerZoneModel ?? DEFAULT_ZONE_MODELS.power,
  };
}

export function autoUpdateEnabledAt(
  versions: readonly Pick<
    UserAutoUpdateConfigVersion,
    'metric' | 'enabled' | 'effectiveAt' | 'version'
  >[],
  metric: UserFitnessMetricType,
  at: Date,
) {
  const match = versions
    .filter((row) => row.metric === metric && row.effectiveAt <= at)
    .sort(
      (left, right) =>
        right.effectiveAt.getTime() - left.effectiveAt.getTime() ||
        right.version - left.version,
    )[0];
  return match?.enabled ?? true;
}

@Injectable()
export class UserAnalysisConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserQueryService,
  ) {}

  private client(tx?: PrismaTx) {
    return tx ?? this.prisma;
  }

  async resolveAt(
    userId: string,
    at: Date,
    tx?: PrismaTx,
  ): Promise<ResolvedAnalysisConfig> {
    const client = this.client(tx);
    const row = await client.userAnalysisConfigVersion.findFirst({
      where: { userId, effectiveAt: { lte: at } },
      orderBy: [{ effectiveAt: 'desc' }, { version: 'desc' }],
    });
    if (row) return this.toResolved(row);

    // When no config version predates the activity, preserve the user's
    // configured loadSources preference from UserProfile (falling back to the
    // global default HEART_RATE > POWER > PACE > SESSIONRPE when unset) while
    // keeping other analysis config fields at immutable product defaults.
    const profile = await this.readProfileLoadSources(userId, tx);
    const payload = configPayload({
      loadSources: profile?.loadSources ?? null,
    });
    return {
      versionId: null,
      version: 0,
      effectiveAt: BASELINE_AT,
      fingerprint: fitnessTimelineFingerprint(payload),
      ...payload,
    };
  }

  private async readProfileLoadSources(
    userId: string,
    tx?: PrismaTx,
  ): Promise<{ loadSources?: string | null } | null> {
    const profileDelegate =
      this.users?.profiles?.(tx) ?? this.client(tx)?.userProfile;
    if (!profileDelegate?.findUnique) return null;
    return profileDelegate.findUnique({
      where: { userId },
      select: { loadSources: true },
    });
  }

  listVersions(userId: string, effectiveTo: Date, tx?: PrismaTx) {
    return this.client(tx).userAnalysisConfigVersion.findMany({
      where: { userId, effectiveAt: { lte: effectiveTo } },
      orderBy: [{ effectiveAt: 'asc' }, { version: 'asc' }],
    });
  }

  resolveFromVersions(
    versions: readonly UserAnalysisConfigVersion[],
    at: Date | null,
  ): ResolvedAnalysisConfig | null {
    // listVersions orders by (effectiveAt, version), both ascending.
    // An upper bound picks the latest version even when timestamps tie.
    const cutoff = (at ?? BASELINE_AT).getTime();
    let low = 0;
    let high = versions.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (versions[mid].effectiveAt.getTime() <= cutoff) low = mid + 1;
      else high = mid;
    }
    return low ? this.toResolved(versions[low - 1]) : null;
  }

  /**
   * Resolve from an already-prefetched version list. When no version predates
   * the activity, callers may pass the user's current UserProfile.loadSources
   * preference so historical imports never lose load priority.
   */
  resolveFromVersionsOrDefault(
    versions: readonly UserAnalysisConfigVersion[],
    at: Date | null,
    fallbackLoadSources?: string | null,
  ): ResolvedAnalysisConfig {
    const resolved = this.resolveFromVersions(versions, at);
    if (resolved) return resolved;
    const payload = configPayload({
      loadSources: fallbackLoadSources ?? null,
    });
    return {
      versionId: null,
      version: 0,
      effectiveAt: BASELINE_AT,
      fingerprint: fitnessTimelineFingerprint(payload),
      ...payload,
    };
  }

  async recordCurrentVersion(args: {
    userId: string;
    effectiveAt: Date;
    source: string;
    tx: Prisma.TransactionClient;
    syncLoadSourcesToHistory?: boolean;
    otherSettingsChanged?: boolean;
  }) {
    const profile = await this.users.profiles(args.tx).findUnique({
      where: { userId: args.userId },
    });
    const payload = configPayload(profile ?? {});
    const loadSourcesCsv = payload.loadSources.join(',');

    if (args.syncLoadSourcesToHistory) {
      const existingVersions = await args.tx.userAnalysisConfigVersion.findMany(
        {
          where: { userId: args.userId },
          orderBy: [{ version: 'asc' }],
        },
      );

      if (existingVersions.length === 0) {
        if (!args.otherSettingsChanged) {
          return args.tx.userAnalysisConfigVersion.create({
            data: {
              userId: args.userId,
              version: 1,
              effectiveAt: BASELINE_AT,
              source: args.source,
              fingerprint: fitnessTimelineFingerprint(payload),
              loadSources: loadSourcesCsv,
              altitudeOptimizationModel: payload.altitudeOptimizationModel,
              altitudeThreshold: payload.altitudeThreshold,
              defaultVdotSource: payload.defaultVdotSource,
              vo2maxCorrectionFactor: payload.vo2maxCorrectionFactor,
              heartRateZoneModel: payload.heartRateZoneModel,
              paceZoneModel: payload.paceZoneModel,
              powerZoneModel: payload.powerZoneModel,
            },
          });
        }

        const baselinePayload = configPayload({
          loadSources: profile?.loadSources ?? null,
        });
        await args.tx.userAnalysisConfigVersion.create({
          data: {
            userId: args.userId,
            version: 1,
            effectiveAt: BASELINE_AT,
            source: `${args.source}_BASELINE`,
            fingerprint: fitnessTimelineFingerprint(baselinePayload),
            loadSources: baselinePayload.loadSources.join(','),
            altitudeOptimizationModel:
              baselinePayload.altitudeOptimizationModel,
            altitudeThreshold: baselinePayload.altitudeThreshold,
            defaultVdotSource: baselinePayload.defaultVdotSource,
            vo2maxCorrectionFactor: baselinePayload.vo2maxCorrectionFactor,
            heartRateZoneModel: baselinePayload.heartRateZoneModel,
            paceZoneModel: baselinePayload.paceZoneModel,
            powerZoneModel: baselinePayload.powerZoneModel,
          },
        });
        return args.tx.userAnalysisConfigVersion.create({
          data: {
            userId: args.userId,
            version: 2,
            effectiveAt: args.effectiveAt,
            source: args.source,
            fingerprint: fitnessTimelineFingerprint(payload),
            loadSources: loadSourcesCsv,
            altitudeOptimizationModel: payload.altitudeOptimizationModel,
            altitudeThreshold: payload.altitudeThreshold,
            defaultVdotSource: payload.defaultVdotSource,
            vo2maxCorrectionFactor: payload.vo2maxCorrectionFactor,
            heartRateZoneModel: payload.heartRateZoneModel,
            paceZoneModel: payload.paceZoneModel,
            powerZoneModel: payload.powerZoneModel,
          },
        });
      }

      // Propagate the updated loadSources preference across all historical
      // versions so any subsequent historical activity import or replay uses
      // the user's chosen load priority.
      for (const row of existingVersions) {
        if (row.loadSources === loadSourcesCsv) continue;
        const rowPayload = configPayload({
          ...row,
          loadSources: loadSourcesCsv,
        });
        await args.tx.userAnalysisConfigVersion.update({
          where: { id: row.id },
          data: {
            loadSources: loadSourcesCsv,
            fingerprint: fitnessTimelineFingerprint(rowPayload),
          },
        });
      }

      let nextVersion =
        existingVersions[existingVersions.length - 1].version + 1;
      const hasEpochBaseline = existingVersions.some(
        (row) => row.effectiveAt.getTime() <= BASELINE_AT.getTime(),
      );
      let created: UserAnalysisConfigVersion | null = null;
      if (!hasEpochBaseline) {
        const baselinePayload = configPayload({
          loadSources: profile?.loadSources ?? null,
        });
        created = await args.tx.userAnalysisConfigVersion.create({
          data: {
            userId: args.userId,
            version: nextVersion,
            effectiveAt: BASELINE_AT,
            source: `${args.source}_BASELINE`,
            fingerprint: fitnessTimelineFingerprint(baselinePayload),
            loadSources: baselinePayload.loadSources.join(','),
            altitudeOptimizationModel:
              baselinePayload.altitudeOptimizationModel,
            altitudeThreshold: baselinePayload.altitudeThreshold,
            defaultVdotSource: baselinePayload.defaultVdotSource,
            vo2maxCorrectionFactor: baselinePayload.vo2maxCorrectionFactor,
            heartRateZoneModel: baselinePayload.heartRateZoneModel,
            paceZoneModel: baselinePayload.paceZoneModel,
            powerZoneModel: baselinePayload.powerZoneModel,
          },
        });
        nextVersion += 1;
      }

      if (args.otherSettingsChanged) {
        return args.tx.userAnalysisConfigVersion.create({
          data: {
            userId: args.userId,
            version: nextVersion,
            effectiveAt: args.effectiveAt,
            source: args.source,
            fingerprint: fitnessTimelineFingerprint(payload),
            loadSources: loadSourcesCsv,
            altitudeOptimizationModel: payload.altitudeOptimizationModel,
            altitudeThreshold: payload.altitudeThreshold,
            defaultVdotSource: payload.defaultVdotSource,
            vo2maxCorrectionFactor: payload.vo2maxCorrectionFactor,
            heartRateZoneModel: payload.heartRateZoneModel,
            paceZoneModel: payload.paceZoneModel,
            powerZoneModel: payload.powerZoneModel,
          },
        });
      }

      return created ?? existingVersions[existingVersions.length - 1];
    }

    const latest = await args.tx.userAnalysisConfigVersion.findFirst({
      where: { userId: args.userId },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    return args.tx.userAnalysisConfigVersion.create({
      data: {
        userId: args.userId,
        version: (latest?.version ?? 0) + 1,
        effectiveAt: args.effectiveAt,
        source: args.source,
        fingerprint: fitnessTimelineFingerprint(payload),
        loadSources: loadSourcesCsv,
        altitudeOptimizationModel: payload.altitudeOptimizationModel,
        altitudeThreshold: payload.altitudeThreshold,
        defaultVdotSource: payload.defaultVdotSource,
        vo2maxCorrectionFactor: payload.vo2maxCorrectionFactor,
        heartRateZoneModel: payload.heartRateZoneModel,
        paceZoneModel: payload.paceZoneModel,
        powerZoneModel: payload.powerZoneModel,
      },
    });
  }

  async listAutoUpdateVersions(
    userId: string,
    effectiveTo: Date,
    tx?: PrismaTx,
  ) {
    return this.client(tx).userAutoUpdateConfigVersion.findMany({
      where: { userId, effectiveAt: { lte: effectiveTo } },
      orderBy: [{ metric: 'asc' }, { effectiveAt: 'asc' }, { version: 'asc' }],
    });
  }

  async resolveAutoUpdateAt(
    userId: string,
    metric: UserFitnessMetricType,
    at: Date,
    tx?: PrismaTx,
  ) {
    const row = await this.client(tx).userAutoUpdateConfigVersion.findFirst({
      where: { userId, metric, effectiveAt: { lte: at } },
      orderBy: [{ effectiveAt: 'desc' }, { version: 'desc' }],
      select: { enabled: true },
    });
    if (row) return row.enabled;
    return true;
  }

  async recordAutoUpdateVersion(args: {
    userId: string;
    metric: UserFitnessMetricType;
    enabled: boolean;
    effectiveAt: Date;
    source: string;
    tx: Prisma.TransactionClient;
  }) {
    const latest = await args.tx.userAutoUpdateConfigVersion.findFirst({
      where: { userId: args.userId, metric: args.metric },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    return args.tx.userAutoUpdateConfigVersion.create({
      data: {
        userId: args.userId,
        metric: args.metric,
        enabled: args.enabled,
        version: (latest?.version ?? 0) + 1,
        effectiveAt: args.effectiveAt,
        source: args.source,
        fingerprint: fitnessTimelineFingerprint({
          metric: args.metric,
          enabled: args.enabled,
        }),
      },
    });
  }

  private toResolved(row: UserAnalysisConfigVersion): ResolvedAnalysisConfig {
    return {
      versionId: row.id,
      version: row.version,
      effectiveAt: row.effectiveAt,
      fingerprint: row.fingerprint,
      ...configPayload(row),
    };
  }
}
