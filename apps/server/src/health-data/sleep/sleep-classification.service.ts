import { SLEEP_METADATA } from '@shared/health-sleep';
import { healthSessionLockKey } from '../health-session-lock';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { SleepRole } from '@shared/health-sleep';
import type { PrismaTx } from '@/prisma/prisma-db';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import { HealthDataRepository } from '../persistence/health-data.repository';
import {
  healthDailyFactSourceWhere,
  healthSessionFactSourceWhere,
} from '../health-fact-eligibility';
import {
  classifySleep,
  type DaytimeCoverage,
  type WakeEvidence,
} from './sleep-classifier';
import {
  asRecord,
  sleepSourceRevision,
  type SleepSource,
} from './sleep-sources';
import { DAY, HOUR, shiftDate } from './sleep-timing';

const ready = {
  OR: [
    { snapshotId: null },
    { snapshot: { manifest: { path: ['status'], equals: 'READY' } } },
  ],
} satisfies Prisma.ExternalHealthSessionWhereInput;
const sourceSelect = {
  id: true,
  provider: true,
  connectionId: true,
  sourceNamespace: true,
  externalId: true,
  sessionType: true,
  startTime: true,
  endTime: true,
  timezone: true,
  endOffsetSeconds: true,
  sourceUpdatedAt: true,
  snapshotId: true,
  summary: true,
  metadata: true,
  score: true,
  segments: {
    select: { segmentType: true, startTime: true, endTime: true, status: true },
    orderBy: { position: 'asc' },
  },
  canonicalSession: { select: { selectedSourceId: true } },
} satisfies Prisma.ExternalHealthSessionSelect;

@Injectable()
export class SleepClassificationService {
  constructor(private readonly health: HealthDataRepository) {}

