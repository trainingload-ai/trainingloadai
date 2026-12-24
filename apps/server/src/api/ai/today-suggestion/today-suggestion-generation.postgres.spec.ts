import { createAiFallbackI18n } from '../spec/ai-fallback-i18n.test-util';
import {
  ExternalProviderWebhookInboxService,
  webhookContentChecksum,
} from '@/integrations/external-provider/external-provider-webhook-inbox.service';
import { CoachRunStore } from '../coach-run-store.service';
import {
  TodaySuggestionGuidanceService,
  TodaySuggestionGuidanceLifecycle,
} from './today-suggestion-guidance.service';
import { HealthDataIngestService } from '@/health-data/health-data-ingest.service';
import { HealthDataRepository } from '@/health-data/persistence/health-data.repository';
import { SleepClassificationService } from '@/health-data/sleep/sleep-classification.service';
import { HealthDataQueryService } from '@/health-data/health-data-query.service';
import { PrismaAthleteMemoryDocumentStore } from '@/athlete-memory/infrastructure/persistence/prisma-athlete-memory-document.store';
import { AthleteMemoryDocumentService } from '@/athlete-memory/application/athlete-memory-document.service';
import { AmbientMemoryContextService } from '@/athlete-memory/application/ambient-memory-context.service';
import { AthleteMemoryQueryService } from '@/athlete-memory/application/athlete-memory-query.service';
import { CoachFactContextService } from '../core/coach-fact-context.service';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { TodaySuggestionGenerationService } from './today-suggestion-generation.service';
import { TodaySuggestionConstraintProjector } from './today-suggestion-constraint.projector';
import { TodaySuggestionOrchestratorService } from './today-suggestion-orchestrator.service';
import { TodaySuggestionDeliveryPolicy } from './today-suggestion-delivery-policy';
import { TodaySuggestionEngagementService } from './today-suggestion-engagement.service';

