import {
  GARMIN_EXCLUDED_METRICS,
  healthDailyFactSource,
  isHealthDailyFactSource,
} from './health-fact-eligibility';
import {
  healthDailySemanticHash,
  healthProjectionFingerprint,
  isHealthSnapshotReady,
} from './health-projection-fingerprint';
import { AthleteStateUpdates } from '@/athlete-state/updates/athlete-state-updates.service';
import { ATHLETE_STATE_POLICY } from '@/athlete-state/athlete-state-policy';
import { AthleteStateUpdateSkipReason } from '@/athlete-state/updates/athlete-state-update.types';
import {
  STATE_UPDATE_HEALTH_METRICS,
  stateHealthFactChanged,
} from '@/athlete-state/updates/athlete-state-update-policy';
/**
 * 与 provider 无关的每日健康数据摄取和投影策略。
 *
 * Provider 事实在 `ExternalHealthSample` 中始终可以独立寻址。兼容事实先在同一
 * provider 内合并，再根据 provider 优先级选择每日投影；`sourceBreakdown` 会保留
 * 每个有效 provider 的结果。任何软删除都会触发确定性重建。
 */
import { randomUUID } from 'crypto';
import { setImmediate as yieldToLoop } from 'node:timers/promises';
import { Injectable } from '@nestjs/common';
import {
  HealthMetricType,
  Prisma,
  type HealthDataProvider,
} from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import {
  acquireHashtextAdvisoryXactLock,
  acquireHashtextAdvisoryXactLocks,
} from '@/prisma/hashtext-advisory-lock';
import type { PrismaClientSlice, PrismaTx } from '@/prisma/prisma-db';
import { HealthDataRepository } from './persistence/health-data.repository';
import { forEachWithConcurrency } from '@/utils/async-concurrency.util';
import { assertHealthMetricCandidate } from './health-metric-contract';
import {
  GARMIN_CONNECT_NAMESPACE,
  GARMIN_RETAINED_HEALTH_SUMMARY_TYPES,
  HEALTH_FACT_PROVIDERS,
  healthDataProviderPriority,
} from './health-data-provider-policy.port';

const HEALTH_CANDIDATE_INGEST_CONCURRENCY = 4;
const HEALTH_QUERY_CHUNK_SIZE = 500;
const HEALTH_SAMPLE_WRITE_CHUNK_SIZE = 250;
const HEALTH_DAILY_KEY_CHUNK_SIZE = 200;

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let offset = 0; offset < items.length; offset += size) {
    chunks.push(items.slice(offset, offset + size));
  }
  return chunks;
}

function dailyKeyId(key: { localDate: Date; metricType: string }): string {
  return `${key.localDate.toISOString().slice(0, 10)}|${key.metricType}`;
}

type ConsolidatedHealthEntry = NonNullable<
  ReturnType<typeof consolidateHealthCandidates>
>;

type PreviousDailyMetricSummary = {
  id: string;
  value: number | null;
  unit: string | null;
  timezone: string | null;
  selectedProvider: HealthDataProviderCode | null;
  sourceBreakdown: unknown;
  semanticVersion: number | null;
  semanticHash: string | null;
};

/**
 * Compute the deterministic daily projection payload, evidence, semantic hash,
 * and unchanged/revision flags shared by single-key and chunked rebuild paths.
 */
function computeDailyProjectionDecision(
  consolidated: ConsolidatedHealthEntry[],
  byProvider: ReadonlyMap<HealthDataProviderCode, StoredHealthCandidate[]>,
  previous: PreviousDailyMetricSummary | null | undefined,
) {
  consolidated.sort(
    (a, b) => b.priority - a.priority || a.provider.localeCompare(b.provider),
  );
  const selected = consolidated[0]!;
  const computedAt = new Date();
  const sourceBreakdown = Object.fromEntries(
    consolidated.map((entry) => [
      entry.provider,
      {
        inputFingerprint: healthProjectionFingerprint(
          byProvider.get(entry.provider) ?? [],
          false,
        ),
        value: entry.value,
        unit: entry.unit,
        sourceName: entry.sourceName,
        externalId: entry.externalId,
        priority: entry.priority,
        aggregation: entry.aggregation,
        candidateCount: entry.candidateCount,
        duplicateCandidateCount: entry.duplicateCandidateCount,
        lowerQualityCandidateCount: entry.lowerQualityCandidateCount,
        incompatibleCandidateCount: entry.incompatibleCandidateCount,
        overlapCandidateCount: entry.overlapCandidateCount,
        qualityRank: entry.qualityRank,
        sampleCount: entry.sampleCount,
        startTime: entry.startTime.toISOString(),
        endTime: entry.endTime.toISOString(),
        sourceNamespace: entry.sourceNamespace,
        updatedAt: computedAt.toISOString(),
      },
    ]),
  );
  const published = {
    value: selected.value,
    unit: selected.unit,
    timezone: selected.timezone,
    selectedProvider: selected.provider,
  };
  const status = 'AVAILABLE' as const;
  const evidence = {
    sourceIds: selected.contributingSources
      .flatMap((source) => (source.id ? [source.id] : []))
      .sort(),
    sourceFingerprint: healthProjectionFingerprint(
      selected.contributingSources,
      false,
    ),
    aggregation: selected.aggregation,
    startTime: new Date(
      Math.min(
        ...selected.contributingSources.map((source) =>
          source.startTime.valueOf(),
        ),
      ),
    ).toISOString(),
    endTime: new Date(
      Math.max(
        ...selected.contributingSources.map((source) =>
          source.endTime.valueOf(),
        ),
      ),
    ).toISOString(),
    comparabilityUnverified: consolidated.length > 1,
  };
  const semanticHash = healthDailySemanticHash({
    status,
    ...published,
    evidence,
  });
  const previousBreakdown = jsonObject(previous?.sourceBreakdown);
  const sameInputs =
    Object.keys(previousBreakdown).length === consolidated.length &&
    Object.entries(sourceBreakdown).every(
      ([provider, entry]) =>
        jsonObject(previousBreakdown[provider]).inputFingerprint ===
        entry.inputFingerprint,
    );
  const sameDecision = previous?.semanticHash === semanticHash;
  const unchanged = Boolean(
    previous &&
    sameDecision &&
    sameInputs &&
    previous.value === published.value &&
    previous.unit === published.unit &&
    previous.timezone === published.timezone &&
    previous.selectedProvider === published.selectedProvider,
  );
  return {
    selected,
    computedAt,
    sourceBreakdown,
    published,
    status,
    evidence,
    semanticHash,
    sameDecision,
    unchanged,
  };
}

/** 统一健康事实模型支持的 provider。 */
export type HealthDataProviderCode = HealthDataProvider;

const HEALTH_METRIC_TYPES = new Set<string>(Object.values(HealthMetricType));

function asHealthMetricType(metricType: string): HealthMetricType {
  if (!HEALTH_METRIC_TYPES.has(metricType)) {
    throw new Error(`Unsupported health metric: ${metricType}`);
  }
  return metricType as HealthMetricType;
}

function asHealthMetricTypes(
  metricTypes: readonly string[],
): HealthMetricType[] {
  return metricTypes.map(asHealthMetricType);
}

/** 每日合并及 provider 选优前的单条 provider 健康事实。 */
export type ExternalHealthMetricCandidate = {
  /** 来源 provider。 */
  provider: HealthDataProviderCode;
  /** 由 `health-metric-contract` 校验的规范每日指标代码。 */
  metricType: string;
  /** Provider 侧稳定标识，用于幂等 upsert。 */
  externalId: string;
  /** 使用 UTC 零点表示的数据库本地日期键。 */
  localDate: Date;
  /** 来源范围的绝对起始时刻，包含该时刻。 */
  startTime: Date;
  /** 来源范围的绝对结束时刻，不包含该时刻；point 可与起始时刻相同。 */
  endTime: Date;
  /** 使用 `unit` 表示的有限规范数值。 */
  value: number;
  /** 指标契约允许的规范单位。 */
  unit: string;
  /** 可选的所属第三方连接。 */
  connectionId?: string | null;
  /** 生成该事实的导入来源对象。 */
  sourceObjectId?: string | null;
  /** 生成该事实的规范 Health IR 快照。 */
  snapshotId?: string | null;
  /** 稳定的 provider、账号或导出范围。 */
  sourceNamespace?: string | null;
  /** 用于确定 `localDate` 的 IANA 时区。 */
  timezone?: string | null;
  /** 用于来源追踪的人类可读来源名称。 */
  sourceName?: string | null;
  /** 显式 provider 选优优先级；省略时使用 provider 默认策略。 */
  sourcePriority?: number | null;
  /** 合并语义，例如 `SUM`、`AVG`、`MIN`、`MAX` 或 `LATEST`。 */
  aggregation?: string | null;
  /** Provider 更新时间，用于确定性解决冲突。 */
  sourceUpdatedAt?: Date | null;
  /** 为审计保留的最小 provider payload，不复制整份导出数据。 */
  rawPayload?: Record<string, unknown> | null;
  /** 合并元数据，例如样本数、粒度和质量等级。 */
  metadata?: Record<string, unknown> | null;
  /** 对绝不能参与每日聚合的原始 point 设置为 `false`。 */
  projectToDaily?: boolean;
};