  /** Bounded, revision-current derivation: no derived labels are written back as evidence. */
  async getWindow(userId: string, from: string, to: string, asOf = new Date()) {
    const valid = (date: string) =>
      /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      Number.isFinite(Date.parse(`${date}T00:00:00Z`)) &&
      new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
    if (
      !valid(from) ||
      !valid(to) ||
      from > to ||
      Date.parse(to) - Date.parse(from) > 90 * DAY
    )
      throw new BadRequestException('Invalid sleep date window');
    return this.health.runTransaction(
      (tx) => this.readWindow(tx, userId, from, to, asOf),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  private async readWindow(
    tx: PrismaTx,
    userId: string,
    from: string,
    to: string,
    asOf: Date,
  ) {
    // Adjacent references need their own 14-day evidence; offset margins cover local dates.
    const lower = new Date(
      Date.parse(`${shiftDate(from, -17)}T00:00:00Z`) - 14 * HOUR,
    );
    const upper = new Date(
      Date.parse(`${shiftDate(to, 4)}T00:00:00Z`) + 14 * HOUR,
    );
    // Wake evidence only classifies a sleep episode; if there is none,
    // avoid loading the extended activity and step windows altogether.
    const sources = await this.health.providerSessions(tx).findMany({
      where: {
        userId,
        deletedAt: null,
        sessionType: { in: ['SLEEP', 'NAP'] },
        endTime: { gte: lower, lt: upper },
        ...healthSessionFactSourceWhere(),
        ...ready,
      },
      select: sourceSelect,
      orderBy: [{ endTime: 'asc' }, { id: 'asc' }],
    });
    if (!sources.length) return classifySleep({ sources, from, to, asOf });
    const [samples, activities] = await Promise.all([
      this.health.samples(tx).findMany({
        where: {
          userId,
          deletedAt: null,
          metricType: { in: ['STEP_COUNT', 'ACTIVE_DURATION_SECONDS'] },
          startTime: { lt: upper, lte: asOf },
          endTime: { gt: lower },
          value: { gte: 0 },
          ...healthDailyFactSourceWhere(),
        },
        select: {
          provider: true,
          connectionId: true,
          value: true,
          startTime: true,
          endTime: true,
          metadata: true,
          snapshotId: true,
          snapshot: { select: { manifest: true } },
        },
      }),
      this.health.activities(tx).findMany({
        where: readyActivityWhere({
          userId,
          startTime: { lt: upper },
          endTime: { gt: lower, lte: asOf },
          status: 'FINISHED',
          timerTime: { gt: 0 },
        }),
        select: { startTime: true, endTime: true },
      }),
    ]);
    const daytimeCoverage: DaytimeCoverage[] = [];
    // There is no independent AWAKE/get-up event in the current Health model.
    // SLEEP_AWAKE_SECONDS is a duration, not a located gap event. Production therefore
    // currently supplies ACTIVITY_SUPPORTED or LONG_GAP_INFERRED, never synthetic AWAKE.
    const wakeEvidence: WakeEvidence[] = samples.flatMap((s) => {
      const span = s.endTime.getTime() - s.startTime.getTime();
      const metadata = asRecord(s.metadata);
      const manifest = asRecord(s.snapshot?.manifest);
      const eligible =
        span >= 0 &&
        s.startTime < asOf &&
        (!s.snapshotId || manifest.status === 'READY');
      if (eligible)
        daytimeCoverage.push({
          start: s.startTime.getTime(),
          end: Math.min(s.endTime.getTime(), asOf.getTime()),
          provider: s.provider,
          connectionId: s.connectionId,
        });
      // Daily totals and zero activity provide coverage, but cannot prove a wake interval.
      return eligible &&
        s.endTime <= asOf &&
        s.value > 0 &&
        span > 0 &&
        span <= HOUR &&
        metadata.grain !== 'DAILY'
        ? [
            {
              start: s.startTime.getTime(),
              end: s.endTime.getTime(),
              kind: 'ACTIVITY' as const,
            },
          ]
        : [];
    });
    for (const activity of activities) {
      if (
        activity.startTime &&
        activity.endTime &&
        activity.endTime > activity.startTime &&
        activity.endTime <= asOf
      ) {
        daytimeCoverage.push({
          start: activity.startTime.getTime(),
          end: activity.endTime.getTime(),
        });
        wakeEvidence.push({
          start: activity.startTime.getTime(),
          end: activity.endTime.getTime(),
          kind: 'ACTIVITY',
        });
      }
    }
    return classifySleep({
      sources,
      from,
      to,
      asOf,
      wakeEvidence,
      daytimeCoverage,
    });
  }

  /** The correction belongs to one source revision, not a provider preference. */
  async correctRole(
    userId: string,
    sourceId: string,
    revision: string,
    role: SleepRole | null,
  ) {
    if (
      !/^[a-f0-9]{64}$/.test(revision) ||
      (role !== null && !['MAIN', 'NAP', 'UNKNOWN'].includes(role))
    )
      throw new BadRequestException('Invalid sleep correction');
    return this.health.runTransaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(
        tx,
        healthSessionLockKey(userId, 'SLEEP'),
      );
      const source = await this.health.providerSessions(tx).findFirst({
        where: {
          id: sourceId,
          userId,
          deletedAt: null,
          sessionType: { in: ['SLEEP', 'NAP'] },
          ...healthSessionFactSourceWhere(),
          ...ready,
        },
        select: sourceSelect,
      });
      if (!source) throw new NotFoundException('Sleep source not found');
      if (sleepSourceRevision(source as SleepSource) !== revision)
        throw new ConflictException(
          'Sleep source changed; refresh before correcting',
        );
      const metadata = { ...asRecord(source.metadata) };
      if (role === null) delete metadata[SLEEP_METADATA.USER_ROLE];
      else
        metadata[SLEEP_METADATA.USER_ROLE] = {
          role,
          revision,
          correctedAt: new Date().toISOString(),
        };
      await this.health.providerSessions(tx).update({
        where: { id: source.id },
        data: { metadata: metadata as Prisma.InputJsonValue },
      });
      return { sourceId, revision, role };
    });
  }
}