const url = process.env.COACH_FACT_TEST_DATABASE_URL;
const scenarios = url ? describe : describe.skip;
scenarios('Today advice generation across instances on PostgreSQL', () => {
  const db = new PrismaClient({
    datasourceUrl: url ?? 'postgresql://invalid/unused',
  });
  const other = new PrismaClient({
    datasourceUrl: url ?? 'postgresql://invalid/unused',
  });
  const owner = new TodaySuggestionGenerationService(db as never);
  const peer = new TodaySuggestionGenerationService(other as never);
  const users: string[] = [];
  async function scope() {
    const userId = `today-fact-${randomUUID()}`;
    users.push(userId);
    await db.t_user.create({
      data: {
        id: userId,
        name: 'Fixture',
        email: `${userId}@fixtures.invalid`,
        emailVerified: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    return { userId, locale: 'zh', date: '2026-11-18', inputHash: 'facts-v1' };
  }
  beforeAll(() => {
    const target = new URL(url!);
    if (
      !['127.0.0.1', 'localhost'].includes(target.hostname) ||
      !target.pathname.startsWith('/coach_fact_test')
    )
      throw new Error('Dedicated local test database required');
  });
  afterAll(async () => {
    await db.t_user.deleteMany({ where: { id: { in: users } } });
    await Promise.all([db.$disconnect(), other.$disconnect()]);
  });

  it('keeps temporary references independent across device timezones and resolves each against the current local day', async () => {
    const input = await scope();
    const eastReferences = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        (i % 2 ? owner : peer).contextToken(input.userId, 'Asia/Shanghai'),
      ),
    );
    expect(new Set(eastReferences).size).toBe(1);
    const east = eastReferences[0];
    const west = await peer.contextToken(input.userId, 'America/Los_Angeles');
    expect(east).not.toBe(west);
    expect(await peer.contextToken(input.userId, 'Asia/Shanghai')).toBe(east);
    let at = new Date('2026-11-17T20:00:00Z');
    const projector = {
      project: async (args: any) => {
        const timezone = args.timezone ?? 'UTC';
        const date = new Intl.DateTimeFormat('en-CA', {
          timeZone: timezone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(at);
        return {
          ...input,
          date,
          timezone,
          factHash: `${timezone}:${date}`,
          constraintHash: 'constraints',
          allowAi: true,
          featureAllowed: true,
          lightContext: {
            sharedFacts: {
              revision: `${timezone}:${date}`,
              status: 'AVAILABLE',
            },
          },
          todayWorkouts: [],
          tomorrowWorkouts: [],
        };
      },
    };
    const resolver = new TodaySuggestionGuidanceService(
      other as never,
      projector as never,
      new TodaySuggestionGuidanceLifecycle(new CoachRunStore(other as never)),
    );
    expect(
      (await resolver.resolve(input.userId, east)).context?.currentFacts.date,
    ).toBe('2026-11-18');
    expect(
      (await resolver.resolve(input.userId, west)).context?.currentFacts.date,
    ).toBe('2026-11-17');
    expect((await resolver.resolve(input.userId, east)).scope?.timezone).toBe(
      'Asia/Shanghai',
    );
    await expect(resolver.resolve('another-user', east)).rejects.toThrow(
      'TODAY_GUIDANCE_NOT_FOUND',
    );
    at = new Date('2026-11-18T20:00:00Z');
    expect(
      (await resolver.resolve(input.userId, east)).context?.currentFacts.date,
    ).toBe('2026-11-19');
    const lease = await owner.claim(input);
    const legacy = await db.todaySuggestionGeneration.findUniqueOrThrow({
      where: { userId: input.userId },
    });
    expect(
      (await resolver.resolve(input.userId, legacy.contextToken)).scope
        ?.timezone,
    ).toBe('UTC');
    if (lease.kind === 'ACQUIRED') await owner.release(lease.lease);
  });
  it('retains distinct same-time webhook revisions while deduplicating exact retries across instances', async () => {
    const input = await scope();
    const inbox = new ExternalProviderWebhookInboxService(db as never);
    const second = new ExternalProviderWebhookInboxService(other as never);
    const firstPayload = {
      id: '42',
      type: 'ACTIVITY_ANALYZED',
      event_time: 100,
      updates: { title: 'first' },
    };
    const key = (payload: unknown) =>
      `${input.userId}:authorization-v1:${webhookContentChecksum(payload)}`;
    const enqueue = (
      service: ExternalProviderWebhookInboxService,
      payload: typeof firstPayload,
    ) =>
      service.enqueue({
        provider: 'intervals_icu',
        eventType: 'ACTIVITY_ANALYZED',
        externalUserId: input.userId,
        dedupeKey: key(payload),
        payload,
      });
    try {
      const retries = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          enqueue(i % 2 ? inbox : second, firstPayload),
        ),
      );
      expect(retries.filter((result) => result.enqueued)).toHaveLength(1);
      expect(new Set(retries.map((result) => result.eventId)).size).toBe(1);
      await enqueue(second, {
        ...firstPayload,
        updates: { title: 'corrected' },
      });
      expect(
        await db.externalProviderWebhookEvent.count({
          where: { externalUserId: input.userId },
        }),
      ).toBe(2);
      const claims = (
        await Promise.all([
          inbox.claim('intervals_icu'),
          second.claim('intervals_icu'),
        ])
      )
        .flat()
        .filter((row) => row.external_user_id === input.userId);
      expect(claims).toHaveLength(2);
      expect(new Set(claims.map((row) => row.id)).size).toBe(2);
    } finally {
      await db.externalProviderWebhookEvent.deleteMany({
        where: { externalUserId: input.userId },
      });
    }
  });
  it('reads completed daily health projections through audit-only writes and withholds a source correction until reprojection', async () => {
    const input = await scope();
    const repository = new HealthDataRepository(db as never);
    const ingestion = new HealthDataIngestService(db as never, repository, {
      requestUpdate: async () => ({}),
    } as never);
    const query = new HealthDataQueryService(
      {} as never,
      repository,
      {} as never,
      new SleepClassificationService(repository),
    );
    const candidate = {
      provider: 'INTERVALS_ICU' as const,
      metricType: 'SLEEP_ASLEEP_SECONDS',
      externalId: 'sleep-fixture',
      localDate: new Date('2026-11-18'),
      startTime: new Date('2026-11-17T23:00Z'),
      endTime: new Date('2026-11-18T02:00Z'),
      value: 10800,
      unit: 's',
    };
    await ingestion.ingestCandidate({ userId: input.userId, candidate });
    const first = await query.getCoachingFacts(input.userId, '2026-11-18');
    expect(first.observations[0].value).toBe(10800);
    expect(first.pending).toEqual([]);
    expect(first.observations[0].readiness.permitsCompleteNightClaim).toBe(
      false,
    );
    await db.externalHealthSample.updateMany({
      where: { userId: input.userId },
      data: { value: 25200 },
    });
    const interim = await query.getCoachingFacts(input.userId, '2026-11-18');
    expect(interim.observations).toEqual([]);
    expect(interim.pending).toHaveLength(1);
    await ingestion.ingestCandidate({
      userId: input.userId,
      candidate: { ...candidate, value: 25200 },
    });
    expect(
      (await query.getCoachingFacts(input.userId, '2026-11-18')).observations[0]
        .value,
    ).toBe(25200);
    await ingestion.upsertExternalSample({
      userId: input.userId,
      candidate: { ...candidate, externalId: 'late-new-source', value: 18000 },
    });
    const unbound = await query.getCoachingFacts(input.userId, '2026-11-18');
    expect(unbound.observations).toEqual([]);
    expect(
      unbound.pending.some(
        (item) => item.reason === 'DAILY_PROJECTION_PENDING',
      ),
    ).toBe(true);
  });
  it('preserves the daily fact identity across replay, correction, withdrawal and restoration', async () => {
    const { userId, date } = await scope();
    const repo = new HealthDataRepository(db as never);
    const ingest = new HealthDataIngestService(db as never, repo, {
      requestUpdate: async () => {},
    } as never);
    const query = new HealthDataQueryService(
      {} as never,
      repo,
      {} as never,
      new SleepClassificationService(repo),
    );
    const localDate = new Date(date);
    const metricType = 'SLEEP_ASLEEP_SECONDS';
    const externalId = 'intervals:fact-versions:sleep';
    const write = (hour: number, value?: number) => {
      const sourceRevision = new Date(Date.UTC(2026, 10, 18, hour));
      return ingest.replaceProviderDailyCandidates({
        userId,
        provider: 'INTERVALS_ICU',
        localDate,
        managedMetricTypes: [metricType],
        sourceRevision,
        withdrawals: value === undefined ? [{ metricType, externalId }] : [],
        candidates:
          value === undefined
            ? []
            : [
                {
                  provider: 'INTERVALS_ICU',
                  metricType,
                  externalId,
                  localDate,
                  startTime: localDate,
                  endTime: new Date(localDate.getTime() + 86_400_000),
                  sourceUpdatedAt: sourceRevision,
                  value,
                  unit: 's',
                },
              ],
      });
    };
    const read = () => query.getCoachingFacts(userId, date);

    await write(8, 10_800);
    const first = (await read()).observations[0];
    const firstProjection = await repo.dailyMetrics().findUnique({
      where: { id: first.key },
      select: { computedAt: true },
    });
    expect(first).toMatchObject({ value: 10_800, factVersion: 1 });
    await write(9, 10_800);
    expect((await read()).observations[0]).toEqual(first);
    expect(
      await repo.dailyMetrics().findUnique({
        where: { id: first.key },
        select: { computedAt: true },
      }),
    ).toEqual(firstProjection);
    await write(10, 25_200);
    expect((await read()).observations[0]).toMatchObject({
      key: first.key,
      value: 25_200,
      factVersion: 2,
    });

    await write(11);
    await write(12);
    const withdrawn = await read();
    expect(withdrawn.observations).toEqual([]);
    expect(withdrawn.withdrawn).toEqual([
      { key: first.key, date, metric: metricType, factVersion: 3 },
    ]);
    await write(13, 25_200);
    const restored = await read();
    expect(restored.withdrawn).toEqual([]);
    expect(restored.observations[0]).toMatchObject({
      key: first.key,
      value: 25_200,
      factVersion: 4,
    });
    expect(await query.listDailyFactPublications(userId, first.key, 1)).toEqual(
      [
        {
          key: first.key,
          date,
          metric: metricType,
          previousVersion: 1,
          version: 2,
          status: 'AVAILABLE',
        },
        {
          key: first.key,
          date,
          metric: metricType,
          previousVersion: 2,
          version: 3,
          status: 'WITHDRAWN',
        },
        {
          key: first.key,
          date,
          metric: metricType,
          previousVersion: 3,
          version: 4,
          status: 'AVAILABLE',
        },
      ],
    );
    expect(
      await query.listDailyFactPublications('another-athlete', first.key),
    ).toEqual([]);
    expect(
      await db.healthDailyFactRevision.findMany({
        where: { dailyMetricId: first.key },
        orderBy: { version: 'asc' },
        select: { version: true, status: true, value: true },
      }),
    ).toEqual([
      { version: 1, status: 'AVAILABLE', value: 10_800 },
      { version: 2, status: 'AVAILABLE', value: 25_200 },
      { version: 3, status: 'WITHDRAWN', value: null },
      { version: 4, status: 'AVAILABLE', value: 25_200 },
    ]);
  });

  it('keeps the most recent decision while a health snapshot is being rewritten', async () => {
    const { userId, date } = await scope();
    const repo = new HealthDataRepository(db as never);
    const ingest = new HealthDataIngestService(db as never, repo, {
      requestUpdate: async () => {},
    } as never);
    const query = new HealthDataQueryService(
      {} as never,
      repo,
      {} as never,
      new SleepClassificationService(repo),
    );
    const localDate = new Date(date);
    const evidence = {
      userId,
      sourceKind: 'FILE' as const,
      sourceUid: 'snapshot-fixture',
    };
    const source = await db.importSourceObject.create({ data: evidence });
    const batch = await db.importBatchJob.create({
      data: { userId, sourceKind: evidence.sourceKind },
    });
    const item = await db.importItemJob.create({
      data: { ...evidence, batchJobId: batch.id, sourceObjectId: source.id },
    });
    const snapshot = await repo.snapshots().create({
      data: {
        userId,
        sourceObjectId: source.id,
        itemJobId: item.id,
        parserVersion: 'fixture',
        primaryKind: 'health',
        detectedKinds: ['health'],
        manifest: { status: 'READY' },
        canonicalChecksum: 'fixture',
      },
    });
    const candidate = {
      provider: 'GARMIN' as const,
      metricType: 'HRV_RMSSD_MS',
      externalId: 'health-fit:hrv',
      snapshotId: snapshot.id,
      localDate,
      startTime: localDate,
      endTime: localDate,
      unit: 'ms',
    };
    await ingest.ingestCandidate({
      userId,
      candidate: { ...candidate, value: 42 },
    });
    const initial = (await query.getCoachingFacts(userId, date))
      .observations[0];
    expect(initial).toMatchObject({ value: 42, factVersion: 1 });
    await repo.runDailyPublicationTransaction(userId, (tx) =>
      repo.snapshots(tx).update({
        where: { id: snapshot.id },
        data: { manifest: { status: 'WRITING' } },
      }),
    );
    await ingest.ingestCandidate({
      userId,
      candidate: { ...candidate, value: 55 },
    });
    const during = await query.getCoachingFacts(userId, date);
    expect(during.observations).toEqual([]);
    expect(during.pending).toEqual([
      expect.objectContaining({ key: initial.key }),
    ]);
    expect(
      await query.listDailyFactPublications(userId, initial.key, 1),
    ).toEqual([]);

    await repo.runDailyPublicationTransaction(userId, async (tx) => {
      await repo.snapshots(tx).update({
        where: { id: snapshot.id },
        data: { manifest: { status: 'READY' } },
      });
      await ingest.rebuildDailyMetric(
        { userId, localDate, metricType: candidate.metricType },
        tx,
      );
    });
    const ready = await query.getCoachingFacts(userId, date);
    expect(ready.pending).toEqual([]);
    expect(ready.observations[0]).toMatchObject({
      key: initial.key,
      value: 55,
      factVersion: 2,
    });
  });

  it('keeps source-only reports and old short measurements out of the daily fact', async () => {
    const { userId, date } = await scope();
    const repo = new HealthDataRepository(db as never);
    const state = { requestUpdate: jest.fn() };
    const ingest = new HealthDataIngestService(
      db as never,
      repo,
      state as never,
    );
    const query = new HealthDataQueryService(
      {} as never,
      repo,
      {} as never,
      new SleepClassificationService(repo),
    );
    const start = new Date(date);
    const daily = {
      provider: 'GARMIN' as const,
      metricType: 'HRV_RMSSD_MS',
      externalId: 'garmin:connect_developer:account:hrv:night:HRV_RMSSD_MS',
      localDate: start,
      startTime: start,
      endTime: new Date(start.getTime() + 8 * 3_600_000),
      value: 52,
      unit: 'ms',
      sourcePriority: 10,
    };
    await ingest.ingestCandidate({ userId, candidate: daily });
    const before = await query.getCoachingFacts(userId, date);
    state.requestUpdate.mockClear();
    await ingest.upsertExternalSample({
      userId,
      candidate: {
        ...daily,
        externalId:
          'garmin:connect_developer:account:healthSnapshot:short:HRV_RMSSD_MS',
        value: 95,
        sourcePriority: 100,
      },
    });
    await ingest.ingestCandidate({
      userId,
      candidate: {
        ...daily,
        provider: 'COROS',
        externalId: 'coros:mirror',
        value: 90,
        sourcePriority: 100,
      },
    });
    const after = await query.getCoachingFacts(userId, date);
    expect(after).toEqual(before);
    expect(after.observations[0]).toMatchObject({
      provider: 'GARMIN',
      value: 52,
    });
    expect(state.requestUpdate).not.toHaveBeenCalled();
    expect(
      await repo.samples().count({ where: { userId, dailyMetricId: null } }),
    ).toBe(2);
    await repo.dailyMetrics().updateMany({
      where: { userId },
      data: { selectedProvider: 'COROS', value: 90 },
    });
    const stale = await query.getCoachingFacts(userId, date);
    expect(stale.observations).toEqual([]);
    expect(stale.pending).toEqual([
      expect.objectContaining({
        key: before.observations[0].key,
        metric: 'HRV_RMSSD_MS',
      }),
    ]);
  });

  it('does not let an older Intervals field update or an unversioned replay undo a withdrawal', async () => {
    const { userId, date } = await scope();
    const repo = new HealthDataRepository(db as never);
    const ingest = new HealthDataIngestService(db as never, repo, {
      requestUpdate: async () => {},
    } as never);
    const query = new HealthDataQueryService(
      {} as never,
      repo,
      {} as never,
      new SleepClassificationService(repo),
    );
    const localDate = new Date(date);
    const replace = (revision: Date | null, value?: number) =>
      ingest.replaceProviderDailyCandidates({
        userId,
        provider: 'INTERVALS_ICU',
        localDate,
        managedMetricTypes: ['BODY_MASS_KG'],
        sourceRevision: revision,
        withdrawals:
          value === undefined
            ? [{ metricType: 'BODY_MASS_KG', externalId: 'intervals:weight' }]
            : undefined,
        candidates:
          value === undefined
            ? []
            : [
                {
                  provider: 'INTERVALS_ICU',
                  metricType: 'BODY_MASS_KG',
                  externalId: 'intervals:weight',
                  localDate,
                  startTime: localDate,
                  endTime: localDate,
                  sourceUpdatedAt: revision,
                  value,
                  unit: 'kg',
                },
              ],
      });
    const original = new Date('2026-11-18T09:00:00Z');
    const corrected = new Date('2026-11-18T10:00:00Z');
    const withdrawn = new Date('2026-11-18T11:00:00Z');
    await replace(original);
    await replace(new Date('2026-11-18T08:00:00Z'), 74);
    expect((await query.getCoachingFacts(userId, date)).observations).toEqual(
      [],
    );
    await replace(new Date('2026-11-18T09:30:00Z'), 72);
    await replace(corrected, 71);
    await replace(original, 72);
    expect(
      (await query.getCoachingFacts(userId, date)).observations[0].value,
    ).toBe(71);
    await replace(withdrawn);
    await replace(corrected, 71);
    await replace(null, 70);
    expect((await query.getCoachingFacts(userId, date)).observations).toEqual(
      [],
    );
    expect(await repo.samples().findFirst({ where: { userId } })).toMatchObject(
      {
        sourceUpdatedAt: withdrawn,
        deletedAt: expect.any(Date),
      },
    );
  });

  it('reads all current document constraints and invalidates after an edit', async () => {
    const input = await scope();
    const markdown =
      '# Athlete memory\n\n' +
      Array.from({ length: 30 }, (_, i) => `- Preference ${i}`).join('\n') +
      '\n- 脚踝恢复前不能跑步';
    await db.athleteMemoryDocument.create({
      data: { userId: input.userId, markdown },
    });
    const enabled = true;
    const prefs: any = { isEnabled: async () => enabled };
    const documents = new AthleteMemoryDocumentService(
      new PrismaAthleteMemoryDocumentStore(db as never, prefs, {
        requestUpdate: async () => {},
      } as never),
    );
    const memory = new AthleteMemoryQueryService(
      new AmbientMemoryContextService(documents, prefs),
      documents,
    );
    const facts = new CoachFactContextService(
      {
        getCoachingFacts: async () => ({ observations: [], sleepSessions: [] }),
      } as never,
      memory,
      { isGranted: async () => true } as never,
      { users: () => db.t_user } as never,
    );
    const date = new Date().toISOString().slice(0, 10);
    const request = { ...input, date, timezone: 'UTC', allowAi: true };
    const before = await facts.build(request);
    expect(before.memory?.markdown).toBe(markdown);
    expect(before.memory?.truncated).toBe(false);
    expect(before.memory?.semanticRevision).toBeTruthy();

    const projector = new TodaySuggestionConstraintProjector(
      {
        preferredTimezone: async () => 'UTC',
        buildContext: async () => ({
          anchor: { anchorDate: date, timezone: 'UTC' },
          day: {
            plannedWorkouts: [],
            linkedActivities: [],
            unlinkedActivities: [],
          },
          tomorrow: { plannedWorkouts: [] },
        }),
      } as never,
      {
        build: async () => ({ decisions: [], recentReviews: [] }),
        forFactRevision: (state: unknown) => state,
      } as never,
      { pendingInquiry: async () => null } as never,
      {
        activityEvidence: async () => ({
          activities: { readyCount: 1, latestReadyAt: date, processing: [] },
        }),
        recentActivityFacts: async () => [{ hashId: 'activity' }],
      } as never,
      {} as never,
      {
        snapshot: () => ({ capabilities: { ai: { state: 'enabled' } } }),
      } as never,
      {
        evaluate: async () => ({
          features: { 'ai.todaySuggestion': { allowed: true } },
        }),
      } as never,
      { feedbackForDate: async () => null } as never,
      { findMany: async () => [] } as never,
      facts,
    );
    const generate = jest.fn(async () => run());
    const service = new TodaySuggestionOrchestratorService(
      db as never,
      projector,
      { run: generate } as never,
      new TodaySuggestionDeliveryPolicy(createAiFallbackI18n()),
      {
        readOpenedGenerationToken: async () => null,
        rollover: async () => undefined,
      } as never,
      owner,
    );
    const peekEmpty = await service.peekCached(request);
    expect(peekEmpty).toEqual({
      version: 3,
      accessState: 'ENABLED',
      refreshState: 'IDLE',
      suggestion: null,
    });
    const first = await service.get(request);
    expect(first.accessState).toBe('ENABLED');
    expect(first.refreshState).toBe('IDLE');
    expect(first.suggestion).not.toBeNull();
    expect((await service.get(request)).suggestion?.generationToken).toBe(
      first.suggestion!.generationToken,
    );
    expect(generate).toHaveBeenCalledTimes(1);
    expect(await service.peekCached(request)).toMatchObject({
      accessState: 'ENABLED',
      refreshState: 'IDLE',
      suggestion: expect.objectContaining({
        generationToken: first.suggestion!.generationToken,
      }),
    });
    await documents.save({
      userId: input.userId,
      expectedVersion: 1,
      markdown: '# Athlete memory\n\n- 用户确认脚踝已恢复',
    });
    const after = await facts.build(request);
    expect(after.memory?.semanticRevision).toBeTruthy();
    expect(after.memory?.semanticRevision).not.toBe(
      before.memory?.semanticRevision,
    );
    expect(after.memory?.markdown).toBe(
      '# Athlete memory\n\n- 用户确认脚踝已恢复',
    );
    expect(after.memory?.truncated).toBe(false);
    // A soft memory edit must not cancel a pending Coach conversation.
    expect(after.revision).toBe(before.revision);
    // And memory edits alone do NOT bust the 3-item whitelist trigger hash.
    const sameTrigger = await service.get(request);
    expect(sameTrigger.suggestion?.generationToken).toBe(
      first.suggestion!.generationToken,
    );
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('merges concurrent claims across instances, locales and dates for one user', async () => {
    const input = await scope();
    const claims = await Promise.all([
      owner.claim(input),
      peer.claim({ ...input, locale: 'en', date: '2026-11-19' }),
    ]);
    expect(claims.filter((claim) => claim.kind === 'ACQUIRED')).toHaveLength(1);
    expect(claims.filter((claim) => claim.kind === 'BUSY')).toHaveLength(1);
    const anotherUser = await scope();
    expect((await peer.claim(anotherUser)).kind).toBe('ACQUIRED');
  });
  it('fences expired results and cannot release a replacement lease', async () => {
    const input = await scope();
    const first = await owner.claim(input);
    if (first.kind !== 'ACQUIRED') throw new Error('fixture');
    await db.todaySuggestionGeneration.update({
      where: { userId: input.userId },
      data: { leaseExpiresAt: new Date(0) },
    });
    const next = await peer.claim({ ...input, inputHash: 'facts-v2' });
    if (next.kind !== 'ACQUIRED') throw new Error('fixture');
    expect(next.lease.fence).toBeGreaterThan(first.lease.fence);
    const write = jest.fn(async () => 'published');
    await expect(owner.publish(first.lease, write)).rejects.toThrow(
      'TODAY_GENERATION_LEASE_LOST',
    );
    expect(write).not.toHaveBeenCalled();
    await owner.release(first.lease);
    expect(
      (
        await db.todaySuggestionGeneration.findUniqueOrThrow({
          where: { userId: input.userId },
        })
      ).token,
    ).toBe(next.lease.token);
    await expect(
      peer.publish(next.lease, async () => 'published'),
    ).resolves.toBe('published');
  });
  it('requires a lease to bind the new slot before publishing across midnight', async () => {
    const input = await scope();
    const claim = await owner.claim(input);
    if (claim.kind !== 'ACQUIRED') throw new Error('fixture');
    const oldSlot = { ...claim.lease };
    await owner.bind(claim.lease, {
      ...input,
      date: '2026-11-19',
      inputHash: 'next-day-facts',
    });
    await expect(owner.publish(oldSlot, async () => 'old')).rejects.toThrow(
      'TODAY_GENERATION_LEASE_LOST',
    );
    await expect(
      owner.publish(claim.lease, async () => 'next-day'),
    ).resolves.toBe('next-day');
  });
  it('persists fault cooldown across instances and does not bypass it with new facts or locale', async () => {
    const input = await scope();
    const first = await owner.claim(input);
    if (first.kind !== 'ACQUIRED') throw new Error('fixture');
    await owner.release({ ...first.lease, failure: 'UPSTREAM_ERROR' });
    const result = await peer.claim({
      ...input,
      inputHash: 'new-facts',
      locale: 'en',
    });
    expect(result.kind).toBe('COOLDOWN');
    const row = await db.todaySuggestionGeneration.findUniqueOrThrow({
      where: { userId: input.userId },
    });
    expect(row.failures).toBe(1);
    expect(row.retryAfter!.getTime() - Date.now()).toBeGreaterThan(50_000);
    await db.todaySuggestionGeneration.update({
      where: { userId: input.userId },
      data: { retryAfter: new Date(0), failures: 4 },
    });
    const retry = await peer.claim(input);
    if (retry.kind !== 'ACQUIRED') throw new Error('fixture');
    await peer.release({ ...retry.lease, failure: 'UPSTREAM_TIMEOUT' });
    expect(
      (
        await db.todaySuggestionGeneration.findUniqueOrThrow({
          where: { userId: input.userId },
        })
      ).retryAfter!.getTime() - Date.now(),
    ).toBeGreaterThan(14 * 60_000);
  });

  function services(
    input: Awaited<ReturnType<typeof scope>>,
    agent: unknown,
    revision = () => 'facts-v1',
  ) {
    const project = async () => {
      const hash = revision();
      return {
        ...input,
        factHash: hash,
        whitelistTriggerHash: hash,
        activityTriggerHash: hash,
        planTriggerHash: 'plan-v1',
        isSyncing: false,
        constraintHash: 'constraints',
        continuityHash: 'continuity',
        timezone: 'UTC',
        edition: 'self-host',
        allowAi: true,
        featureAllowed: true,
        accessState: 'ENABLED' as const,
        aiState: 'configured',
        validUntil: new Date(Date.now() + 3_600_000),
        constraints: [],
        requiredToolNames: [],
        lightContext: {},
        activePlan: null,
        todayWorkouts: [],
        tomorrowWorkouts: [],
        latestActivityId: null,
        latestActivityAt: null,
        activityEvidence: { activities: { readyCount: 0 } },
        coachState: { athleteState: null, decisions: [] },
        pendingInquiry: null,
        activeDecisionId: null,
        highConcern: false,
        weatherImpact: { status: 'unavailable' },
        weatherAttribution: null,
      };
    };
    const create = (
      client: PrismaClient,
      generation: TodaySuggestionGenerationService,
    ) => {
      const engagement = new TodaySuggestionEngagementService(
        client as never,
        { cancelFutureTrainingReminderById: async () => undefined } as never,
      );
      return new TodaySuggestionOrchestratorService(
        client as never,
        {
          resolveAccessState: async ({ allowAi }: { allowAi: boolean }) => ({
            accessState: allowAi ? 'ENABLED' : 'AI_DISABLED',
            allowAi,
            featureAllowed: true,
            timezone: 'UTC',
          }),
          project,
        } as never,
        agent as never,
        new TodaySuggestionDeliveryPolicy(createAiFallbackI18n()),
        engagement,
        generation,
      );
    };
    return [create(db, owner), create(other, peer)];
  }
  const run = () => ({
    draft: {
      headline: '今天以恢复为主',
      summary: '按当前记录保持低负担活动。',
      proactiveSignal: {
        kind: 'DAILY_BRIEF',
        suggestedAction: '需要微调今日安排可以随时找教练讨论。',
      },
      recommendation: { kind: 'RECOVER' },
      confidence: 'MEDIUM',
      evidenceCodes: [],
      preferredIntent: 'ASK_COACH',
      secondaryIntents: [],
      tags: [],
    },
    runId: randomUUID(),
    provider: 'fixture',
    model: 'fixture',
  });

  it('persists trigger_reason and opened_generation_token / opened_at across instances on PostgreSQL', async () => {
    const input = await scope();
    let rev = 'facts-v1';
    const [first, second] = services(
      input,
      { run: jest.fn(async () => run()) },
      () => rev,
    );
    const engagementPeer = new TodaySuggestionEngagementService(
      other as never,
      { cancelFutureTrainingReminderById: async () => undefined } as never,
    );

    const created = await first.get({
      ...input,
      allowAi: true,
      triggerReason: 'ACTIVITY_SYNCED',
    });
    expect(created.accessState).toBe('ENABLED');
    expect(created.refreshState).toBe('IDLE');
    expect(created.suggestion?.triggerReason).toBe('ACTIVITY_SYNCED');
    expect(created.suggestion?.hasUnreadUpdate).toBe(true);

    const storedRow = await db.aiTodaySuggestion.findFirstOrThrow({
      where: { userId: input.userId },
    });
    expect(storedRow.triggerReason).toBe('ACTIVITY_SYNCED');
    expect(storedRow.resultVersion).toBe(3);

    // Mark opened on peer instance -> idempotent & visible to owner instance
    const open1 = await engagementPeer.markOpened({
      userId: input.userId,
      generationToken: created.suggestion!.generationToken,
    });
    expect(open1.ok).toBe(true);
    expect(open1.openedGenerationToken).toBe(
      created.suggestion!.generationToken,
    );
    expect(open1.openedAt).toEqual(expect.any(String));
    expect(Number.isNaN(Date.parse(open1.openedAt!))).toBe(false);

    const open2 = await engagementPeer.markOpened({
      userId: input.userId,
      generationToken: created.suggestion!.generationToken,
    });
    expect(open2).toEqual(open1);

    const readAfterOpen = await first.get({ ...input, allowAi: true });
    expect(readAfterOpen.suggestion?.hasUnreadUpdate).toBe(false);

    // New whitelist trigger produces a new generationToken -> hasUnreadUpdate flips back to true
    rev = 'facts-v2';
    const refreshed = await second.get({
      ...input,
      allowAi: true,
      triggerReason: 'PLAN_CHANGED',
    });
    expect(refreshed.suggestion?.generationToken).not.toBe(
      created.suggestion!.generationToken,
    );
    expect(refreshed.suggestion?.triggerReason).toBe('PLAN_CHANGED');
    expect(refreshed.suggestion?.hasUnreadUpdate).toBe(true);
  });

  it('returns GENERATING without writing fallback rows when another instance holds the lease', async () => {
    const input = await scope();
    const claim = await owner.claim(input);
    if (claim.kind !== 'ACQUIRED') throw new Error('fixture');
    const [first] = services(input, { run: jest.fn() });
    const response = await first.get({ ...input, allowAi: true });
    expect(response.accessState).toBe('ENABLED');
    expect(response.refreshState).toBe('GENERATING');
    expect(response.suggestion).toBeNull();
    expect(response.retryAfter).toEqual(expect.any(String));
    expect(Number.isNaN(Date.parse(response.retryAfter!))).toBe(false);
    expect(
      await db.aiTodaySuggestion.count({ where: { userId: input.userId } }),
    ).toBe(0);
  });

  it('shares one valid generated result between independent orchestrators', async () => {
    const input = await scope();
    let release!: () => void;
    let started!: () => void;
    const paused = new Promise<void>((resolve) => {
      release = resolve;
    });
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    const agent = {
      run: jest.fn(async () => {
        started();
        await paused;
        return run();
      }),
    };
    const [first, second] = services(input, agent);
    const result = first.get({ ...input, allowAi: true });
    await ready;
    const follower = second.get({ ...input, allowAi: true });
    release();
    const [one, two] = await Promise.all([result, follower]);
    expect(agent.run).toHaveBeenCalledTimes(1);
    expect(one.suggestion?.generationToken).toBe(
      two.suggestion?.generationToken,
    );
    expect(one.refreshState).toBe('IDLE');
    expect(two.refreshState).toBe('IDLE');
    expect(
      await db.aiTodaySuggestion.count({ where: { userId: input.userId } }),
    ).toBe(1);
  });

  it('opens an outdated advice link with current facts and without the obsolete advice', async () => {
    const input = await scope();
    const [service] = services(input, { run: jest.fn(async () => run()) });
    const result = await service.get({ ...input, allowAi: true });
    expect(result.refreshState).toBe('IDLE');
    expect(result.suggestion).not.toBeNull();
    const resolver = new TodaySuggestionGuidanceService(
      other as never,
      {
        project: async () => ({
          ...input,
          factHash: 'facts-v2',
          whitelistTriggerHash: 'facts-v2',
          constraintHash: 'constraints',
          timezone: 'UTC',
          allowAi: true,
          featureAllowed: true,
          aiState: 'configured',
          lightContext: {},
          todayWorkouts: [],
          tomorrowWorkouts: [],
        }),
      } as never,
      new TodaySuggestionGuidanceLifecycle(new CoachRunStore(other as never)),
    );
    await expect(
      resolver.resolve(input.userId, result.suggestion!.generationToken),
    ).resolves.toMatchObject({
      status: 'UPDATED',
      context: {
        headline: '',
        summary: '',
        guidanceStatus: 'UPDATED',
        currentFacts: { date: input.date, topic: `today:${input.date}` },
      },
    });
  });

  it('preserves the fifth upstream failure and its cooldown without writing any fallback row to t_ai_today_suggestion', async () => {
    const input = await scope();
    let revision = 1;
    const previous = await owner.claim(input);
    if (previous.kind !== 'ACQUIRED') throw new Error('fixture');
    await owner.release(previous.lease);
    await db.todaySuggestionGeneration.update({
      where: { userId: input.userId },
      data: { failures: 4 },
    });
    const agent = {
      run: jest.fn(async () => {
        revision++;
        throw new Error('UPSTREAM_ERROR');
      }),
    };
    const [first] = services(input, agent, () => `facts-v${revision}`);
    const result = await first.get({ ...input, allowAi: true });
    expect(agent.run).toHaveBeenCalledTimes(1);
    expect(result.accessState).toBe('ENABLED');
    expect(result.refreshState).toBe('ERROR');
    expect(result.suggestion).toBeNull();
    const state = await db.todaySuggestionGeneration.findUniqueOrThrow({
      where: { userId: input.userId },
    });
    expect(state.failures).toBe(5);
    expect(state.retryAfter!.getTime() - Date.now()).toBeGreaterThan(
      14 * 60_000,
    );
    expect(
      await db.aiTodaySuggestion.count({ where: { userId: input.userId } }),
    ).toBe(0);
  });

  it('does not abort shared server generation when the initiating browser disconnects', async () => {
    const input = await scope();
    const controller = new AbortController();
    const agent = {
      run: jest.fn(async ({ signal }: { signal: AbortSignal }) => {
        controller.abort();
        expect(signal.aborted).toBe(false);
        return run();
      }),
    };
    const [first] = services(input, agent);
    const result = await first.get({
      ...input,
      allowAi: true,
      signal: controller.signal,
    });
    expect(result.refreshState).toBe('IDLE');
    expect(result.suggestion).not.toBeNull();
    expect(
      (
        await db.todaySuggestionGeneration.findUniqueOrThrow({
          where: { userId: input.userId },
        })
      ).retryAfter,
    ).toBeNull();
  });

  it('preserves existing GENERATED row intact in PostgreSQL under SYNCING, GENERATING (contended lease), and ERROR', async () => {
    const input = await scope();
    let rev = 'facts-v1';
    let isSyncing = false;
    let shouldFail = false;

    const makeServices = () => {
      const project = async (args: { locale?: string }) => ({
        userId: input.userId,
        locale: args.locale ?? input.locale,
        date: input.date,
        timezone: 'UTC',
        edition: 'self-host' as const,
        allowAi: true,
        featureAllowed: true,
        accessState: 'ENABLED' as const,
        aiState: 'configured',
        factHash: rev,
        whitelistTriggerHash: rev,
        activityTriggerHash: rev,
        planTriggerHash: 'plan-v1',
        isSyncing,
        constraintHash: 'constraints',
        continuityHash: 'continuity',
        policyVersion: 'today-proactive-whitelist-v12',
        validUntil: new Date(Date.now() + 3_600_000),
        minutesUntilDayEnd: 300,
        highConcern: false,
        constraints: [],
        todayWorkouts: [],
        tomorrowWorkouts: [],
        dayMarkers: [],
        activePlan: null,
        pendingCalendarDraft: null,
        latestActivityId: null,
        pendingInquiry: null,
        activeDecisionId: null,
        weatherAttribution: null,
        lightContext: {},
      });
      const create = (
        client: PrismaClient,
        gen: TodaySuggestionGenerationService,
      ) =>
        new TodaySuggestionOrchestratorService(
          client as never,
          {
            resolveAccessState: async () => ({
              accessState: 'ENABLED' as const,
              allowAi: true,
              featureAllowed: true,
              timezone: 'UTC',
              aiState: 'configured',
            }),
            project,
          } as never,
          {
            run: jest.fn(async () => {
              if (shouldFail) throw new Error('UPSTREAM_ERROR');
              return run();
            }),
          } as never,
          new TodaySuggestionDeliveryPolicy(createAiFallbackI18n()),
          new TodaySuggestionEngagementService(
            client as never,
            {
              cancelFutureTrainingReminderById: async () => undefined,
            } as never,
          ),
          gen,
        );
      return [create(db, owner), create(other, peer)];
    };

    const [first] = makeServices();
    const initial = await first.get({ ...input, allowAi: true });
    expect(initial.refreshState).toBe('IDLE');
    const originalToken = initial.suggestion!.generationToken;
    const originalRow = await db.aiTodaySuggestion.findUniqueOrThrow({
      where: { generationToken: originalToken },
    });

    // 1. SYNCING: trigger hash changed while syncing -> SWR returns intact row, DB unchanged
    rev = 'facts-v2';
    isSyncing = true;
    const syncing = await first.get({ ...input, allowAi: true });
    expect(syncing.refreshState).toBe('SYNCING');
    expect(syncing.suggestion?.generationToken).toBe(originalToken);

    // 2. GENERATING: contended lease held by peer -> SWR returns intact row, DB unchanged
    isSyncing = false;
    const held = await peer.claim({ ...input, inputHash: rev });
    if (held.kind !== 'ACQUIRED') throw new Error('fixture');
    const generating = await first.get({ ...input, allowAi: true });
    expect(generating.refreshState).toBe('GENERATING');
    expect(generating.suggestion?.generationToken).toBe(originalToken);
    expect(Number.isNaN(Date.parse(generating.retryAfter!))).toBe(false);
    await peer.release(held.lease);

    // 3. ERROR: upstream failure -> SWR returns intact row, DB row untouched
    shouldFail = true;
    const errored = await first.get({ ...input, allowAi: true });
    expect(errored.refreshState).toBe('ERROR');
    expect(errored.suggestion?.generationToken).toBe(originalToken);

    const afterRow = await db.aiTodaySuggestion.findUniqueOrThrow({
      where: { generationToken: originalToken },
    });
    expect(afterRow.summary).toBe(originalRow.summary);
    expect(afterRow.resultVersion).toBe(originalRow.resultVersion);
    expect(
      await db.aiTodaySuggestion.count({ where: { userId: input.userId } }),
    ).toBe(1);
  });

  it('enforces out-of-order markOpened, same-day overwrite monotonic guard, cross-user rejection, and cross-locale same-origin unread sync on PostgreSQL', async () => {
    const userA = await scope();
    const userB = await scope();
    const engagementA = new TodaySuggestionEngagementService(
      db as never,
      { cancelFutureTrainingReminderById: async () => undefined } as never,
    );
    const engagementPeer = new TodaySuggestionEngagementService(
      other as never,
      { cancelFutureTrainingReminderById: async () => undefined } as never,
    );

    const basePayload = (token: string, date: string, headline: string) => ({
      version: 3,
      generationToken: token,
      date,
      triggerReason: 'DAY_ROLLOVER',
      generatedAt: new Date(`${date}T08:00:00.000Z`).toISOString(),
      hasUnreadUpdate: true,
      headline,
      summary: headline,
      evidence: [],
      primaryIntent: null,
    });

    const d1GeneratedAt = new Date(Date.now() - 24 * 60 * 60_000);
    const d2v1GeneratedAt = new Date(Date.now() - 2 * 60 * 60_000);
    const d2v2GeneratedAt = new Date(Date.now() + 2_000);

    await db.aiTodaySuggestion.createMany({
      data: [
        {
          userId: userA.userId,
          locale: 'zh',
          date: '2026-11-17',
          signatureHash: 'sig-d1',
          constraintHash: 'c',
          continuityHash: 'c',
          keyContext: { timezone: 'UTC' },
          summary: '旧日建议',
          tags: [],
          resultVersion: 3,
          structuredResult: basePayload('tok-d1-zh', '2026-11-17', '旧日建议'),
          generationToken: 'tok-d1-zh',
          triggerReason: 'DAY_ROLLOVER',
          validUntil: new Date('2026-11-17T23:59:59.000Z'),
          generatedAt: d1GeneratedAt,
        },
        {
          userId: userA.userId,
          locale: 'zh',
          date: '2026-11-18',
          signatureHash: 'sig-d2-v1',
          constraintHash: 'c',
          continuityHash: 'c',
          keyContext: { timezone: 'UTC' },
          summary: '当日首版建议',
          tags: [],
          resultVersion: 3,
          structuredResult: basePayload(
            'tok-d2-zh-v1',
            '2026-11-18',
            '当日首版建议',
          ),
          generationToken: 'tok-d2-zh-v1',
          triggerReason: 'DAY_ROLLOVER',
          validUntil: new Date('2026-11-18T23:59:59.000Z'),
          generatedAt: d2v1GeneratedAt,
        },
      ],
    });

    // Open d2-v1 -> out-of-order open for older d1 must be rejected
    const openedD2 = await engagementA.markOpened({
      userId: userA.userId,
      generationToken: 'tok-d2-zh-v1',
    });
    expect(openedD2.openedGenerationToken).toBe('tok-d2-zh-v1');
    const staleAttempt1 = await engagementPeer.markOpened({
      userId: userA.userId,
      generationToken: 'tok-d1-zh',
    });
    expect(staleAttempt1.openedGenerationToken).toBe('tok-d2-zh-v1');

    // Cross-user open must be a safe no-op
    const crossUser = await engagementPeer.markOpened({
      userId: userB.userId,
      generationToken: 'tok-d2-zh-v1',
    });
    expect(crossUser).toEqual({
      ok: true,
      openedGenerationToken: null,
      openedAt: null,
    });

    // In-place overwrite on d2 replaces tok-d2-zh-v1 -> tok-d2-zh-v2 (so openedRow lookup returns null)
    await db.aiTodaySuggestion.update({
      where: {
        ai_today_suggestion_user_locale_date_unique: {
          userId: userA.userId,
          locale: 'zh',
          date: '2026-11-18',
        },
      },
      data: {
        generationToken: 'tok-d2-zh-v2',
        signatureHash: 'sig-d2-v2',
        generatedAt: d2v2GeneratedAt,
        structuredResult: basePayload(
          'tok-d2-zh-v2',
          '2026-11-18',
          '当日新版建议',
        ),
      },
    });
    // Older d1 token (generated before openedAt) must STILL be rejected!
    const staleAttemptAfterOverwrite = await engagementPeer.markOpened({
      userId: userA.userId,
      generationToken: 'tok-d1-zh',
    });
    expect(staleAttemptAfterOverwrite.openedGenerationToken).toBe(
      'tok-d2-zh-v1',
    );

    // Cross-locale same-origin sibling (`en` with same date + signatureHash as `tok-d2-zh-v2`)
    await db.aiTodaySuggestion.create({
      data: {
        userId: userA.userId,
        locale: 'en',
        date: '2026-11-18',
        signatureHash: 'sig-d2-v2',
        constraintHash: 'c',
        continuityHash: 'c',
        keyContext: { timezone: 'UTC' },
        summary: 'Same-day English insight',
        tags: [],
        resultVersion: 3,
        structuredResult: basePayload(
          'tok-d2-en-v2',
          '2026-11-18',
          'Same-day English insight',
        ),
        generationToken: 'tok-d2-en-v2',
        triggerReason: 'PLAN_CHANGED',
        validUntil: new Date('2026-11-18T23:59:59.000Z'),
        generatedAt: new Date(d2v2GeneratedAt.getTime() + 1_000),
      },
    });
    await engagementA.markOpened({
      userId: userA.userId,
      generationToken: 'tok-d2-zh-v2',
    });
    const [orchEn] = services(
      { ...userA, locale: 'en', date: '2026-11-18', inputHash: 'sig-d2-v2' },
      { run: jest.fn() },
      () => 'sig-d2-v2',
    );
    const peekEn = await orchEn.peekCached({
      userId: userA.userId,
      locale: 'en',
      allowAi: true,
    });
    expect(peekEn.suggestion?.generationToken).toBe('tok-d2-en-v2');
    expect(peekEn.suggestion?.hasUnreadUpdate).toBe(false);
  });

  it('skips legacy FACT_FALLBACK rows and defaults trigger_reason = NULL rows to DAY_ROLLOVER on PostgreSQL', async () => {
    const input = await scope();
    await db.aiTodaySuggestion.createMany({
      data: [
        {
          userId: input.userId,
          locale: 'zh',
          date: '2026-11-18',
          signatureHash: 'sig-fallback',
          constraintHash: 'c',
          continuityHash: 'c',
          keyContext: { timezone: 'UTC' },
          summary: '假降级内容',
          tags: [],
          resultVersion: 2,
          structuredResult: {
            version: 2,
            suggestionId: 'tok-legacy-fallback',
            delivery: {
              state: 'FACT_FALLBACK',
              reasonCode: 'UPSTREAM_ERROR',
              generatedAt: null,
            },
            headline: '假降级',
            summary: '假降级内容',
            recommendation: { kind: 'RECOVER' },
            confidence: 'LOW',
            evidence: [],
            primaryIntent: null,
            secondaryIntents: [],
            validUntil: '2026-11-18T23:59:59.000Z',
          },
          generationToken: 'tok-legacy-fallback',
          triggerReason: null,
          validUntil: new Date('2026-11-18T23:59:59.000Z'),
          generatedAt: new Date('2026-11-18T08:00:00.000Z'),
        },
        {
          userId: input.userId,
          locale: 'zh',
          date: '2026-11-17',
          signatureHash: 'sig-valid-v2',
          constraintHash: 'c',
          continuityHash: 'c',
          keyContext: { timezone: 'UTC' },
          summary: '合法旧版 AI 建议',
          tags: [],
          resultVersion: 2,
          structuredResult: {
            version: 2,
            suggestionId: 'tok-legacy-valid',
            delivery: {
              state: 'GENERATED',
              reasonCode: 'GENERATED',
              generatedAt: '2026-11-17T08:00:00.000Z',
            },
            headline: '合法旧版标题',
            summary: '合法旧版 AI 建议',
            recommendation: { kind: 'RECOVER' },
            confidence: 'MEDIUM',
            evidence: [],
            primaryIntent: null,
            secondaryIntents: [],
            validUntil: '2026-11-17T23:59:59.000Z',
          },
          generationToken: 'tok-legacy-valid',
          triggerReason: null,
          validUntil: new Date('2026-11-17T23:59:59.000Z'),
          generatedAt: new Date('2026-11-17T08:00:00.000Z'),
        },
      ],
    });

    const [service] = services(input, { run: jest.fn() });
    const peek = await service.peekCached({
      userId: input.userId,
      locale: 'zh',
      allowAi: true,
    });
    expect(peek.accessState).toBe('ENABLED');
    expect(peek.suggestion?.generationToken).toBe('tok-legacy-valid');
    expect(peek.suggestion?.triggerReason).toBe('DAY_ROLLOVER');
  });
});