export type HealthSnapshotPublication = {
  snapshotId: string;
  /** Required snapshot revision checksum; missing or stale values fail publication. */
  canonicalChecksum: string;
  /** Complete current facts. An empty list withdraws every fact of this snapshot. */
  candidates: readonly ExternalHealthMetricCandidate[];
  /** Publication metadata for the already staged canonical snapshot. */
  manifest: Prisma.InputJsonObject;
};

function sampleIdentity(
  candidate: Pick<
    ExternalHealthMetricCandidate,
    'provider' | 'metricType' | 'externalId'
  >,
) {
  return JSON.stringify([
    candidate.provider,
    candidate.metricType,
    candidate.externalId,
  ]);
}

type DailyCandidateReplacement = {
  userId: string;
  provider: HealthDataProviderCode;
  connectionId?: string | null;
  localDate: Date;
  managedMetricTypes: string[];
  candidates: ExternalHealthMetricCandidate[];
  externalIdPrefix?: string;
  /** Absolute vendor revision for versioned daily reports; null means unknown. */
  sourceRevision?: Date | null;
  withdrawals?: Array<{ metricType: string; externalId: string }>;
};

function jsonObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function candidatePriority(candidate: ExternalHealthMetricCandidate) {
  return (
    candidate.sourcePriority ?? healthDataProviderPriority(candidate.provider)
  );
}

/** Provider 确定性合并所需的最小已存储事实结构。 */
type StoredHealthCandidate = {
  id?: string;
  snapshotId?: string | null;
  provider: HealthDataProviderCode;
  externalId: string;
  startTime: Date;
  endTime: Date;
  value: number | null;
  unit: string | null;
  timezone: string | null;
  sourceName: string | null;
  sourcePriority: number | null;
  sourceUpdatedAt?: Date | null;
  sourceNamespace: string | null;
  aggregation: string | null;
  metadata: unknown;
};

function sampleCount(metadata: unknown) {
  const value = Number(jsonObject(metadata).sampleCount);
  return Number.isFinite(value) && value > 0 ? value : 1;
}

function qualityRank(metadata: unknown) {
  const value = Number(jsonObject(metadata).qualityRank);
  return Number.isFinite(value) ? value : 0;
}

function compatibilityKey(candidate: StoredHealthCandidate) {
  return `${String(candidate.unit ?? '')
    .trim()
    .toLowerCase()}|${String(candidate.aggregation ?? 'LATEST').toUpperCase()}`;
}

/** 已计入的、排序且互不重叠的 epoch 毫秒范围。 */
type Coverage = Array<{ start: number; end: number }>;

function uncoveredDuration(start: number, end: number, coverage: Coverage) {
  if (end <= start) return 0;
  let uncovered = end - start;
  for (const interval of coverage) {
    uncovered -= Math.max(
      0,
      Math.min(end, interval.end) - Math.max(start, interval.start),
    );
  }
  return Math.max(0, uncovered);
}

function addCoverage(coverage: Coverage, start: number, end: number) {
  if (end <= start) return coverage;
  const merged: Coverage = [];
  let next = { start, end };
  for (const interval of coverage) {
    if (interval.end < next.start) {
      merged.push(interval);
    } else if (next.end < interval.start) {
      merged.push(next);
      next = interval;
    } else {
      next = {
        start: Math.min(next.start, interval.start),
        end: Math.max(next.end, interval.end),
      };
    }
  }
  merged.push(next);
  return merged;
}

/**
 * 合并同一 provider 内兼容的事实。
 *
 * 首先选择最高质量等级；随后校验单位和聚合语义兼容性，删除完全重复项。
 * 重叠的 SUM、DURATION、AVG 范围只贡献尚未覆盖的部分，最终数值由聚合语义决定。
 */
export function consolidateHealthCandidates(
  candidates: StoredHealthCandidate[],
) {
  const valid = candidates.filter(
    (candidate): candidate is StoredHealthCandidate & { value: number } =>
      candidate.value != null && Number.isFinite(candidate.value),
  );
  if (valid.length === 0) return null;
  const highestQualityRank = Math.max(
    ...valid.map((candidate) => qualityRank(candidate.metadata)),
  );
  const qualityCandidates = valid.filter(
    (candidate) => qualityRank(candidate.metadata) === highestQualityRank,
  );
  const compatibilityGroups = new Map<string, typeof qualityCandidates>();
  qualityCandidates.forEach((candidate) => {
    const key = compatibilityKey(candidate);
    const group = compatibilityGroups.get(key) ?? [];
    group.push(candidate);
    compatibilityGroups.set(key, group);
  });
  const compatible = [...compatibilityGroups.entries()].sort(
    ([leftKey, left], [rightKey, right]) =>
      right.reduce(
        (sum, candidate) => sum + sampleCount(candidate.metadata),
        0,
      ) -
        left.reduce(
          (sum, candidate) => sum + sampleCount(candidate.metadata),
          0,
        ) ||
      Math.max(...right.map((candidate) => candidate.endTime.valueOf())) -
        Math.max(...left.map((candidate) => candidate.endTime.valueOf())) ||
      right.length - left.length ||
      leftKey.localeCompare(rightKey),
  )[0]![1];
  const unique = new Map<string, (typeof valid)[number]>();
  [...compatible]
    .sort(
      (a, b) =>
        (b.sourcePriority ?? healthDataProviderPriority(b.provider)) -
          (a.sourcePriority ?? healthDataProviderPriority(a.provider)) ||
        (b.sourceUpdatedAt?.valueOf() ?? 0) -
          (a.sourceUpdatedAt?.valueOf() ?? 0) ||
        a.externalId.localeCompare(b.externalId),
    )
    .forEach((candidate) => {
      const identity = [
        candidate.startTime.toISOString(),
        candidate.endTime.toISOString(),
        candidate.value,
        candidate.unit,
        candidate.aggregation,
      ].join('|');
      if (!unique.has(identity)) unique.set(identity, candidate);
    });
  const deduplicated = [...unique.values()];
  const aggregation = String(
    deduplicated[0]?.aggregation ?? 'LATEST',
  ).toUpperCase();
  let overlapCandidateCount = 0;
  let contributions = deduplicated.map((candidate) => ({
    candidate,
    ratio: 1,
  }));
  if (
    aggregation === 'SUM' ||
    aggregation === 'DURATION' ||
    aggregation === 'AVG'
  ) {
    contributions = [];
    let coverage: Coverage = [];
    for (const candidate of [...deduplicated].sort(
      (a, b) =>
        sampleCount(b.metadata) - sampleCount(a.metadata) ||
        b.endTime.valueOf() -
          b.startTime.valueOf() -
          (a.endTime.valueOf() - a.startTime.valueOf()) ||
        b.endTime.valueOf() - a.endTime.valueOf() ||
        a.externalId.localeCompare(b.externalId),
    )) {
      const start = candidate.startTime.valueOf();
      const end = candidate.endTime.valueOf();
      const duration = end - start;
      const ratio =
        duration > 0 ? uncoveredDuration(start, end, coverage) / duration : 1;
      if (ratio < 1) overlapCandidateCount += 1;
      if (ratio > 0) contributions.push({ candidate, ratio });
      coverage = addCoverage(coverage, start, end);
    }
  }
  const retained = contributions.map((entry) => entry.candidate);
  const ordered = retained.sort(
    (a, b) =>
      a.endTime.valueOf() - b.endTime.valueOf() ||
      (a.sourceUpdatedAt?.valueOf() ?? 0) -
        (b.sourceUpdatedAt?.valueOf() ?? 0) ||
      a.externalId.localeCompare(b.externalId),
  );
  const latest = ordered.at(-1)!;
  let value: number;
  switch (aggregation) {
    case 'SUM':
    case 'DURATION':
      value = contributions.reduce(
        (sum, entry) => sum + entry.candidate.value * entry.ratio,
        0,
      );
      break;
    case 'AVG': {
      const weighted = contributions.reduce(
        (result, entry) => {
          const weight = sampleCount(entry.candidate.metadata) * entry.ratio;
          return {
            total: result.total + entry.candidate.value * weight,
            weight: result.weight + weight,
          };
        },
        { total: 0, weight: 0 },
      );
      value = weighted.total / weighted.weight;
      break;
    }
    case 'MIN':
      value = Math.min(...retained.map((candidate) => candidate.value));
      break;
    case 'MAX':
      value = Math.max(...retained.map((candidate) => candidate.value));
      break;
    case 'SCORE':
    case 'LATEST':
    default:
      value = latest.value;
      break;
  }
  return {
    contributingSources:
      aggregation === 'LATEST' || aggregation === 'SCORE' ? [latest] : retained,
    provider: latest.provider,
    value,
    unit: latest.unit,
    timezone: latest.timezone,
    sourceName: latest.sourceName,
    priority: Math.max(
      ...retained.map(
        (candidate) =>
          candidate.sourcePriority ??
          healthDataProviderPriority(candidate.provider),
      ),
    ),
    aggregation,
    candidateCount: retained.length,
    duplicateCandidateCount: compatible.length - deduplicated.length,
    lowerQualityCandidateCount: valid.length - qualityCandidates.length,
    incompatibleCandidateCount: qualityCandidates.length - compatible.length,
    overlapCandidateCount,
    qualityRank: highestQualityRank,
    sampleCount: contributions.reduce(
      (sum, entry) => sum + sampleCount(entry.candidate.metadata) * entry.ratio,
      0,
    ),
    startTime: new Date(
      Math.min(...retained.map((candidate) => candidate.startTime.valueOf())),
    ),
    endTime: new Date(
      Math.max(...retained.map((candidate) => candidate.endTime.valueOf())),
    ),
    sourceNamespace: latest.sourceNamespace,
    externalId: latest.externalId,
  };
}

/** 存储来源事实，并确定性维护每日投影。 */
@Injectable()
export class HealthDataIngestService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly health: HealthDataRepository,
    private readonly stateUpdates: AthleteStateUpdates,
  ) {}

  /** 可由 PrismaService 或事务共同使用的 upsert 实现。 */
  private async upsertExternalSampleWith(
    db: PrismaClientSlice<'externalHealthSample'>,
    args: {
      userId: string;
      candidate: ExternalHealthMetricCandidate;
    },
  ) {
    const { candidate } = args;
    const data = this.sampleData(args.userId, candidate);
    const { userId, provider, metricType, externalId, ...values } = data;
    return this.health.samples(db).upsert({
      where: {
        userId_provider_metricType_externalId: {
          userId,
          provider,
          metricType,
          externalId,
        },
      },
      create: data,
      update: { ...values, deletedAt: null },
      select: {
        id: true,
        dailyMetricId: true,
      },
    });
  }

  private sampleData(userId: string, candidate: ExternalHealthMetricCandidate) {
    const contract = assertHealthMetricCandidate(candidate);
    return {
      userId,
      provider: candidate.provider,
      connectionId: candidate.connectionId ?? null,
      sourceObjectId: candidate.sourceObjectId ?? null,
      snapshotId: candidate.snapshotId ?? null,
      sourceNamespace: candidate.sourceNamespace ?? null,
      metricType: asHealthMetricType(candidate.metricType),
      externalId: candidate.externalId,
      startTime: candidate.startTime,
      endTime: candidate.endTime,
      localDate: candidate.localDate,
      timezone: candidate.timezone ?? null,
      value: candidate.value,
      unit: candidate.unit,
      sourceName: candidate.sourceName ?? null,
      sourcePriority: candidatePriority(candidate),
      aggregation: contract.aggregation,
      sourceUpdatedAt: candidate.sourceUpdatedAt ?? null,
      projectToDaily: candidate.projectToDaily !== false,
      rawPayload:
        candidate.rawPayload == null
          ? Prisma.DbNull
          : (candidate.rawPayload as Prisma.InputJsonValue),
      metadata:
        candidate.metadata == null
          ? Prisma.DbNull
          : (candidate.metadata as Prisma.InputJsonValue),
    };
  }

  /** 校验并幂等 upsert 单条 provider 事实，但不执行投影。 */
  async upsertExternalSample(args: {
    userId: string;
    candidate: ExternalHealthMetricCandidate;
  }) {
    if (
      !isHealthDailyFactSource(args.candidate) ||
      args.candidate.projectToDaily === false
    )
      return this.upsertExternalSampleWith(this.prisma, args);
    return this.health.runDailyPublicationTransaction(
      args.userId,
      (tx) => this.upsertExternalSampleWith(tx, args),
      { retryOnLockBusy: true },
    );
  }

  /**
   * 根据全部有效且具备投影资格的事实，重建一个用户、日期、指标投影。
   * 操作会按用户和指标键在事务内串行执行。
   */
  async rebuildDailyMetric(
    args: {
      userId: string;
      localDate: Date;
      metricType: string;
    },
    db?: PrismaTx,
  ) {
    if (!db) {
      return this.health.withDailyLockRetry(() =>
        this.health.runTransaction((tx) => this.rebuildDailyMetric(args, tx), {
          timeout: 30_000,
        }),
      );
    }
    await this.health.lockDailyUser(db, args.userId);
    return this.rebuildLockedDailyMetric(args, db);
  }

  private async rebuildLockedDailyMetric(
    args: { userId: string; localDate: Date; metricType: string },
    db: PrismaTx,
  ) {
    await acquireHashtextAdvisoryXactLock(
      db,
      `health-daily|${args.userId}|${args.localDate.toISOString().slice(0, 10)}|${args.metricType}`,
    );
    const identity = {
      userId: args.userId,
      date: args.localDate,
      metricType: asHealthMetricType(args.metricType),
    };
    const where = { userId_date_metricType: identity };
    const previous = await this.health.dailyMetrics(db).findUnique({ where });
    const candidates = await this.health.samples(db).findMany({
      where: {
        ...healthDailyFactSource,
        userId: identity.userId,
        localDate: identity.date,
        metricType: identity.metricType,
        projectToDaily: true,
        value: { not: null },
        OR: [
          { deletedAt: null },
          ...(previous
            ? [
                {
                  dailyMetricId: previous.id,
                  snapshotId: { not: null },
                  deletedAt: { not: null },
                },
              ]
            : []),
        ],
      },
      select: {
        id: true,
        deletedAt: true,
        snapshotId: true,
        snapshot: { select: { manifest: true } },
        provider: true,
        externalId: true,
        startTime: true,
        endTime: true,
        value: true,
        unit: true,
        timezone: true,
        sourceName: true,
        sourcePriority: true,
        sourceUpdatedAt: true,
        sourceNamespace: true,
        aggregation: true,
        metadata: true,
      },
    });
    if (candidates.some((candidate) => !isHealthSnapshotReady(candidate))) {
      return { selectedProvider: null };
    }
    const byProvider = new Map<
      HealthDataProviderCode,
      StoredHealthCandidate[]
    >();
    candidates.forEach((candidate) => {
      if (candidate.deletedAt) return;
      const values = byProvider.get(candidate.provider) ?? [];
      values.push(candidate);
      byProvider.set(candidate.provider, values);
    });
    const consolidated = [...byProvider.values()]
      .map(consolidateHealthCandidates)
      .filter((value): value is NonNullable<typeof value> => Boolean(value));
    const relevant = STATE_UPDATE_HEALTH_METRICS.has(args.metricType);
    if (consolidated.length === 0) {
      if (previous && previous.value != null) {
        const status = 'WITHDRAWN' as const;
        const semanticHash = healthDailySemanticHash({ status });
        const version = (previous.semanticVersion ?? 0) + 1;
        await this.health.dailyMetrics(db).update({
          where,
          data: {
            value: null,
            unit: null,
            timezone: null,
            selectedProvider: null,
            sourceBreakdown: Prisma.DbNull,
            computedAt: new Date(),
            semanticHash,
            semanticVersion: version,
            revisions: { create: { status, semanticHash, version } },
          },
        });
        await this.health.samples(db).updateMany({
          where: { dailyMetricId: previous.id },
          data: { dailyMetricId: null },
        });
        if (relevant) {
          await this.stateUpdates.requestUpdate(
            {
              userId: args.userId,
              triggerType: 'HEALTH_FACT_CHANGED',
              healthDate: args.localDate,
              triggerRef: `${args.localDate.toISOString().slice(0, 10)}:${args.metricType}`,
            },
            db,
          );
        }
      }
      return { selectedProvider: null };
    }
    const decision = computeDailyProjectionDecision(
      consolidated,
      byProvider,
      previous,
    );
    const {
      selected,
      computedAt,
      sourceBreakdown,
      published,
      status,
      evidence,
      semanticHash,
      sameDecision,
      unchanged,
    } = decision;
    const data = {
      ...published,
      sourceBreakdown: sourceBreakdown as Prisma.InputJsonValue,
      computedAt,
    };
    const version = {
      ...published,
      status,
      evidence,
      semanticHash,
      version: (previous?.semanticVersion ?? 0) + 1,
    };
    const publication = {
      semanticVersion: version.version,
      semanticHash,
      revisions: { create: version },
    };
    const dailyMetric =
      unchanged && previous
        ? previous
        : await this.health.dailyMetrics(db).upsert({
            where,
            create: { ...identity, ...data, ...publication },
            update: {
              ...data,
              ...(sameDecision ? {} : publication),
            },
          });
    if (dailyMetric?.id) {
      await this.health.samples(db).updateMany({
        where: {
          userId: args.userId,
          localDate: args.localDate,
          metricType: asHealthMetricType(args.metricType),
          OR: [
            { projectToDaily: false },
            { deletedAt: { not: null } },
            { NOT: healthDailyFactSource },
          ],
        },
        data: { dailyMetricId: null },
      });
      await this.health.samples(db).updateMany({
        where: {
          userId: args.userId,
          localDate: args.localDate,
          metricType: asHealthMetricType(args.metricType),
          ...healthDailyFactSource,
          deletedAt: null,
          projectToDaily: true,
        },
        data: { dailyMetricId: dailyMetric.id },
      });
    }
    if (relevant && stateHealthFactChanged(previous, dailyMetric)) {
      await this.stateUpdates.requestUpdate(
        {
          userId: args.userId,
          triggerType: 'HEALTH_FACT_CHANGED',
          healthDate: args.localDate,
          triggerRef: `${args.localDate.toISOString().slice(0, 10)}:${args.metricType}`,
        },
        db,
      );
    }
    return { selectedProvider: selected.provider };
  }

  /**
   * Publish one bounded batch after staging series and sessions. An exception
   * rolls back every READY transition, withdrawal and projection together.
   */
  async publishSnapshotBatch(args: {
    userId: string;
    snapshots: readonly HealthSnapshotPublication[];
    afterPublish?: (tx: PrismaTx) => Promise<void>;
  }) {
    const { userId, snapshots } = args;
    if (!snapshots.length)
      return { sampleCount: 0, deletedCount: 0, rebuiltCount: 0 };
    const ids = snapshots.map((s) => s.snapshotId);
    if (new Set<string>(ids).size !== ids.length)
      throw new Error('Duplicate health snapshot in publication batch');
    if (
      ids.length > 1000 ||
      snapshots.reduce((n, s) => n + s.candidates.length, 0) > 5000
    )
      throw new Error('Health snapshot batch exceeds publication limit');
    if (
      snapshots.some(
        (s) =>
          typeof s.canonicalChecksum !== 'string' ||
          s.canonicalChecksum.trim().length === 0,
      )
    )
      throw new Error(
        'Health snapshot publication conflict: canonicalChecksum is required',
      );
    const result = await this.health.runDailyPublicationTransaction(
      userId,
      async (tx) => {
        const lockedSnapshots = await this.health.lockSnapshots(tx, ids);
        const lockedById = new Map<string, (typeof lockedSnapshots)[number]>(
          lockedSnapshots.map((s) => [s.id, s]),
        );
        if (
          lockedSnapshots.length !== ids.length ||
          lockedSnapshots.some((s) => s.userId !== userId)
        )
          throw new Error('Invalid health snapshot batch');
        for (const publication of snapshots) {
          const locked = lockedById.get(publication.snapshotId);
          if (
            !locked ||
            locked.canonicalChecksum !== publication.canonicalChecksum
          ) {
            throw new Error('Health snapshot publication conflict');
          }
        }
        const sourceIds = new Map<string, string>(
          lockedSnapshots.map((s) => [s.id, s.sourceObjectId]),
        );
        const incoming = new Map<string, ExternalHealthMetricCandidate>();
        for (const { snapshotId, candidates } of snapshots) {
          const sourceObjectId = sourceIds.get(snapshotId)!;
          for (const candidate of candidates) {
            const key = sampleIdentity(candidate);
            if (
              (candidate.snapshotId && candidate.snapshotId !== snapshotId) ||
              (candidate.sourceObjectId &&
                candidate.sourceObjectId !== sourceObjectId) ||
              (incoming.has(key) &&
                incoming.get(key)!.snapshotId !== snapshotId)
            )
              throw new Error('Health candidate outside snapshot scope');
            incoming.set(key, { ...candidate, snapshotId, sourceObjectId });
          }
        }
        const samples = this.health.samples(tx);
        const previous: Array<{
          id: string;
          provider: HealthDataProvider;
          metricType: HealthMetricType;
          externalId: string;
          snapshotId: string | null;
          localDate: Date;
          deletedAt: Date | null;
          projectToDaily: boolean;
          dailyMetricId: string | null;
        }> = [];
        for (const idChunk of chunkArray(ids, HEALTH_QUERY_CHUNK_SIZE)) {
          const rows = await samples.findMany({
            where: { userId, snapshotId: { in: idChunk } },
            select: {
              id: true,
              provider: true,
              metricType: true,
              externalId: true,
              snapshotId: true,
              localDate: true,
              deletedAt: true,
              projectToDaily: true,
              dailyMetricId: true,
            },
          });
          previous.push(...rows);
        }
        const keys: Array<{ localDate: Date; metricType: string }> = [];
        const existing = new Map<string, (typeof previous)[number]>(
          previous.map((fact) => [sampleIdentity(fact), fact]),
        );
        const retired: string[] = [];
        const previousDailyMetricIds = new Set<string>();
        for (const fact of previous) {
          if (fact.dailyMetricId) {
            previousDailyMetricIds.add(fact.dailyMetricId);
          }
          if (!fact.deletedAt && !incoming.has(sampleIdentity(fact)))
            retired.push(fact.id);
          if (
            fact.dailyMetricId ||
            (!fact.deletedAt &&
              fact.projectToDaily &&
              isHealthDailyFactSource(fact))
          )
            keys.push({
              localDate: fact.localDate,
              metricType: fact.metricType,
            });
        }
        // Resolve every previously linked dailyMetric before retirement/updates
        // so moved or empty-snapshot-withdrawn dates (D1) are always rebuilt.
        if (previousDailyMetricIds.size > 0) {
          for (const metricIdChunk of chunkArray(
            [...previousDailyMetricIds],
            HEALTH_QUERY_CHUNK_SIZE,
          )) {
            const previousMetrics = await this.health
              .dailyMetrics(tx)
              .findMany({
                where: { userId, id: { in: metricIdChunk } },
                select: { date: true, metricType: true },
              });
            for (const metric of previousMetrics) {
              keys.push({
                localDate: metric.date,
                metricType: String(metric.metricType),
              });
            }
          }
        }
        if (retired.length) {
          const retiredAt = new Date();
          for (const retiredChunk of chunkArray(
            retired,
            HEALTH_QUERY_CHUNK_SIZE,
          )) {
            await samples.updateMany({
              where: { userId, id: { in: retiredChunk } },
              data: { deletedAt: retiredAt },
            });
          }
        }
        const created: Prisma.ExternalHealthSampleCreateManyInput[] = [];
        const updated: Array<{
          id: string;
          candidate: ExternalHealthMetricCandidate;
        }> = [];
        for (const [key, candidate] of incoming) {
          const stored = existing.get(key);
          if (stored && stored.snapshotId !== candidate.snapshotId)
            throw new Error('Health candidate belongs to another snapshot');
          if (stored) {
            updated.push({ id: stored.id, candidate });
          } else {
            created.push(this.sampleData(userId, candidate));
          }
          if (
            candidate.projectToDaily !== false &&
            isHealthDailyFactSource(candidate)
          )
            keys.push({
              localDate: candidate.localDate,
              metricType: candidate.metricType,
            });
        }
        if (updated.length) {
          await this.bulkUpdateExternalSamples(tx, userId, updated);
        }
        for (const createChunk of chunkArray(
          created,
          HEALTH_SAMPLE_WRITE_CHUNK_SIZE,
        )) {
          await samples.createMany({ data: createChunk });
        }
        const manifests = snapshots.map(
          ({ snapshotId, canonicalChecksum, manifest }) => ({
            id: snapshotId,
            checksum: canonicalChecksum,
            manifest: { ...manifest, status: 'READY' },
          }),
        );
        const published = await tx.$executeRaw`
          UPDATE t_canonical_health_snapshot AS s
          SET manifest = m.manifest, updated_at = (clock_timestamp() AT TIME ZONE 'UTC')
          FROM jsonb_to_recordset(${JSON.stringify(manifests)}::jsonb) AS m(id text, checksum text, manifest jsonb)
          WHERE s.user_id = ${userId}
            AND s.id = m.id
            AND m.checksum IS NOT NULL
            AND m.checksum = s.canonical_checksum
        `;
        if (published !== manifests.length)
          throw new Error('Health snapshot publication conflict');
        const rebuilt = await this.rebuildDailyKeys({ userId, keys }, tx);
        await args.afterPublish?.(tx);
        return {
          sampleCount: incoming.size,
          deletedCount: retired.length,
          ...rebuilt,
        };
      },
    );
    await yieldToLoop();
    return result;
  }

  private async bulkUpdateExternalSamples(
    tx: PrismaTx,
    userId: string,
    items: ReadonlyArray<{
      id: string;
      candidate: ExternalHealthMetricCandidate;
    }>,
  ) {
    if (typeof tx.$executeRaw !== 'function') {
      for (const item of items) {
        await this.upsertExternalSampleWith(tx, {
          userId,
          candidate: item.candidate,
        });
      }
      return;
    }
    for (const chunk of chunkArray(items, HEALTH_SAMPLE_WRITE_CHUNK_SIZE)) {
      const payload = chunk.map(({ id, candidate }) => {
        const contract = assertHealthMetricCandidate(candidate);
        return {
          id,
          connection_id: candidate.connectionId ?? null,
          source_object_id: candidate.sourceObjectId ?? null,
          snapshot_id: candidate.snapshotId ?? null,
          source_namespace: candidate.sourceNamespace ?? null,
          start_time: candidate.startTime.toISOString(),
          end_time: candidate.endTime.toISOString(),
          local_date: candidate.localDate.toISOString().slice(0, 10),
          timezone: candidate.timezone ?? null,
          value: candidate.value,
          unit: candidate.unit,
          source_name: candidate.sourceName ?? null,
          source_priority: candidatePriority(candidate),
          aggregation: contract.aggregation,
          source_updated_at: candidate.sourceUpdatedAt
            ? candidate.sourceUpdatedAt.toISOString()
            : null,
          project_to_daily: candidate.projectToDaily !== false,
          raw_payload: candidate.rawPayload ?? null,
          metadata: candidate.metadata ?? null,
        };
      });
      await tx.$executeRaw`
        UPDATE t_external_health_sample AS s
        SET
          connection_id = u.connection_id,
          source_object_id = u.source_object_id,
          snapshot_id = u.snapshot_id,
          source_namespace = u.source_namespace,
          start_time = (u.start_time::timestamptz AT TIME ZONE 'UTC'),
          end_time = (u.end_time::timestamptz AT TIME ZONE 'UTC'),
          local_date = u.local_date::date,
          timezone = u.timezone,
          value = u.value,
          unit = u.unit,
          source_name = u.source_name,
          source_priority = u.source_priority,
          aggregation = u.aggregation,
          source_updated_at = CASE
            WHEN u.source_updated_at IS NULL THEN NULL
            ELSE (u.source_updated_at::timestamptz AT TIME ZONE 'UTC')
          END,
          project_to_daily = u.project_to_daily,
          raw_payload = u.raw_payload,
          metadata = u.metadata,
          deleted_at = NULL,
          updated_at = (clock_timestamp() AT TIME ZONE 'UTC')
        FROM jsonb_to_recordset(${JSON.stringify(payload)}::jsonb) AS u(
          id text,
          connection_id text,
          source_object_id text,
          snapshot_id text,
          source_namespace text,
          start_time text,
          end_time text,
          local_date text,
          timezone text,
          value double precision,
          unit text,
          source_name text,
          source_priority integer,
          aggregation text,
          source_updated_at text,
          project_to_daily boolean,
          raw_payload jsonb,
          metadata jsonb
        )
        WHERE s.user_id = ${userId} AND s.id = u.id
      `;
    }
  }

  /** 对多个每日指标键去重并确定性重建。 */
  async rebuildDailyMetrics(
    args: {
      userId: string;
      keys: Array<{ localDate: Date; metricType: string }>;
    },
    db?: PrismaTx,
  ) {
    if (db && args.keys.length)
      await this.health.lockDailyUser(db, args.userId);
    return this.rebuildDailyKeys(args, db);
  }

  private async rebuildDailyKeys(
    args: {
      userId: string;
      keys: Array<{ localDate: Date; metricType: string }>;
    },
    db?: PrismaTx,
  ) {
    const unique = new Map<string, { localDate: Date; metricType: string }>();
    args.keys.forEach((key) => {
      unique.set(dailyKeyId(key), key);
    });
    const orderedKeys = [...unique.values()].sort(
      (left, right) =>
        left.localDate.valueOf() - right.localDate.valueOf() ||
        left.metricType.localeCompare(right.metricType),
    );
    if (!orderedKeys.length) {
      return { rebuiltCount: 0 };
    }
    if (orderedKeys.length === 1) {
      const identity = { userId: args.userId, ...orderedKeys[0]! };
      if (db) await this.rebuildLockedDailyMetric(identity, db);
      else await this.rebuildDailyMetric(identity);
      return { rebuiltCount: 1 };
    }
    const chunks = chunkArray(orderedKeys, HEALTH_DAILY_KEY_CHUNK_SIZE);
    const changedStateKeys: Array<{ localDate: Date; metricType: string }> = [];
    if (db) {
      for (const chunk of chunks) {
        const chunkChanged = await this.rebuildLockedDailyMetricChunk(
          { userId: args.userId, keys: chunk },
          db,
        );
        changedStateKeys.push(...chunkChanged);
      }
      await this.requestDeferredStateUpdates(args.userId, changedStateKeys, db);
      return { rebuiltCount: orderedKeys.length };
    }
    for (let index = 0; index < chunks.length; index += 1) {
      const chunk = chunks[index]!;
      const chunkChanged = await this.health.withDailyLockRetry(() =>
        this.health.runTransaction(
          async (tx) => {
            await this.health.lockDailyUser(tx, args.userId);
            return this.rebuildLockedDailyMetricChunk(
              { userId: args.userId, keys: chunk },
              tx,
            );
          },
          { timeout: 30_000 },
        ),
      );
      changedStateKeys.push(...chunkChanged);
      if (index + 1 < chunks.length) await yieldToLoop();
    }
    await this.requestDeferredStateUpdates(args.userId, changedStateKeys);
    return { rebuiltCount: orderedKeys.length };
  }

  /**
   * Trigger Athlete State update once after all chunks complete, trying the
   * newest changed dates within the evidence window first.
   */
  private async requestDeferredStateUpdates(
    userId: string,
    changedStateKeys: ReadonlyArray<{ localDate: Date; metricType: string }>,
    db?: PrismaTx,
  ): Promise<void> {
    if (!changedStateKeys.length) return;
    const nowMs = Date.now();
    const windowStartMs =
      nowMs - (ATHLETE_STATE_POLICY.physiologyDays + 2) * 86_400_000;
    const windowEndMs = nowMs + 2 * 86_400_000;
    const recentByDate = new Map<
      string,
      { localDate: Date; metricType: string }
    >();
    for (const item of changedStateKeys) {
      const ts = item.localDate.valueOf();
      if (ts < windowStartMs || ts > windowEndMs) continue;
      const dateKey = item.localDate.toISOString().slice(0, 10);
      if (!recentByDate.has(dateKey)) {
        recentByDate.set(dateKey, item);
      }
    }
    const recentOrdered = [...recentByDate.values()].sort(
      (left, right) => right.localDate.valueOf() - left.localDate.valueOf(),
    );
    for (const item of recentOrdered) {
      const outcome = await this.stateUpdates.requestUpdate(
        {
          userId,
          triggerType: 'HEALTH_FACT_CHANGED',
          healthDate: item.localDate,
          triggerRef: `${item.localDate.toISOString().slice(0, 10)}:${item.metricType}`,
        },
        db,
      );
      if (
        !outcome ||
        outcome.status !== 'SKIPPED' ||
        outcome.reason !== AthleteStateUpdateSkipReason.OUTSIDE_EVIDENCE_WINDOW
      ) {
        break;
      }
    }
  }

  /**
   * Set-based rebuild for one bounded chunk of daily keys (<= 200 keys per
   * chunk) so large historical imports (e.g. 5,000 new daily keys) stay far
   * below PostgreSQL's 65,535 bind-parameter cap and 30s transaction timeout.
   */
  private async rebuildLockedDailyMetricChunk(
    args: {
      userId: string;
      keys: ReadonlyArray<{ localDate: Date; metricType: string }>;
    },
    db: PrismaTx,
  ): Promise<Array<{ localDate: Date; metricType: string }>> {
    const canBatchWrite =
      typeof db.$executeRaw === 'function' &&
      typeof this.health.dailyMetrics(db)?.createMany === 'function' &&
      typeof this.health.dailyMetricRevisions(db)?.createMany === 'function';
    if (!canBatchWrite) {
      for (const key of args.keys) {
        await this.rebuildLockedDailyMetric(
          { userId: args.userId, ...key },
          db,
        );
      }
      return [];
    }

    await acquireHashtextAdvisoryXactLocks(
      db,
      args.keys.map(
        (key) =>
          `health-daily|${args.userId}|${key.localDate.toISOString().slice(0, 10)}|${key.metricType}`,
      ),
    );

    const keySet = new Set<string>(args.keys.map(dailyKeyId));
    const uniqueDateMap = new Map<string, Date>();
    const uniqueMetricTypes = new Set<HealthMetricType>();
    for (const key of args.keys) {
      const dateStr = key.localDate.toISOString().slice(0, 10);
      if (!uniqueDateMap.has(dateStr)) {
        uniqueDateMap.set(dateStr, key.localDate);
      }
      uniqueMetricTypes.add(asHealthMetricType(key.metricType));
    }
    const chunkDates = [...uniqueDateMap.values()];
    const chunkMetricTypes = [...uniqueMetricTypes];

    const previousRows = await this.health.dailyMetrics(db).findMany({
      where: {
        userId: args.userId,
        date: { in: chunkDates },
        metricType: { in: chunkMetricTypes },
      },
    });
    const previousByKey = new Map<string, (typeof previousRows)[number]>();
    for (const row of previousRows) {
      const id = `${row.date.toISOString().slice(0, 10)}|${row.metricType}`;
      if (keySet.has(id)) {
        previousByKey.set(id, row);
      }
    }

    const previousIds: string[] = [];
    for (const key of args.keys) {
      const prev = previousByKey.get(dailyKeyId(key));
      if (prev) previousIds.push(prev.id);
    }

    const allCandidates = await this.health.samples(db).findMany({
      where: {
        ...healthDailyFactSource,
        userId: args.userId,
        localDate: { in: chunkDates },
        metricType: { in: chunkMetricTypes },
        projectToDaily: true,
        value: { not: null },
        OR: [
          { deletedAt: null },
          ...(previousIds.length > 0
            ? [
                {
                  dailyMetricId: { in: previousIds },
                  snapshotId: { not: null },
                  deletedAt: { not: null },
                },
              ]
            : []),
        ],
      },
      select: {
        id: true,
        localDate: true,
        metricType: true,
        deletedAt: true,
        dailyMetricId: true,
        snapshotId: true,
        snapshot: { select: { manifest: true } },
        provider: true,
        externalId: true,
        startTime: true,
        endTime: true,
        value: true,
        unit: true,
        timezone: true,
        sourceName: true,
        sourcePriority: true,
        sourceUpdatedAt: true,
        sourceNamespace: true,
        aggregation: true,
        metadata: true,
      },
    });

    const candidatesByKey = new Map<string, typeof allCandidates>();
    for (const candidate of allCandidates) {
      const id = `${candidate.localDate.toISOString().slice(0, 10)}|${candidate.metricType}`;
      if (!keySet.has(id)) continue;
      if (candidate.deletedAt) {
        const prev = previousByKey.get(id);
        if (!prev || candidate.dailyMetricId !== prev.id) continue;
      }
      const list = candidatesByKey.get(id) ?? [];
      list.push(candidate);
      candidatesByKey.set(id, list);
    }

    const createdDailyMetrics: Prisma.UserDailyHealthMetricCreateManyInput[] =
      [];
    const updatedDailyMetrics: Array<{
      id: string;
      value: number | null;
      unit: string | null;
      timezone: string | null;
      selected_provider: string | null;
      source_breakdown: Record<string, unknown> | null;
      computed_at: string;
      semantic_hash: string;
      semantic_version: number;
    }> = [];
    const newRevisions: Prisma.HealthDailyFactRevisionCreateManyInput[] = [];
    const unlinkDailyMetricIds: string[] = [];
    const availableLinks: Array<{
      local_date: string;
      metric_type: string;
      daily_metric_id: string;
    }> = [];
    const changedStateKeys: Array<{ localDate: Date; metricType: string }> = [];

    for (const key of args.keys) {
      const keyId = dailyKeyId(key);
      const metricType = asHealthMetricType(key.metricType);
      const previous = previousByKey.get(keyId) ?? null;
      const candidates = candidatesByKey.get(keyId) ?? [];
      if (candidates.some((candidate) => !isHealthSnapshotReady(candidate))) {
        continue;
      }
      const byProvider = new Map<
        HealthDataProviderCode,
        StoredHealthCandidate[]
      >();
      for (const candidate of candidates) {
        if (candidate.deletedAt) continue;
        const values = byProvider.get(candidate.provider) ?? [];
        values.push(candidate);
        byProvider.set(candidate.provider, values);
      }
      const consolidated = [...byProvider.values()]
        .map(consolidateHealthCandidates)
        .filter((value): value is NonNullable<typeof value> => Boolean(value));
      const relevant = STATE_UPDATE_HEALTH_METRICS.has(key.metricType);

      if (consolidated.length === 0) {
        if (previous && previous.value != null) {
          const status = 'WITHDRAWN' as const;
          const semanticHash = healthDailySemanticHash({ status });
          const version = (previous.semanticVersion ?? 0) + 1;
          const computedAt = new Date();
          updatedDailyMetrics.push({
            id: previous.id,
            value: null,
            unit: null,
            timezone: null,
            selected_provider: null,
            source_breakdown: null,
            computed_at: computedAt.toISOString(),
            semantic_hash: semanticHash,
            semantic_version: version,
          });
          newRevisions.push({
            dailyMetricId: previous.id,
            status,
            semanticHash,
            version,
          });
          unlinkDailyMetricIds.push(previous.id);
          if (relevant) {
            changedStateKeys.push(key);
          }
        }
        continue;
      }

      const {
        computedAt,
        sourceBreakdown,
        published,
        status,
        evidence,
        semanticHash,
        sameDecision,
        unchanged,
      } = computeDailyProjectionDecision(consolidated, byProvider, previous);

      let dailyMetricId: string;
      if (unchanged && previous) {
        dailyMetricId = previous.id;
      } else if (!previous) {
        dailyMetricId = randomUUID();
        createdDailyMetrics.push({
          id: dailyMetricId,
          userId: args.userId,
          date: key.localDate,
          metricType,
          ...published,
          sourceBreakdown: sourceBreakdown as Prisma.InputJsonValue,
          computedAt,
          semanticVersion: 1,
          semanticHash,
        });
        newRevisions.push({
          dailyMetricId,
          version: 1,
          status,
          semanticHash,
          ...published,
          evidence: evidence as Prisma.InputJsonValue,
        });
        if (relevant && stateHealthFactChanged(null, published)) {
          changedStateKeys.push(key);
        }
      } else {
        dailyMetricId = previous.id;
        const nextVersion = sameDecision
          ? previous.semanticVersion
          : (previous.semanticVersion ?? 0) + 1;
        const nextHash = sameDecision
          ? (previous.semanticHash ?? semanticHash)
          : semanticHash;
        updatedDailyMetrics.push({
          id: previous.id,
          value: published.value,
          unit: published.unit,
          timezone: published.timezone,
          selected_provider: published.selectedProvider,
          source_breakdown: sourceBreakdown,
          computed_at: computedAt.toISOString(),
          semantic_hash: nextHash,
          semantic_version: nextVersion,
        });
        if (!sameDecision) {
          newRevisions.push({
            dailyMetricId: previous.id,
            version: nextVersion,
            status,
            semanticHash,
            ...published,
            evidence: evidence as Prisma.InputJsonValue,
          });
        }
        if (relevant && stateHealthFactChanged(previous, published)) {
          changedStateKeys.push(key);
        }
      }

      availableLinks.push({
        local_date: key.localDate.toISOString().slice(0, 10),
        metric_type: String(metricType),
        daily_metric_id: dailyMetricId,
      });
    }

    if (createdDailyMetrics.length > 0) {
      await this.health.dailyMetrics(db).createMany({
        data: createdDailyMetrics,
      });
    }
    if (updatedDailyMetrics.length > 0) {
      await db.$executeRaw`
        UPDATE t_user_daily_health_metric AS m
        SET
          value = u.value,
          unit = u.unit,
          timezone = u.timezone,
          selected_provider = u.selected_provider::enum_health_data_provider,
          source_breakdown = u.source_breakdown,
          computed_at = (u.computed_at::timestamptz AT TIME ZONE 'UTC'),
          semantic_hash = u.semantic_hash,
          semantic_version = u.semantic_version,
          updated_at = (clock_timestamp() AT TIME ZONE 'UTC')
        FROM jsonb_to_recordset(${JSON.stringify(updatedDailyMetrics)}::jsonb) AS u(
          id text,
          value double precision,
          unit text,
          timezone text,
          selected_provider text,
          source_breakdown jsonb,
          computed_at text,
          semantic_hash text,
          semantic_version integer
        )
        WHERE m.id = u.id AND m.user_id = ${args.userId}
      `;
    }
    if (newRevisions.length > 0) {
      await this.health.dailyMetricRevisions(db).createMany({
        data: newRevisions,
      });
    }
    if (unlinkDailyMetricIds.length > 0) {
      await this.health.samples(db).updateMany({
        where: { dailyMetricId: { in: unlinkDailyMetricIds } },
        data: { dailyMetricId: null },
      });
    }
    if (availableLinks.length > 0) {
      const eligibleProviders = [...HEALTH_FACT_PROVIDERS] as string[];
      const garminExcludedMetrics = [...GARMIN_EXCLUDED_METRICS] as string[];
      const garminConnectPrefix = `${GARMIN_CONNECT_NAMESPACE}:`;
      const garminTypeTokens = GARMIN_RETAINED_HEALTH_SUMMARY_TYPES.map(
        (type) => `:${type}:`,
      );
      const linksJson = JSON.stringify(availableLinks);
      await db.$executeRaw`
        UPDATE t_external_health_sample AS s
        SET daily_metric_id = NULL, updated_at = (clock_timestamp() AT TIME ZONE 'UTC')
        FROM jsonb_to_recordset(${linksJson}::jsonb) AS m(
          local_date date,
          metric_type text,
          daily_metric_id text
        )
        WHERE s.user_id = ${args.userId}
          AND s.local_date = m.local_date
          AND s.metric_type::text = m.metric_type
          AND s.daily_metric_id IS NOT NULL
          AND (
            s.project_to_daily = false
            OR s.deleted_at IS NOT NULL
            OR NOT (s.provider::text = ANY(${eligibleProviders}::text[]))
            OR (
              s.provider::text = 'GARMIN'
              AND (
                s.metric_type::text = ANY(${garminExcludedMetrics}::text[])
                OR (
                  starts_with(s.external_id, ${garminConnectPrefix})
                  AND EXISTS (
                    SELECT 1 FROM unnest(${garminTypeTokens}::text[]) AS tok
                    WHERE strpos(s.external_id, tok) > 0
                  )
                )
              )
            )
          )
      `;
      await db.$executeRaw`
        UPDATE t_external_health_sample AS s
        SET daily_metric_id = m.daily_metric_id, updated_at = (clock_timestamp() AT TIME ZONE 'UTC')
        FROM jsonb_to_recordset(${linksJson}::jsonb) AS m(
          local_date date,
          metric_type text,
          daily_metric_id text
        )
        WHERE s.user_id = ${args.userId}
          AND s.local_date = m.local_date
          AND s.metric_type::text = m.metric_type
          AND s.deleted_at IS NULL
          AND s.project_to_daily = true
          AND s.provider::text = ANY(${eligibleProviders}::text[])
          AND NOT (
            s.provider::text = 'GARMIN'
            AND (
              s.metric_type::text = ANY(${garminExcludedMetrics}::text[])
              OR (
                starts_with(s.external_id, ${garminConnectPrefix})
                AND EXISTS (
                  SELECT 1 FROM unnest(${garminTypeTokens}::text[]) AS tok
                  WHERE strpos(s.external_id, tok) > 0
                )
              )
            )
          )
          AND s.daily_metric_id IS DISTINCT FROM m.daily_metric_id
      `;
    }

    return changedStateKeys;
  }

  /**
   * 替换权威 provider payload 对应的完整每日候选范围。缺失事实会被软删除，
   * 受影响投影会被重建。不得用于增量事件流或 Provider 原始分片。
   */
  async replaceProviderDailyCandidates(args: DailyCandidateReplacement) {
    const metricTypes = [...new Set(args.managedMetricTypes)];
    if (metricTypes.length === 0) {
      return { sampleCount: 0, deletedCount: 0, rebuiltCount: 0 };
    }
    this.assertDailyReplacementScope(args, metricTypes);

    // Measurements remain available as evidence for authorized coaching.
    // Replacing a daily record (including backfills and unchanged polls) is
    // not itself a request to run a paid AI assessment. Activity, Review and
    // athlete feedback own the explicit coaching triggers.
    return this.health.withDailyLockRetry(() =>
      this.health.runTransaction(
        async (tx) => {
          await this.lockDailyReplacement(tx, args, metricTypes);
          const replacement = await this.replaceDailySamples(
            tx,
            args,
            metricTypes,
          );
          const formalMetrics = metricTypes.filter((metricType) =>
            isHealthDailyFactSource({
              provider: args.provider,
              metricType,
              externalId: args.externalIdPrefix ?? '',
            }),
          );
          const rebuilt = formalMetrics.length
            ? await this.rebuildReplacementDailyMetrics(
                tx,
                args,
                formalMetrics,
                replacement.previousDailyMetricIds,
              )
            : { rebuiltCount: 0 };
          return {
            sampleCount: args.candidates.length,
            previousCount: replacement.previousCount,
            deletedCount: replacement.deletedCount,
            rebuiltCount: rebuilt.rebuiltCount,
          };
        },
        { timeout: 30_000 },
      ),
    );
  }

  /** Reject candidates outside the provider, connection, date and metric scope. */
  private assertDailyReplacementScope(
    args: DailyCandidateReplacement,
    metricTypes: string[],
  ) {
    const dateKey = args.localDate.toISOString().slice(0, 10);
    for (const candidate of args.candidates) {
      if (
        candidate.provider !== args.provider ||
        candidate.localDate.toISOString().slice(0, 10) !== dateKey ||
        !metricTypes.includes(candidate.metricType) ||
        (args.connectionId !== undefined &&
          candidate.connectionId !== args.connectionId) ||
        (args.externalIdPrefix != null &&
          !candidate.externalId.startsWith(args.externalIdPrefix)) ||
        candidate.projectToDaily === false
      ) {
        throw new Error(
          'replaceProviderDailyCandidates received a candidate outside its authoritative daily scope',
        );
      }
    }
    for (const withdrawal of args.withdrawals ?? []) {
      if (
        !metricTypes.includes(withdrawal.metricType) ||
        (args.externalIdPrefix &&
          !withdrawal.externalId.startsWith(args.externalIdPrefix))
      )
        throw new Error('Health withdrawal is outside its daily scope');
    }
  }

  /** Use the same lock order as other daily-health writes. */
  private async lockDailyReplacement(
    tx: PrismaTx,
    args: DailyCandidateReplacement,
    metricTypes: string[],
  ) {
    const dateKey = args.localDate.toISOString().slice(0, 10);
    await this.health.lockDailyUser(tx, args.userId);
    for (const metricType of [...metricTypes].sort()) {
      await acquireHashtextAdvisoryXactLock(
        tx,
        `health-daily|${args.userId}|${dateKey}|${metricType}`,
      );
    }
  }

  /** Upsert the supplied facts and retire only missing facts in the same scope. */
  private async replaceDailySamples(
    tx: PrismaTx,
    args: DailyCandidateReplacement,
    metricTypes: string[],
  ) {
    const externalIdScope = args.externalIdPrefix
      ? { startsWith: args.externalIdPrefix }
      : {};
    const scope: Prisma.ExternalHealthSampleWhereInput = {
      userId: args.userId,
      provider: args.provider,
      ...(args.connectionId !== undefined
        ? { connectionId: args.connectionId }
        : {}),
      // A scoped source can move dates; retain its previous daily links too.
      ...(args.externalIdPrefix ? {} : { localDate: args.localDate }),
      metricType: { in: asHealthMetricTypes(metricTypes) },
      ...(args.externalIdPrefix ? { externalId: externalIdScope } : {}),
      deletedAt: null,
    };
    const versioned = args.sourceRevision !== undefined;
    const assertedIds = [
      ...args.candidates.map((candidate) => candidate.externalId),
      ...(args.withdrawals ?? []).map((withdrawal) => withdrawal.externalId),
    ];
    const previous = await this.health.samples(tx).findMany({
      where: versioned
        ? {
            OR: [
              { ...scope, deletedAt: undefined },
              {
                userId: args.userId,
                provider: args.provider,
                metricType: scope.metricType,
                externalId: { in: assertedIds },
              },
            ],
          }
        : scope,
      select: {
        id: true,
        externalId: true,
        metricType: true,
        dailyMetricId: true,
        sourceUpdatedAt: true,
      },
    });
    const protectedRows = versioned
      ? previous.filter(
          (sample) =>
            sample.sourceUpdatedAt &&
            (!args.sourceRevision ||
              sample.sourceUpdatedAt >= args.sourceRevision),
        )
      : [];
    const protectedKeys = new Set(
      protectedRows.map(
        (sample) => `${sample.metricType}:${sample.externalId}`,
      ),
    );
    const previousDailyMetricIds = new Set<string>(
      previous
        .map((sample) => sample.dailyMetricId)
        .filter((id): id is string => Boolean(id)),
    );
    for (const candidate of args.candidates) {
      if (protectedKeys.has(`${candidate.metricType}:${candidate.externalId}`))
        continue;
      const stored = await this.upsertExternalSampleWith(tx, {
        userId: args.userId,
        candidate,
      });
      if (stored?.dailyMetricId)
        previousDailyMetricIds.add(stored.dailyMetricId);
    }
    let withdrawnCount = 0;
    for (const withdrawal of args.sourceRevision
      ? (args.withdrawals ?? [])
      : []) {
      if (
        protectedKeys.has(`${withdrawal.metricType}:${withdrawal.externalId}`)
      )
        continue;
      const identity = {
        userId: args.userId,
        provider: args.provider,
        metricType: asHealthMetricType(withdrawal.metricType),
        externalId: withdrawal.externalId,
      };
      const retirement = {
        deletedAt: new Date(),
        sourceUpdatedAt: args.sourceRevision ?? undefined,
      };
      await this.health.samples(tx).upsert({
        where: { userId_provider_metricType_externalId: identity },
        create: {
          ...identity,
          ...retirement,
          connectionId: args.connectionId,
          localDate: args.localDate,
          startTime: args.localDate,
          endTime: args.localDate,
        },
        update: retirement,
      });
      withdrawnCount++;
    }
    const currentExternalIds = args.candidates.map(
      (candidate) => candidate.externalId,
    );
    const deleted =
      versioned && !args.sourceRevision
        ? { count: 0 }
        : await this.health.samples(tx).updateMany({
            where: {
              ...scope,
              ...(protectedRows.length
                ? { id: { notIn: protectedRows.map((row) => row.id) } }
                : {}),
              ...(currentExternalIds.length > 0
                ? {
                    externalId: {
                      ...externalIdScope,
                      notIn: currentExternalIds,
                    },
                  }
                : {}),
            },
            data: {
              deletedAt: new Date(),
              sourceUpdatedAt: args.sourceRevision ?? undefined,
            },
          });
    return {
      previousCount: previous.length,
      deletedCount: deleted.count + withdrawnCount,
      previousDailyMetricIds,
    };
  }

  /** Rebuild the requested date and any previous dates of moved source facts. */
  private async rebuildReplacementDailyMetrics(
    tx: PrismaTx,
    args: DailyCandidateReplacement,
    metricTypes: string[],
    previousDailyMetricIds: Set<string>,
  ) {
    const keys = metricTypes.map((metricType) => ({
      localDate: args.localDate,
      metricType,
    }));
    if (previousDailyMetricIds.size > 0) {
      const previousMetrics = await this.health.dailyMetrics(tx).findMany({
        where: { id: { in: [...previousDailyMetricIds] } },
        select: { date: true, metricType: true },
      });
      keys.push(
        ...previousMetrics.map((metric) => ({
          localDate: metric.date,
          metricType: String(metric.metricType),
        })),
      );
    }
    return this.rebuildDailyKeys({ userId: args.userId, keys }, tx);
  }

  /**
   * 替换权威原始 point 范围，但不投影到每日指标。缺失 point 会被软删除。
   * 仅用于完整 provider/日期 point 快照；带 externalIdPrefix 时替换完整来源摘要，可处理日期修订。
   * 不得传入不完整的增量记录。
   */
  async replaceProviderRawCandidates(args: {
    userId: string;
    provider: HealthDataProviderCode;
    connectionId?: string | null;
    localDate: Date;
    managedMetricTypes: string[];
    candidates: ExternalHealthMetricCandidate[];
    externalIdPrefix?: string;
  }) {
    const metricTypes = [...new Set(args.managedMetricTypes)];
    if (metricTypes.length === 0) {
      return { sampleCount: 0, deletedCount: 0, rebuiltCount: 0 };
    }
    const dateKey = args.localDate.toISOString().slice(0, 10);
    args.candidates.forEach((candidate) => {
      if (
        candidate.provider !== args.provider ||
        candidate.localDate.toISOString().slice(0, 10) !== dateKey ||
        !metricTypes.includes(candidate.metricType) ||
        (args.connectionId !== undefined &&
          candidate.connectionId !== args.connectionId) ||
        (args.externalIdPrefix != null &&
          !candidate.externalId.startsWith(args.externalIdPrefix)) ||
        candidate.projectToDaily !== false
      ) {
        throw new Error(
          'replaceProviderRawCandidates received a candidate outside its authoritative raw scope',
        );
      }
    });

    return this.health.withDailyLockRetry(() =>
      this.health.runTransaction(
        async (tx) => {
          await this.health.lockDailyUser(tx, args.userId);
          const scopeWhere = {
            userId: args.userId,
            provider: args.provider,
            ...(args.connectionId !== undefined
              ? { connectionId: args.connectionId }
              : {}),
            ...(args.externalIdPrefix ? {} : { localDate: args.localDate }),
            metricType: { in: asHealthMetricTypes(metricTypes) },
            projectToDaily: false,
          };
          const previous = await this.health.samples(tx).findMany({
            where: {
              ...scopeWhere,
              ...(args.externalIdPrefix
                ? { externalId: { startsWith: args.externalIdPrefix } }
                : {}),
              deletedAt: null,
            },
            select: { externalId: true, dailyMetricId: true },
          });
          const previousDailyMetricIds = new Set<string>(
            previous
              .map((sample) => sample.dailyMetricId)
              .filter((id): id is string => Boolean(id)),
          );
          for (const candidate of args.candidates) {
            const stored = await this.upsertExternalSampleWith(tx, {
              userId: args.userId,
              candidate,
            });
            if (stored?.dailyMetricId) {
              previousDailyMetricIds.add(stored.dailyMetricId);
            }
          }
          const currentExternalIds = args.candidates.map(
            (candidate) => candidate.externalId,
          );
          const deleted = await this.health.samples(tx).updateMany({
            where: {
              ...scopeWhere,
              ...(args.externalIdPrefix || currentExternalIds.length > 0
                ? {
                    externalId: {
                      ...(args.externalIdPrefix
                        ? { startsWith: args.externalIdPrefix }
                        : {}),
                      ...(currentExternalIds.length > 0
                        ? { notIn: currentExternalIds }
                        : {}),
                    },
                  }
                : {}),
              deletedAt: null,
            },
            data: { deletedAt: new Date() },
          });
          const rebuildKeys = new Map<
            string,
            { localDate: Date; metricType: string }
          >();
          if (previousDailyMetricIds.size > 0) {
            const previousMetrics = await this.health
              .dailyMetrics(tx)
              .findMany({
                where: { id: { in: [...previousDailyMetricIds] } },
                select: { date: true, metricType: true },
              });
            previousMetrics.forEach((metric) =>
              rebuildKeys.set(
                `${metric.date.toISOString().slice(0, 10)}|${metric.metricType}`,
                {
                  localDate: metric.date,
                  metricType: String(metric.metricType),
                },
              ),
            );
          }
          if (rebuildKeys.size > 0) {
            await this.rebuildDailyKeys(
              { userId: args.userId, keys: [...rebuildKeys.values()] },
              tx,
            );
          }
          return {
            sampleCount: args.candidates.length,
            previousCount: previous.length,
            deletedCount: deleted.count,
            rebuiltCount: rebuildKeys.size,
          };
        },
        { timeout: 30_000 },
      ),
    );
  }

  /** 重建候选对应的每日键，并返回其 provider 是否胜出。 */
  async projectDailyMetric(args: {
    userId: string;
    candidate: ExternalHealthMetricCandidate;
  }) {
    if (!isHealthDailyFactSource(args.candidate)) return { selected: false };
    const rebuilt = await this.rebuildDailyMetric({
      userId: args.userId,
      localDate: args.candidate.localDate,
      metricType: args.candidate.metricType,
    });
    return { selected: rebuilt.selectedProvider === args.candidate.provider };
  }

  /**
   * Upsert 单条事实，并重建其当前及此前关联的每日键。仅原始事实会持久化，
   * 但绝不会参与投影。
   */
  async ingestCandidate(args: {
    userId: string;
    candidate: ExternalHealthMetricCandidate;
  }) {
    const stored = await this.upsertExternalSample(args);
    if (!isHealthDailyFactSource(args.candidate)) {
      return { projected: false, selected: false };
    }
    if (args.candidate.projectToDaily === false) {
      if (stored?.dailyMetricId) {
        const previousMetric = await this.health.dailyMetrics().findUnique({
          where: { id: stored.dailyMetricId },
          select: { date: true, metricType: true },
        });
        if (previousMetric) {
          await this.rebuildDailyMetric({
            userId: args.userId,
            localDate: previousMetric.date,
            metricType: String(previousMetric.metricType),
          });
        }
      }
      return { projected: false, selected: false };
    }

    const previousMetric = stored?.dailyMetricId
      ? await this.health.dailyMetrics().findUnique({
          where: { id: stored.dailyMetricId },
          select: { date: true, metricType: true },
        })
      : null;
    const projection = await this.projectDailyMetric(args);
    if (
      previousMetric &&
      (previousMetric.date.valueOf() !== args.candidate.localDate.valueOf() ||
        String(previousMetric.metricType) !== args.candidate.metricType)
    ) {
      await this.rebuildDailyMetric({
        userId: args.userId,
        localDate: previousMetric.date,
        metricType: String(previousMetric.metricType),
      });
    }
    return { projected: true, selected: projection.selected };
  }

  /**
   * 批量 upsert 后，每个受影响的每日键只重建一次。该方法不是权威范围替换，
   * 因此不会软删除批次中缺失的事实。
   */
  async ingestCandidates(args: {
    userId: string;
    candidates: ExternalHealthMetricCandidate[];
  }) {
    let sampleCount = 0;
    let projectedCount = 0;
    const metricTypes = new Set<string>();
    const dates = new Set<string>();
    const dailyKeys = new Map<
      string,
      { localDate: Date; metricType: string }
    >();
    const previousDailyMetricIds = new Set<string>();

    const candidateGroups = new Map<string, ExternalHealthMetricCandidate[]>();
    for (const candidate of args.candidates) {
      const identity = `${candidate.provider}|${candidate.metricType}|${candidate.externalId}`;
      const group = candidateGroups.get(identity) ?? [];
      group.push(candidate);
      candidateGroups.set(identity, group);
    }
    await forEachWithConcurrency(
      [...candidateGroups.values()],
      HEALTH_CANDIDATE_INGEST_CONCURRENCY,
      async (group) => {
        // 相同幂等键按输入顺序执行，保留最后一项覆盖前一项的语义。
        for (const candidate of group) {
          const stored = await this.upsertExternalSample({
            userId: args.userId,
            candidate,
          });
          sampleCount += 1;
          metricTypes.add(candidate.metricType);
          dates.add(candidate.localDate.toISOString().slice(0, 10));
          if (!isHealthDailyFactSource(candidate)) continue;
          if (stored?.dailyMetricId) {
            previousDailyMetricIds.add(stored.dailyMetricId);
          }
          if (candidate.projectToDaily !== false) {
            projectedCount += 1;
            dailyKeys.set(
              `${candidate.localDate.toISOString().slice(0, 10)}|${candidate.metricType}`,
              {
                localDate: candidate.localDate,
                metricType: candidate.metricType,
              },
            );
          }
        }
      },
    );

    if (previousDailyMetricIds.size > 0) {
      const previousMetrics = await this.health.dailyMetrics().findMany({
        where: { id: { in: [...previousDailyMetricIds] } },
        select: { date: true, metricType: true },
      });
      previousMetrics.forEach((metric) =>
        dailyKeys.set(
          `${metric.date.toISOString().slice(0, 10)}|${metric.metricType}`,
          { localDate: metric.date, metricType: String(metric.metricType) },
        ),
      );
    }

    const orderedDailyKeys = [...dailyKeys.values()].sort(
      (left, right) =>
        left.localDate.valueOf() - right.localDate.valueOf() ||
        left.metricType.localeCompare(right.metricType),
    );
    for (const key of orderedDailyKeys) {
      await this.rebuildDailyMetric({ userId: args.userId, ...key });
    }

    return {
      sampleCount,
      projectedCount,
      metricTypes: Array.from(metricTypes).sort(),
      dates: Array.from(dates).sort(),
    };
  }
}
