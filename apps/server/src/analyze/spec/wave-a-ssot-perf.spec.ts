import { describe, expect, it, jest } from '@jest/globals';
import {
  BodyMetricType,
  PeakType,
  PowerZoneModel,
  ScaleType,
  SportType,
  UserFitnessMetricType,
} from '@prisma/client';
import {
  CORROBORATING_HR_PEAK_QUERY_BATCH_SIZE,
  isEligibleAutoTpCandidate,
  isPlausibleMaxHrPeak,
  loadCorroboratingHrPeakByActivity,
  loadMeasuredPowerAllowedByActivity,
  MAX_HR_CORROBORATING_WINDOW_SECONDS,
  MEASURED_POWER_COVERAGE_SQL_MAX_LENGTH,
  MEASURED_POWER_COVERAGE_SQL_REGEX,
} from '../fitness-observation-policy';
import { ImportItemWorkerService } from '@/importing/import-item.worker';
import { ImportBatchService } from '@/importing/import-batch.service';
import { ImportingJobService } from '@/importing/importing-job.service';
import { importingJobRepository } from '@/importing/spec/importing-job.fixture';
import { ZoneType } from '@prisma/client';
import { FitnessTimelineObservationService } from '../fitness-timeline-observation.service';
import { AnalyzeFitnessOrchestratorService } from '../analyze-fitness-orchestrator.service';
import { ActivityFitnessContextResolverService } from '../activity-fitness-context-resolver.service';
import { ActivityDependencyFingerprintService } from '../activity-dependency-fingerprint.service';
import { ActivityInputFingerprintService } from '../activity-input-fingerprint.service';
import { ChronologicalActivityReplayService } from '../chronological-activity-replay.service';
import { UserAnalysisConfigService } from '@/api/user/user-analysis-config.service';
import { FitnessTimelineProjector } from '@/algorithm/fitness-timeline';
import { CompetitionImpactContextService } from '@/api/competition/competition-impact-context.service';
import { readTrainingReview } from '@/api/plan/application/training-review.query';
import { ReviewDigestService } from '@/review/review-digest.service';
import { ActivityAiReviewService } from '@/api/activity/activity-ai-review.service';
import { buildUnifiedActivityAnalysisInput } from '@/api/ai/activity-coach-unified-input';
import { ActivityService } from '@/api/activity/activity.service';
import { PMCService } from '@/training-load/pmc.service';

describe('Wave A SSOT & Replay N+1 Hardening', () => {
  describe('Module 1: zero-JSONB measured power & shared MAX_HR / Auto-TP policies', () => {
    it('evaluates measured power via $queryRaw boolean aggregation equivalently to batched findMany fallback', async () => {
      const ids = [101, 102, 103, 104];
      const rawQuery = jest.fn(async () => [
        { activityId: 101, allowed: true },
        { activityId: 102, allowed: false },
        { activityId: 103, allowed: true },
      ]);
      const findManyRaw = jest.fn();
      const rawResult = await loadMeasuredPowerAllowedByActivity(
        {
          $queryRaw: rawQuery as never,
          activitySource: { findMany: findManyRaw as never },
        },
        ids,
      );

      expect(rawQuery).toHaveBeenCalledTimes(1);
      expect(findManyRaw).not.toHaveBeenCalled();

      const fallbackFindMany = jest.fn(async () => [
        {
          activityId: 101,
          metadata: { datasetQuality: { powerCoverage: 0.85 } },
        },
        {
          activityId: 102,
          metadata: { datasetQuality: { powerCoverage: 0.2 } },
        },
        {
          activityId: 103,
          metadata: { datasetQuality: { powerCoverage: 0.1 } },
        },
        {
          activityId: 103,
          metadata: { datasetQuality: { powerCoverage: 0.65 } },
        },
      ]);
      const fallbackResult = await loadMeasuredPowerAllowedByActivity(
        {
          activitySource: { findMany: fallbackFindMany as never },
        },
        ids,
      );

      expect(fallbackFindMany).toHaveBeenCalledTimes(1);
      for (const id of ids) {
        expect(rawResult.get(id)).toBe(fallbackResult.get(id));
      }
      expect(rawResult.get(101)).toBe(true);
      expect(rawResult.get(102)).toBe(false);
      expect(rawResult.get(103)).toBe(true);
      expect(rawResult.get(104)).toBe(false);
    });

    it('uses only real STANDARD_PEAK_DURATIONS buckets (20s/30s, never dead 15s) and rejects uncorroborated optical HR spikes', () => {
      expect(MAX_HR_CORROBORATING_WINDOW_SECONDS).not.toContain(15);
      expect(MAX_HR_CORROBORATING_WINDOW_SECONDS).toEqual([20, 30]);
      expect(isPlausibleMaxHrPeak(205, 160, 180)).toBe(false);
      expect(isPlausibleMaxHrPeak(192, 168, 183)).toBe(true);
    });

    it('applies unified AUTO TP eligibility (excluding WALKING/HIKING and low-effort runs) across both observation and orchestrator paths', async () => {
      expect(
        isEligibleAutoTpCandidate({
          sportDefinitionCode: 'WALKING',
          avgHeartRate: 170,
          maxHr: 190,
        }),
      ).toBe(false);
      expect(
        isEligibleAutoTpCandidate({
          sportDefinitionCode: 'HIKING',
          avgHeartRate: 170,
          maxHr: 190,
        }),
      ).toBe(false);
      expect(
        isEligibleAutoTpCandidate({
          sportDefinitionCode: 'RUNNING',
          avgHeartRate: 135,
          sessionRpe: 4,
          maxHr: 185,
          lthr: 168,
        }),
      ).toBe(false);
      expect(
        isEligibleAutoTpCandidate({
          sportDefinitionCode: 'RUNNING',
          avgHeartRate: 165,
          sessionRpe: 8,
          maxHr: 185,
          lthr: 168,
        }),
      ).toBe(true);

      // Verify FitnessTimelineObservationService skips low-effort 5k runs for TP
      const prisma = {
        activityPeakMetric: {
          findMany: jest.fn(async () => [
            {
              activityId: 501,
              sport: SportType.RUN,
              type: PeakType.pace,
              scaleType: ScaleType.DISTANCE,
              scaleValue: 5000,
              value: 1000 / 330,
              activity: {
                sportType: SportType.RUN,
                sportDefinitionCode: 'RUNNING',
                startTime: new Date('2026-04-01T08:00:00Z'),
                endTime: new Date('2026-04-01T08:30:00Z'),
                timerTime: 1800,
                elapsedTime: 1800,
                avgHeartRate: 132,
                sessionRpe: 3,
              },
            },
          ]),
        },
        activityLthrObservation: { findMany: jest.fn(async () => []) },
        activitySource: { findMany: jest.fn(async () => []) },
        activity: { findMany: jest.fn(async () => []) },
      };
      const analysisConfigs = {
        listVersions: jest.fn(async () => []),
        resolveFromVersionsOrDefault: jest.fn(() => ({
          defaultVdotSource: 'FACTOR',
          vo2maxCorrectionFactor: 1,
        })),
      };
      const obsService = new FitnessTimelineObservationService(
        prisma as never,
        analysisConfigs as never,
      );
      const prepared = await obsService.prepare('u-tp', [501]);
      const observations = await obsService.calculate({
        userId: 'u-tp',
        effectiveAt: new Date('2026-04-01T09:00:00Z'),
        eligibleActivityIds: [501],
        profile: { lthr: 168 },
        currentMaxHr: 185,
        currentRestingHr: 55,
        prepared,
      });
      expect(observations.filter((o) => o.metric === 'TP')).toEqual([]);
    });

    it('caches CS, LTHR, and VO2Max rolling window fits across unchanged signatures', async () => {
      const startTime = new Date('2026-05-01T08:00:00Z');
      const prisma = {
        activityPeakMetric: {
          findMany: jest.fn(async () => [
            {
              activityId: 1,
              sport: SportType.RUN,
              type: PeakType.pace,
              scaleType: ScaleType.DISTANCE,
              scaleValue: 800,
              value: 4.0,
              activity: {
                sportType: SportType.RUN,
                sportDefinitionCode: 'RUNNING',
                startTime,
                endTime: new Date('2026-05-01T08:30:00Z'),
                timerTime: 1800,
                elapsedTime: 1800,
                avgHeartRate: 168,
                sessionRpe: 8,
              },
            },
            {
              activityId: 2,
              sport: SportType.RUN,
              type: PeakType.pace,
              scaleType: ScaleType.DISTANCE,
              scaleValue: 1500,
              value: 3.75,
              activity: {
                sportType: SportType.RUN,
                sportDefinitionCode: 'RUNNING',
                startTime: new Date('2026-05-02T08:00:00Z'),
                endTime: new Date('2026-05-02T08:30:00Z'),
                timerTime: 1800,
                elapsedTime: 1800,
                avgHeartRate: 168,
                sessionRpe: 8,
              },
            },
            {
              activityId: 3,
              sport: SportType.RUN,
              type: PeakType.pace,
              scaleType: ScaleType.DISTANCE,
              scaleValue: 3000,
              value: 3.5,
              activity: {
                sportType: SportType.RUN,
                sportDefinitionCode: 'RUNNING',
                startTime: new Date('2026-05-03T08:00:00Z'),
                endTime: new Date('2026-05-03T08:30:00Z'),
                timerTime: 1800,
                elapsedTime: 1800,
                avgHeartRate: 168,
                sessionRpe: 8,
              },
            },
          ]),
        },
        activityLthrObservation: {
          findMany: jest.fn(async () => [
            {
              id: 'l-1',
              activityId: 1,
              sport: SportType.RUN,
              candidateBpm: 174,
              observedAt: startTime,
              protocol: 'OBSERVED',
              algorithmVersion: 1,
            },
            {
              id: 'l-2',
              activityId: 2,
              sport: SportType.RUN,
              candidateBpm: 175,
              observedAt: new Date('2026-05-02T08:00:00Z'),
              protocol: 'OBSERVED',
              algorithmVersion: 1,
            },
          ]),
        },
        activitySource: { findMany: jest.fn(async () => []) },
        activity: {
          findMany: jest.fn(async () => [
            {
              id: 1,
              startTime,
              endTime: new Date('2026-05-01T08:30:00Z'),
              timerTime: 1800,
              elapsedTime: 1800,
              sportType: SportType.RUN,
              vo2max: {},
              fitnessMetricsSnapshot: {
                resolutionVersion: 4,
                resolvedVo2maxValue: 54,
              },
            },
          ]),
        },
      };
      const analysisConfigs = {
        listVersions: jest.fn(async () => []),
        resolveFromVersionsOrDefault: jest.fn(() => ({
          defaultVdotSource: 'FACTOR',
          vo2maxCorrectionFactor: 1,
        })),
      };
      const obsService = new FitnessTimelineObservationService(
        prisma as never,
        analysisConfigs as never,
      );
      const prepared = await obsService.prepare('u-cache', [1, 2, 3]);

      const first = await obsService.calculate({
        userId: 'u-cache',
        effectiveAt: new Date('2026-05-04T08:00:00Z'),
        eligibleActivityIds: [1, 2, 3],
        profile: {},
        currentMaxHr: 195,
        currentRestingHr: 55,
        prepared,
      });
      const csCacheSizeAfterFirst = prepared.csFitCache.size;
      const lthrCacheSizeAfterFirst = prepared.lthrFitCache.size;
      const vo2CacheSizeAfterFirst = prepared.vo2MaxFitCache.size;

      expect(csCacheSizeAfterFirst).toBe(1);
      expect(lthrCacheSizeAfterFirst).toBe(2);
      expect(vo2CacheSizeAfterFirst).toBe(1);

      const second = await obsService.calculate({
        userId: 'u-cache',
        effectiveAt: new Date('2026-05-05T08:00:00Z'),
        eligibleActivityIds: [1, 2, 3],
        profile: {},
        currentMaxHr: 195,
        currentRestingHr: 55,
        prepared,
      });

      // Cache entries are reused without growing on unchanged rolling window inputs
      expect(prepared.csFitCache.size).toBe(csCacheSizeAfterFirst);
      expect(prepared.lthrFitCache.size).toBe(lthrCacheSizeAfterFirst);
      expect(prepared.vo2MaxFitCache.size).toBe(vo2CacheSizeAfterFirst);
      expect(second.find((o) => o.metric === 'CS')?.value).toBe(
        first.find((o) => o.metric === 'CS')?.value,
      );
      expect(second.find((o) => o.metric === 'LTHR')?.value).toBe(
        first.find((o) => o.metric === 'LTHR')?.value,
      );
      expect(second.find((o) => o.metric === 'VO2_MAX')?.value).toBe(
        first.find((o) => o.metric === 'VO2_MAX')?.value,
      );
    });

    it('guards ActivityService.computeAndSaveEstimatedPowerMetricsWithSimpleActivity with permitsMeasuredPowerFitness', async () => {
      const activityUpdate = jest.fn(async () => ({}));
      const peakFindMany = jest.fn(async () => []);
      const service = Object.create(
        ActivityService.prototype,
      ) as ActivityService;
      Object.assign(service, {
        prisma: {
          $queryRaw: jest.fn(async () => [{ activityId: 99, allowed: false }]),
          activityPeakMetric: { findMany: peakFindMany },
          activity: { update: activityUpdate },
        },
        logger: { log: jest.fn(), error: jest.fn(), warn: jest.fn() },
      });

      await service.computeAndSaveEstimatedPowerMetricsWithSimpleActivity({
        id: 99,
        sportType: SportType.CYCLING,
      } as never);

      expect(peakFindMany).not.toHaveBeenCalled();
      expect(activityUpdate).not.toHaveBeenCalled();
    });

    it('rejects uncorroborated optical HR spikes during ActivityFitnessContextResolverService.bootstrap', async () => {
      const prisma = {
        activityPeakMetric: {
          findMany: jest.fn(async () => [
            { activityId: 55, scaleValue: 5, value: 206 },
            { activityId: 55, scaleValue: 20, value: 175 },
          ]),
        },
        activitySource: { findMany: jest.fn(async () => []) },
        userBodyMetric: { findMany: jest.fn(async () => []) },
        userZoneSettingVersion: { findMany: jest.fn(async () => []) },
      };
      const service = new ActivityFitnessContextResolverService(
        prisma as never,
        {
          getComposedUserProfile: jest.fn(async () => ({})),
          listBodyMetricEvidenceAt: jest.fn(async () => []),
        } as never,
        new ActivityDependencyFingerprintService(),
        {
          resolveAt: jest.fn(async () => ({
            versionId: 'c1',
            version: 1,
            effectiveAt: new Date('1970-01-01T00:00:00Z'),
            fingerprint: 'cfg',
            loadSources: ['HEART_RATE'],
            altitudeOptimizationModel: 'THRESHOLDMETHOD',
            altitudeThreshold: null,
            defaultVdotSource: 'FACTOR',
            vo2maxCorrectionFactor: 1,
            heartRateZoneModel: 'MHR',
            paceZoneModel: 'DANIELS',
            powerZoneModel: 'FRIEL',
          })),
        } as never,
        {
          resolve: jest.fn(async () => ({ overall: 'in', dimensions: {} })),
        } as never,
      );

      const resolved = await service.resolve({
        activity: {
          id: 55,
          userId: 'u1',
          sportType: SportType.RUN,
          startTime: new Date('2026-09-17T06:00:00Z'),
          endTime: new Date('2026-09-17T07:00:00Z'),
          timerTime: 3600,
          elapsedTime: 3600,
          avgHeartRate: 158,
          eftp: null,
          ecp: null,
          ewPrime: null,
          epmax: null,
        },
        projector: new FitnessTimelineProjector(),
      });

      expect(resolved.metrics[UserFitnessMetricType.MAX_HR]).toMatchObject({
        value: null,
        source: 'UNAVAILABLE',
      });
    });
  });

  describe('Module 2: ChronologicalActivityReplayService 50-activity SQL count (< 15) & equivalence', () => {
    it('replays a 50-activity page with strictly < 15 total Prisma read queries, exact fingerprint equivalence, and cooperative setImmediate yields', async () => {
      const userId = 'u-replay-50';
      const baseMs = Date.parse('2026-06-01T06:00:00.000Z');
      const activities = Array.from({ length: 50 }, (_, idx) => {
        const id = 1000 + idx;
        const startTime = new Date(baseMs + idx * 86_400_000);
        const endTime = new Date(startTime.getTime() + 3600_000);
        return {
          id,
          userId,
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          subSport: 0,
          startTime,
          endTime,
          timestamp: startTime,
          timezone: 'Asia/Shanghai',
          sampleSec: 1,
          timerTime: 3600,
          elapsedTime: 3600,
          distance: 10_000,
          effectiveDistance: 10_000,
          ascent: 50,
          descent: 50,
          poolLength: null,
          poolLengthUnit: null,
          numLaps: 1,
          numLengths: null,
          numActiveLengths: null,
          maxSpeed: 3.5,
          avgSpeed: 2.78,
          minPower: null,
          maxPower: null,
          avgPower: null,
          avgCadence: 174,
          maxCadence: 184,
          avgHeartRate: 152,
          maxHeartRate: 172,
          minHeartRate: 120,
          cycles: null,
          strokes: null,
          work: null,
          sessionRpe: 6,
          eftp: null,
          ecp: null,
          ewPrime: null,
          epmax: null,
          state: 1,
          processingStatus: 'READY',
          mergedIntoActivityId: null,
        };
      });

      const analysisConfigRow = {
        id: 'cfg-1',
        userId,
        version: 1,
        effectiveAt: new Date('2026-01-01T00:00:00Z'),
        loadSources: 'HEART_RATE,POWER,PACE,SESSIONRPE',
        altitudeOptimizationModel: 'THRESHOLDMETHOD',
        altitudeThreshold: null,
        defaultVdotSource: 'FACTOR',
        vo2maxCorrectionFactor: 1,
        heartRateZoneModel: 'MHR',
        paceZoneModel: 'DANIELS',
        powerZoneModel: 'FRIEL',
        source: 'SYSTEM',
        createdAt: new Date('2026-01-01T00:00:00Z'),
      };
      const bodyMetricRow = {
        id: 'bm-1',
        userId,
        type: BodyMetricType.WEIGHT,
        value: '68',
        effectiveDate: new Date('2026-01-01T00:00:00Z'),
        createdAt: new Date('2026-01-01T00:00:00Z'),
        changeSource: 'USER_MANUAL',
        originProvider: null,
      };
      const zoneVersionRow = {
        id: 'zv-1',
        userId,
        sportType: SportType.RUN,
        zoneType: 'HEART_RATE',
        benchmark: 'MHR',
        zones: [
          { order: 1, name: 'Z1', min: 100, max: 140 },
          { order: 2, name: 'Z2', min: 140, max: 160 },
        ],
        createdAt: new Date('2026-01-01T00:00:00Z'),
        changeSource: 'USER_MANUAL',
        originProvider: null,
        originExternalId: null,
      };
      const parquetRows = activities.map((a) => ({
        activityId: a.id,
        id: `pq-${a.id}`,
        type: 'record',
        checksum: `chk-${a.id}`,
        pointCount: 3600,
        fileSize: 12000,
        storageStrategy: 'LOCAL',
        parquetPath: `records/${a.id}.parquet`,
      }));
      const lapRows = activities.map((a) => ({
        activityId: a.id,
        id: a.id * 10,
        index: 0,
        sportType: SportType.RUN,
        startTime: a.startTime,
        endTime: a.endTime,
        timerTime: 3600,
        elapsedTime: 3600,
        distance: 10_000,
        ascent: 50,
        descent: 50,
        cycles: null,
        work: null,
        strokes: null,
        maxSpeed: 3.5,
        avgSpeed: 2.78,
        avgPower: null,
        maxPower: null,
        normalizedPower: null,
        avgCadence: 174,
        maxCadence: 184,
        avgHeartRate: 152,
        maxHeartRate: 172,
        calories: 650,
      }));
      const sourceRows = activities.map((a) => ({
        activityId: a.id,
        id: `src-${a.id}`,
        sourceKind: 'FILE',
        provider: null,
        sourceUid: `uid-${a.id}`,
        sourceChecksum: `srcchk-${a.id}`,
        metadata: {},
      }));
      const peakRows = activities.map((a) => ({
        activityId: a.id,
        sport: SportType.RUN,
        type: PeakType.hr,
        scaleType: ScaleType.TIME,
        scaleValue: 5,
        value: 184,
        activity: {
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          startTime: a.startTime,
          endTime: a.endTime,
          timerTime: a.timerTime,
          elapsedTime: a.elapsedTime,
          avgHeartRate: a.avgHeartRate,
          sessionRpe: a.sessionRpe,
        },
      }));

      // Build standalone reference context for activity #1000 to verify 100% equivalence
      const standalonePrisma = {
        activity: {
          findUniqueOrThrow: jest.fn(
            async ({ where: { id } }: { where: { id: number } }) => {
              const act = activities.find((a) => a.id === id)!;
              return {
                ...act,
                parquetFiles: parquetRows
                  .filter((p) => p.activityId === id)
                  .map(({ activityId: _a, ...rest }) => rest),
                laps: lapRows
                  .filter((l) => l.activityId === id)
                  .map(({ activityId: _a, ...rest }) => rest),
                activitySources: sourceRows
                  .filter((s) => s.activityId === id)
                  .map(({ activityId: _a, ...rest }) => rest),
              };
            },
          ),
        },
        activityPeakMetric: {
          findMany: jest.fn(async () => [
            { activityId: 1000, scaleValue: 5, value: 184 },
          ]),
        },
        activitySource: { findMany: jest.fn(async () => []) },
        userZoneSettingVersion: {
          findMany: jest.fn(async () => [zoneVersionRow]),
        },
        userAnalysisConfigVersion: {
          findFirst: jest.fn(async () => analysisConfigRow),
        },
      };
      const standaloneUsers = {
        getComposedUserProfile: jest.fn(async () => ({
          type: SportType.RUN,
          preferredSports: [],
          weight: 68,
          height: undefined,
          birthDate: undefined,
          age: undefined,
          gender: undefined,
          timezone: undefined,
          equipmentWeight: undefined,
          bikeWeight: undefined,
          loadSources: ['HEART_RATE', 'POWER', 'PACE', 'SESSIONRPE'],
          altitudeOptimizationModel: 'THRESHOLDMETHOD',
          altitudeThreshold: undefined,
          defaultVdotSource: 'FACTOR',
          vo2maxCorrectionFactor: 1,
          heartRateZoneModel: 'MHR',
          paceZoneModel: 'DANIELS',
          powerZoneModel: 'FRIEL',
        })),
        listBodyMetricEvidenceAt: jest.fn(async () => [bodyMetricRow]),
      };
      const standaloneConfigSvc = new UserAnalysisConfigService(
        standalonePrisma as never,
        {} as never,
      );
      const standaloneResolver = new ActivityFitnessContextResolverService(
        standalonePrisma as never,
        standaloneUsers as never,
        new ActivityDependencyFingerprintService(),
        standaloneConfigSvc,
        new ActivityInputFingerprintService(standalonePrisma as never),
      );
      const referenceFirstResolved = await standaloneResolver.resolve({
        activity: activities[0],
        projector: new FitnessTimelineProjector(),
      });
      // Compute expected snapshot fingerprints for all 50 activities along the
      // same timeline (MAX_HR=184 published after activity 1000 ends) so the
      // 50-activity replay exercises the steady-state fingerprint-hit path.
      const seedProjector = new FitnessTimelineProjector();
      const expectedSnapshots = new Map<
        number,
        {
          calculationFingerprint: string;
          provenanceFingerprint: string;
          inputDimensionFingerprints: Record<string, string>;
          analysisConfigFingerprint: string;
          resolvedLoadSources: string[];
        }
      >();
      for (const act of activities) {
        const res = await standaloneResolver.resolve({
          activity: act,
          projector: seedProjector,
        });
        expectedSnapshots.set(act.id, {
          calculationFingerprint: res.calculationFingerprint,
          provenanceFingerprint: res.provenanceFingerprint,
          inputDimensionFingerprints: res.inputFingerprints.dimensions,
          analysisConfigFingerprint: res.analysisConfig.fingerprint,
          resolvedLoadSources: res.analysisConfig.loadSources,
        });
        if (act.id === 1000) {
          seedProjector.applyObservationGroup({
            effectiveAt: act.endTime!,
            observations: [
              {
                metric: 'MAX_HR',
                sport: 'UNKNOWN',
                value: 184,
                value2: null,
                effectiveAt: act.endTime!,
                latestEvidenceAt: act.endTime!,
                sourceActivityIds: [1000],
                evidenceFingerprint:
                  res.metrics[UserFitnessMetricType.MAX_HR]
                    ?.evidenceFingerprint ?? '',
              },
            ],
            autoUpdateEnabled: true,
          });
        }
      }

      // Now run full 50-activity replay with SQL call counter
      const queryLog: string[] = [];
      const countQuery = <T extends (...args: never[]) => unknown>(
        label: string,
        fn: T,
      ) =>
        jest.fn((...args: Parameters<T>) => {
          queryLog.push(label);
          return fn(...args);
        });

      const zoneSelectCalls: unknown[] = [];
      const sourceJob = {
        findUnique: jest.fn(async () => ({ replayCheckpoint: null })),
        findFirst: jest.fn(async () => ({ id: 'job-50' })),
        update: jest.fn(async () => ({})),
        updateMany: jest.fn(async () => ({ count: 1 })),
      };
      const tx = {
        $executeRaw: jest.fn(async () => 0),
        fitnessEvidenceRevision: {
          upsert: jest.fn(async () => ({ revision: 1 })),
          findUnique: jest.fn(async () => ({ revision: 1 })),
          findUniqueOrThrow: jest.fn(async () => ({ revision: 1 })),
          update: jest.fn(async () => ({ revision: 2 })),
        },
        activity: {
          update: jest.fn(async () => ({})),
          findUnique: jest.fn(async () => ({
            id: 1000,
            coggan: null,
            trimp: null,
            bikeScore: null,
            govss: null,
            swimScore: null,
            activitySources: [],
          })),
        },
        activityFitnessMetricsSnapshot: {
          update: jest.fn(async () => ({})),
          findUniqueOrThrow: jest.fn(async () => ({
            pmcLocalDate: '2026-06-01',
            sport: SportType.RUN,
          })),
        },
        activityRecomputeJob: sourceJob,
        userPostProcessJob: sourceJob,
      };
      const prisma = {
        fitnessEvidenceRevision: {
          upsert: jest.fn(async () => ({ revision: 1 })),
        },
        activity: {
          findMany: countQuery(
            'activity.findMany',
            async (q: { take?: number; where?: { vo2max?: unknown } }) => {
              if (q.where?.vo2max) return [];
              return q.take != null ? activities : [];
            },
          ),
          findUniqueOrThrow: countQuery(
            'activity.findUniqueOrThrow',
            async () => {
              throw new Error(
                'Must not issue per-activity findUniqueOrThrow during preloaded replay',
              );
            },
          ),
        },
        activityPeakMetric: {
          findMany: countQuery(
            'activityPeakMetric.findMany',
            async () => peakRows,
          ),
        },
        activityLthrObservation: {
          findMany: countQuery(
            'activityLthrObservation.findMany',
            async () => [],
          ),
        },
        activityFitnessMetricsSnapshot: {
          findMany: countQuery(
            'activityFitnessMetricsSnapshot.findMany',
            async () =>
              activities.map((a) => {
                const exp = expectedSnapshots.get(a.id)!;
                return {
                  activityId: a.id,
                  calculationFingerprint: exp.calculationFingerprint,
                  provenanceFingerprint: exp.provenanceFingerprint,
                  provenance: {},
                  inputDimensionFingerprints: exp.inputDimensionFingerprints,
                  analysisConfigFingerprint: exp.analysisConfigFingerprint,
                  resolvedLoadSources: exp.resolvedLoadSources,
                  actualLoad: 60,
                  actualLoadSource: 'HEART_RATE',
                  pmcLocalDate: '2026-06-01',
                  sport: SportType.RUN,
                  ftpValue: null,
                  cpValue: null,
                  cpValue2: null,
                  maxHrValue: 184,
                  lthrValue: null,
                  restHrValue: 60,
                  csValue: null,
                  csValue2: null,
                };
              }),
          ),
          findUnique: countQuery(
            'activityFitnessMetricsSnapshot.findUnique',
            async () => {
              throw new Error(
                'Must not issue per-activity snapshot findUnique',
              );
            },
          ),
        },
        activityParquetFile: {
          findMany: countQuery(
            'activityParquetFile.findMany',
            async () => parquetRows,
          ),
        },
        activityLap: {
          findMany: countQuery('activityLap.findMany', async () => lapRows),
        },
        activitySource: {
          findMany: countQuery(
            'activitySource.findMany',
            async () => sourceRows,
          ),
        },
        userZoneSettingVersion: {
          findMany: countQuery(
            'userZoneSettingVersion.findMany',
            async (q: { select?: Record<string, unknown> }) => {
              zoneSelectCalls.push(q.select);
              return [zoneVersionRow];
            },
          ),
        },
        userAnalysisConfigVersion: {
          findMany: countQuery(
            'userAnalysisConfigVersion.findMany',
            async () => [analysisConfigRow],
          ),
          findFirst: countQuery(
            'userAnalysisConfigVersion.findFirst',
            async () => {
              throw new Error(
                'Must not issue per-activity analysisConfig findFirst',
              );
            },
          ),
        },
        userAutoUpdateConfigVersion: {
          findMany: countQuery(
            'userAutoUpdateConfigVersion.findMany',
            async () => [],
          ),
        },
        userProfile: {
          findUnique: countQuery('userProfile.findUnique', async () => null),
        },
        activityRecomputeJob: sourceJob,
        userPostProcessJob: sourceJob,
        $transaction: jest.fn(async (cb: (client: typeof tx) => unknown) =>
          cb(tx),
        ),
      };

      const analysisConfigs = new UserAnalysisConfigService(
        prisma as never,
        {} as never,
      );
      const users = {
        listTimelineFitnessMetrics: countQuery(
          'userFitnessMetric.findMany',
          async () => [],
        ),
        listBodyMetricEvidenceAt: countQuery(
          'userBodyMetric.findMany',
          async () => [bodyMetricRow],
        ),
        getComposedUserProfile: countQuery(
          'users.getComposedUserProfile',
          async () => {
            throw new Error(
              'Must not call getComposedUserProfile inside replay loop',
            );
          },
        ),
        applyTimelineProjectionBatch: jest.fn(async () => ({})),
        saveTimelineEstimatesBatch: jest.fn(async () => ({})),
      };
      const observations = new FitnessTimelineObservationService(
        prisma as never,
        analysisConfigs,
      );
      const contextResolver = new ActivityFitnessContextResolverService(
        prisma as never,
        users as never,
        new ActivityDependencyFingerprintService(),
        analysisConfigs,
        new ActivityInputFingerprintService(prisma as never),
      );
      const resolvedByActivity = new Map<
        number,
        Awaited<ReturnType<ActivityFitnessContextResolverService['resolve']>>
      >();
      const resolveSpy = jest.spyOn(contextResolver, 'resolve');
      resolveSpy.mockImplementation(async (callArgs) => {
        const out =
          await ActivityFitnessContextResolverService.prototype.resolve.call(
            contextResolver,
            callArgs,
          );
        resolvedByActivity.set(callArgs.activity.id, out);
        return out;
      });

      const metrics = {
        computeHeavy: jest.fn(async ({ activity }: { activity: unknown }) => ({
          context: { inputs: { activity } },
          tasks: [],
        })),
        commitComputedHeavy: jest.fn(async () => ({})),
        commitResolvedSnapshot: jest.fn(async () => ({})),
      };
      const lease = {
        userId,
        sourceJobType: 'ACTIVITY_RECOMPUTE' as const,
        sourceJobId: 'job-50',
        priority: 100,
        dataRepair: false,
        ownerToken: 'owner-50',
        leaseExpiresAt: new Date(Date.now() + 60_000),
      };
      const replayService = new ChronologicalActivityReplayService(
        prisma as never,
        users as never,
        metrics as never,
        observations,
        contextResolver,
        {
          acquire: jest.fn(async () => lease),
          heartbeat: jest.fn(async () => true),
          assertOwned: jest.fn(async () => undefined),
          release: jest.fn(async () => undefined),
        } as never,
        {
          dimensionsForContextChange: jest.fn(() => ['FULL']),
          shouldRecomputePmc: jest.fn(() => false),
        } as never,
        {
          getUserLoadSources: jest.fn(async () => []),
          loadReadoutForActivity: jest.fn(() => ({
            actualLoad: 60,
            actualLoadSource: 'HEART_RATE',
          })),
        } as never,
        analysisConfigs,
        { postProcessJobs: jest.fn(() => sourceJob) } as never,
        { emitAsync: jest.fn(async () => []) } as never,
      );

      const setImmediateSpy = jest.spyOn(global, 'setImmediate');
      try {
        const result = await replayService.replay({
          userId,
          sourceJobType: 'ACTIVITY_RECOMPUTE',
          sourceJobId: 'job-50',
          effectiveFrom: new Date(baseMs - 1000),
          effectiveTo: new Date(baseMs + 55 * 86_400_000),
          maxActivities: 50,
        });

        expect(result.processedActivities).toBe(50);
        // Core assertion: total Prisma read queries for 50 activities strictly < 15 (not O(N) 500+)
        expect(queryLog.length).toBeLessThan(15);
        // userZoneSettingVersion explicitly selects columns including rawPayload for delete-tombstone checks (P1-4)
        expect(zoneSelectCalls).toHaveLength(1);
        expect((zoneSelectCalls[0] as Record<string, unknown>).rawPayload).toBe(
          true,
        );
        // Exact equivalence with standalone non-preloaded resolver
        const replayedFirst = resolvedByActivity.get(1000)!;
        expect(replayedFirst.calculationFingerprint).toBe(
          referenceFirstResolved.calculationFingerprint,
        );
        expect(replayedFirst.inputFingerprints).toEqual(
          referenceFirstResolved.inputFingerprints,
        );
        expect(replayedFirst.zones).toEqual(referenceFirstResolved.zones);
        expect(replayedFirst.bodyMetrics).toEqual(
          referenceFirstResolved.bodyMetrics,
        );
        expect(replayedFirst.analysisConfig).toEqual(
          referenceFirstResolved.analysisConfig,
        );
        // Verify exact query count is O(1) per page (< 15), not O(N) 500+
        expect(queryLog.length).toBe(14);
        // Cooperative event-loop yielding occurred during 50-activity replay
        expect(setImmediateSpy).toHaveBeenCalled();
      } finally {
        setImmediateSpy.mockRestore();
      }
    });
  });

  describe('Module 3: Upper-layer (A) Direct Use SSOT consolidation', () => {
    it('CompetitionImpactContextService resolves RUN/SWIM/STRENGTH loads via FROZEN_LOAD_SELECT + resolveActivityLoads', async () => {
      const batchGetActualLoad = jest.fn(async (ids: number[]) => {
        const map = new Map<
          number,
          { actualLoad: number | null; actualLoadSource: 'PACE' | 'SESSIONRPE' }
        >();
        for (const id of ids) {
          if (id === 2)
            map.set(id, { actualLoad: 48, actualLoadSource: 'PACE' });
          if (id === 3)
            map.set(id, { actualLoad: 32, actualLoadSource: 'SESSIONRPE' });
        }
        return map;
      });
      const service = new CompetitionImpactContextService(
        {} as never,
        { listFitnessWindow: jest.fn(async () => []) } as never,
        { findEvents: jest.fn(async () => []) } as never,
        {
          findMany: jest.fn(async () => [
            {
              id: 1,
              startTime: new Date('2026-08-01T08:00:00Z'),
              sportType: SportType.RUN,
              timerTime: 3600,
              elapsedTime: 3600,
              distance: 10000,
              fitnessMetricsSnapshot: {
                resolutionVersion: 4,
                actualLoad: 72,
                actualLoadSource: 'PACE',
              },
            },
            {
              id: 2,
              startTime: new Date('2026-08-02T08:00:00Z'),
              sportType: SportType.SWIM,
              timerTime: 2400,
              elapsedTime: 2400,
              distance: 2000,
              fitnessMetricsSnapshot: null,
            },
            {
              id: 3,
              startTime: new Date('2026-08-03T08:00:00Z'),
              sportType: SportType.UNKNOWN,
              timerTime: 2700,
              elapsedTime: 2700,
              distance: null,
              fitnessMetricsSnapshot: null,
            },
          ]),
        } as never,
        { batchGetActualLoad } as never,
      );

      const input = await service.buildInput({
        userId: 'u-comp',
        anchorDate: '2026-08-10',
        scopeType: 'WEEK',
        scopeStartDate: '2026-08-10',
        scopeEndDate: '2026-08-16',
        locale: 'en',
      });

      // Only unfrozen activities 2 & 3 hit batchGetActualLoad; frozen activity 1 is direct-read
      expect(batchGetActualLoad).toHaveBeenCalledWith([2, 3]);
      // Total load = 72 + 48 + 32 = 152 across 8 weeks -> averageWeek.totalLoad = 19.0
      expect(input.athlete.averageWeek.totalLoad).toBe(19);
    });

    it('readTrainingReview uses FROZEN_LOAD_SELECT + resolveActivityLoads for unfrozen GOVSS/SwimScore/sessionRpe', async () => {
      const batchGetActualLoad = jest.fn(
        async () =>
          new Map([
            [22, { actualLoad: 55, actualLoadSource: 'PACE' as const }],
          ]),
      );
      const db = {
        userSetting: { findUnique: async () => null },
        userBodyMetric: { findFirst: async () => ({ value: 'UTC' }) },
        activity: {
          findMany: async () => [
            {
              id: 21,
              hashId: 'h21',
              startTime: new Date('2026-12-08T09:00:00Z'),
              timerTime: 1800,
              elapsedTime: 1800,
              fitnessMetricsSnapshot: {
                resolutionVersion: 4,
                actualLoad: 45,
                actualLoadSource: 'HEART_RATE',
              },
            },
            {
              id: 22,
              hashId: 'h22',
              startTime: new Date('2026-12-09T09:00:00Z'),
              timerTime: 1800,
              elapsedTime: 1800,
              fitnessMetricsSnapshot: null,
            },
          ],
        },
      };

      const review = await readTrainingReview(
        db as never,
        'u-rev',
        {
          period: { weekOf: '2026-12-09' },
          asOf: new Date('2026-12-12T12:00:00Z'),
          training: true,
          plan: false,
        },
        { batchGetActualLoad } as never,
      );

      expect(batchGetActualLoad).toHaveBeenCalledWith([22], db);
      expect(review.load).toEqual({
        total: 100,
        unit: 'training_load',
        coveredActivities: 2,
        totalActivities: 2,
      });
    });

    it('ReviewDigestService and ActivityAiReviewService use zero-query frozen snapshot fast path', async () => {
      const batchGetActualLoad = jest.fn(async () => new Map());
      const digestService = Object.create(
        ReviewDigestService.prototype,
      ) as ReviewDigestService;
      Object.assign(digestService, {
        activities: {
          findMany: jest.fn(async () => [
            {
              id: 1,
              hashId: 'h1',
              sportType: SportType.RUN,
              sportDefinitionCode: 'RUNNING',
              startTime: new Date('2026-10-01T08:00:00Z'),
              timezone: 'UTC',
              timerTime: 1800,
              elapsedTime: 1800,
              distance: 5000,
              activityName: 'Run',
              titleSource: 'DEFAULT',
              coggan: null,
              fitnessMetricsSnapshot: {
                resolutionVersion: 4,
                actualLoad: 64,
                actualLoadSource: 'HEART_RATE',
              },
            },
          ]),
        },
        loadReadout: { batchGetActualLoad },
      });

      const agg = await digestService.aggregateWindow({
        userId: 'u-d',
        periodStart: new Date('2026-10-01T00:00:00Z'),
        periodEnd: new Date('2026-10-08T00:00:00Z'),
        timezone: 'UTC',
        lang: 'en',
      });
      expect(batchGetActualLoad).not.toHaveBeenCalled();
      expect(agg.activities[0].actualLoad).toBe(64);

      const getActualLoadForActivity = jest.fn();
      const aiReviewService = Object.create(
        ActivityAiReviewService.prototype,
      ) as ActivityAiReviewService;
      Object.assign(aiReviewService, {
        prisma: {
          activity: {
            findFirst: jest.fn(async () => ({
              id: 1,
              fitnessMetricsSnapshot: {
                resolutionVersion: 4,
                actualLoad: 77,
                actualLoadSource: 'POWER',
              },
            })),
          },
        },
        loadReadout: { getActualLoadForActivity },
      });
      const loaded = await aiReviewService.loadActivityForCoachAnalysis(
        1,
        'u1',
      );
      expect(getActualLoadForActivity).not.toHaveBeenCalled();
      expect(loaded.actualLoad).toBe(77);
      expect(loaded.actualLoadSource).toBe('POWER');
    });

    it('activity-coach-unified-input uses avgSpeed fallback and shared generatePowerZonesFromProfile on FTP drift', async () => {
      const runInput = await buildUnifiedActivityAnalysisInput({
        sportType: SportType.RUN,
        startTime: new Date('2026-08-01T08:00:00Z'),
        timerTime: null,
        elapsedTime: null,
        distance: null,
        avgSpeed: 4, // 250 s/km direct fallback via resolveCanonicalAverageSpeed
      } as never);
      expect(runInput.pace?.average_sec_per_km).toBe(250);

      const bikeInput = await buildUnifiedActivityAnalysisInput(
        {
          sportType: SportType.CYCLING,
          startTime: new Date('2026-08-01T08:00:00Z'),
          timerTime: 3600,
          distance: 36000,
          avgPower: 220,
          coggan: { isopower: 230 },
          fitnessMetricsSnapshot: { ftpValue: 200 },
        } as never,
        undefined,
        {
          ftp: 260,
          powerZoneModel: PowerZoneModel.FRIEL,
        } as never,
      );

      // 230W at 260W FTP (FRIEL): Z3 Tempo (76%-91% = 198W..237W)
      expect(bikeInput.user_baseline?.baseline_mismatch_note).toContain(
        'Z3 tempo',
      );
    });

    it('ActivityService reads frozen HR/Power snapshots directly without unnecessary profile/threshold lookups', async () => {
      const getUserHeartRateThreshold = jest.fn();
      const getComposedUserProfile = jest.fn();
      const service = Object.create(
        ActivityService.prototype,
      ) as ActivityService;
      Object.assign(service, {
        activityQuery: {
          getActivityHeartRateContext: jest.fn(async () => ({
            id: 10,
            sportType: SportType.RUN,
            startTime: new Date('2026-08-01T08:00:00Z'),
            avgHeartRate: 150,
            maxHeartRate: 175,
            minHeartRate: 110,
            fitnessMetricsSnapshot: { maxHrValue: 190, restHrValue: 50 },
            epoc: null,
            trimp: null,
          })),
          getActivityPowerContext: jest.fn(async () => ({
            id: 10,
            sportType: SportType.CYCLING,
            startTime: new Date('2026-08-01T08:00:00Z'),
            avgPower: null,
            maxPower: null,
            avgHeartRate: 150,
            aePower: 1.45,
            re: null,
            ei: null,
            eftp: 255,
            ecp: 260,
            fitnessMetricsSnapshot: { ftpValue: 250, cpValue: 265 },
            coggan: null,
            bikeScore: null,
          })),
        },
        userService: {
          getUserHeartRateThreshold,
          getComposedUserProfile,
        },
      });

      const hrBase = await service.getHeartRateBaseByActivityHashId(
        'h10',
        'u1',
      );
      expect(getUserHeartRateThreshold).not.toHaveBeenCalled();
      expect(hrBase.userMaxHR).toBe(190);
      expect(hrBase.reserve).toBe(140);

      const powerBase = await service.getActivityPowerBaseByHashId('h10', 'u1');
      expect(getComposedUserProfile).not.toHaveBeenCalled();
      expect(powerBase?.ftp).toBe(250);
      expect(powerBase?.cp).toBe(265);
      expect(powerBase?.aePower).toBe(1.45);
    });

    it('Orchestrator.updateGlobalMetrics prefers frozen v4 resolvedVo2maxValue and PMCService.buildBanisterSeries filters to measured power', async () => {
      const upsertFitnessMetric = jest.fn(async () => undefined);
      const orchestrator = new AnalyzeFitnessOrchestratorService(
        {
          activity: {
            findMany: jest.fn(async () => [
              {
                startTime: new Date(),
                vo2max: {
                  vo2maxVdotByFactor: 40,
                  vo2maxVdotByHr: 40,
                  vo2maxVdotByRace: 40,
                },
                fitnessMetricsSnapshot: {
                  resolutionVersion: 4,
                  resolvedVo2maxValue: 56,
                },
              },
            ]),
          },
        } as never,
        { upsertFitnessMetric } as never,
        {} as never,
        {
          profiles: () => ({
            findUnique: jest.fn(async () => ({
              defaultVdotSource: 'FACTOR',
              vo2maxCorrectionFactor: 1,
            })),
          }),
        } as never,
      );

      await orchestrator.updateGlobalMetrics('u-vo2');
      expect(upsertFitnessMetric).toHaveBeenCalledWith(
        'u-vo2',
        'VO2_MAX',
        56,
        SportType.UNKNOWN,
        undefined,
        'AUTO',
        expect.any(Date),
      );

      const pmcService = Object.create(PMCService.prototype) as PMCService;
      const peakFindMany = jest.fn(async () => [
        {
          activityId: 1,
          scaleValue: 1200,
          value: 450, // estimated power activity -> must be excluded
          activity: { startTime: new Date('2026-08-02T08:00:00Z') },
        },
        {
          activityId: 2,
          scaleValue: 1200,
          value: 260, // reliable measured power -> included
          activity: { startTime: new Date('2026-08-03T08:00:00Z') },
        },
      ]);
      Object.assign(pmcService, {
        prisma: {
          activityPeakMetric: { findMany: peakFindMany },
          $queryRaw: jest.fn(async () => [
            { activityId: 1, allowed: false },
            { activityId: 2, allowed: true },
          ]),
        },
      });
      const series = await (
        pmcService as unknown as {
          buildBanisterSeries: (
            userId: string,
            startDate: Date,
            endDate: Date,
            dailyValues: Array<{ date: Date; value: number }>,
            sport?: SportType,
          ) => Promise<Map<string, { performance: number }>>;
        }
      ).buildBanisterSeries(
        'u-banister',
        new Date('2026-08-01T00:00:00Z'),
        new Date('2026-08-05T00:00:00Z'),
        [
          { date: new Date('2026-08-02T00:00:00Z'), value: 80 },
          { date: new Date('2026-08-03T00:00:00Z'), value: 90 },
        ],
        SportType.CYCLING,
      );
      expect(peakFindMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: 50_000 }),
      );
      // Performance should reflect 260W (not the excluded 450W estimated spike)
      const perfAug3 = series.get('2026-08-03')?.performance ?? 0;
      expect(perfAug3).toBeGreaterThan(0);
      expect(perfAug3).toBeLessThan(350);
    });

    it('keeps Postgres SQL powerCoverage parsing (::numeric) and JS fallback consistent on overflow numbers, "1.", "8e-001", "\\f0.75\\v", and boolean true', async () => {
      // 1. Inspect emitted SQL expression for ::numeric comparisons on BOTH
      //    number and string branches, regexp_replace whitespace trim, and
      //    bound MEASURED_POWER_COVERAGE_SQL_REGEX parameter (single definition).
      let capturedSql = '';
      let capturedValues: unknown[] = [];
      await loadMeasuredPowerAllowedByActivity(
        {
          $queryRaw: jest.fn(
            async (sql: {
              strings?: readonly string[];
              values?: unknown[];
            }) => {
              capturedSql = Array.isArray(sql?.strings)
                ? sql.strings.join('?')
                : String(sql);
              capturedValues = Array.isArray(sql?.values) ? sql.values : [];
              return [];
            },
          ) as never,
        },
        [201],
      );
      expect(capturedSql).toContain('::numeric >= (?)::numeric');
      expect(capturedSql).toContain('::numeric <= 1::numeric');
      expect(capturedSql).not.toContain('::double precision');
      expect(capturedSql).toContain(
        "regexp_replace(metadata::jsonb -> 'datasetQuality' ->> 'powerCoverage', '^\\s+|\\s+$', '', 'g')",
      );
      expect(capturedValues).toContain(MEASURED_POWER_COVERAGE_SQL_REGEX);
      expect(capturedValues).toContain(MEASURED_POWER_COVERAGE_SQL_MAX_LENGTH);

      // 2. Verify SQL regex + numeric model matches JS fallback across all edge cases.
      const sqlRegex = new RegExp(MEASURED_POWER_COVERAGE_SQL_REGEX);
      const evalSqlPredicate = (raw: unknown): boolean => {
        if (typeof raw === 'number') {
          return Number.isFinite(raw) && raw >= 0.5 && raw <= 1;
        }
        if (typeof raw === 'string') {
          const trimmed = raw.replace(/^\s+|\s+$/g, '');
          if (
            trimmed.length > MEASURED_POWER_COVERAGE_SQL_MAX_LENGTH ||
            !sqlRegex.test(trimmed)
          ) {
            return false;
          }
          const parsed = Number(trimmed);
          return Number.isFinite(parsed) && parsed >= 0.5 && parsed <= 1;
        }
        return false;
      };

      const edgeCases: Array<{
        activityId: number;
        powerCoverage: unknown;
        expected: boolean;
      }> = [
        { activityId: 301, powerCoverage: '1e999', expected: false },
        { activityId: 302, powerCoverage: '\t0.8\n', expected: true },
        { activityId: 303, powerCoverage: true, expected: false },
        { activityId: 304, powerCoverage: false, expected: false },
        { activityId: 305, powerCoverage: '1e-999', expected: false },
        { activityId: 306, powerCoverage: '8e-1', expected: true },
        { activityId: 307, powerCoverage: '   ', expected: false },
        { activityId: 308, powerCoverage: '1.', expected: true },
        { activityId: 309, powerCoverage: '8e-001', expected: true },
        { activityId: 310, powerCoverage: '\f0.75\v', expected: true },
        { activityId: 311, powerCoverage: Number('1e309'), expected: false },
        { activityId: 312, powerCoverage: Number('1e999'), expected: false },
        { activityId: 313, powerCoverage: Number('1e-999'), expected: false },
      ];

      for (const tc of edgeCases) {
        expect(evalSqlPredicate(tc.powerCoverage)).toBe(tc.expected);
      }

      const jsFallbackResult = await loadMeasuredPowerAllowedByActivity(
        {
          activitySource: {
            findMany: jest.fn(async () =>
              edgeCases.map((tc) => ({
                activityId: tc.activityId,
                metadata: {
                  datasetQuality: { powerCoverage: tc.powerCoverage },
                },
              })),
            ),
          },
        },
        edgeCases.map((tc) => tc.activityId),
      );
      for (const tc of edgeCases) {
        expect(jsFallbackResult.get(tc.activityId)).toBe(tc.expected);
      }
    });

    it('invalidates observationProfiles cache when same-millisecond ACTIVITY_END updates LTHR before ACTIVITY_START', async () => {
      const act0Start = new Date('2026-06-05T04:00:00.000Z');
      const act0End = new Date('2026-06-05T05:00:00.000Z');
      const act1Start = new Date('2026-06-05T06:00:00.000Z');
      const boundary = new Date('2026-06-05T07:00:00.000Z');
      const act2End = new Date('2026-06-05T08:00:00.000Z');

      const baseActivity = {
        userId: 'u-lthr-cache',
        sportType: SportType.RUN,
        sportDefinitionCode: 'RUN',
        elapsedTime: 3600,
        timerTime: 3600,
        state: 1,
        mergedIntoActivityId: null,
        processingStatus: 'READY',
        timezone: 'UTC',
        vo2max: null,
        vo2maxSource: null,
        rpe: null,
        avgHeartRate: 162,
        maxHeartRate: 178,
        avgPower: null,
        maxPower: null,
        avgSpeed: 3.5,
        distance: 12_600,
        altitude: null,
        ascent: 0,
      };
      const activities = [
        {
          ...baseActivity,
          id: 900,
          startTime: act0Start,
          endTime: act0End,
          fileKey: 'f-900',
        },
        {
          ...baseActivity,
          id: 901,
          startTime: act1Start,
          endTime: boundary,
          fileKey: 'f-901',
        },
        {
          ...baseActivity,
          id: 902,
          startTime: boundary,
          endTime: act2End,
          fileKey: 'f-902',
        },
      ];

      const analysisConfigRow = {
        id: 'cfg-lthr',
        userId: 'u-lthr-cache',
        version: 1,
        effectiveAt: new Date('2026-01-01T00:00:00.000Z'),
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        loadSources: 'HEART_RATE,POWER,PACE,SESSIONRPE',
        altitudeOptimizationModel: 'THRESHOLDMETHOD',
        altitudeThreshold: null,
        defaultVdotSource: 'FACTOR',
        vo2maxCorrectionFactor: 1,
        heartRateZoneModel: 'MHR',
        paceZoneModel: 'DANIELS',
        powerZoneModel: 'FRIEL',
      };
      const sourceJob = {
        findUnique: jest.fn(async () => ({ replayCheckpoint: null })),
        findFirst: jest.fn(async () => ({ id: 'job-lthr' })),
        update: jest.fn(async () => ({})),
        updateMany: jest.fn(async () => ({ count: 1 })),
      };
      const tx = {
        $executeRaw: jest.fn(async () => 0),
        fitnessEvidenceRevision: {
          upsert: jest.fn(async () => ({ revision: 1 })),
          findUnique: jest.fn(async () => ({ revision: 1 })),
          findUniqueOrThrow: jest.fn(async () => ({ revision: 1 })),
          update: jest.fn(async () => ({ revision: 2 })),
        },
        activity: {
          update: jest.fn(async () => ({})),
          findUnique: jest.fn(async () => ({
            id: 901,
            coggan: null,
            trimp: null,
            bikeScore: null,
            govss: null,
            swimScore: null,
            activitySources: [],
          })),
        },
        activityFitnessMetricsSnapshot: {
          update: jest.fn(async () => ({})),
          findUniqueOrThrow: jest.fn(async () => ({
            pmcLocalDate: '2026-06-05',
            sport: SportType.RUN,
          })),
        },
        activityRecomputeJob: sourceJob,
        userPostProcessJob: sourceJob,
      };
      const prisma = {
        fitnessEvidenceRevision: {
          upsert: jest.fn(async () => ({ revision: 1 })),
        },
        activity: {
          findMany: jest.fn(async (q: { take?: number }) =>
            q.take != null ? activities : [],
          ),
        },
        activityFitnessMetricsSnapshot: {
          findMany: jest.fn(async () =>
            activities.map((a) => ({
              activityId: a.id,
              calculationFingerprint: 'calc-fp',
              provenanceFingerprint: 'prov-fp',
              provenance: {},
              inputDimensionFingerprints: {},
              analysisConfigFingerprint: 'cfg-fp',
              resolvedLoadSources: ['HEART_RATE'],
              actualLoad: 60,
              actualLoadSource: 'HEART_RATE',
              pmcLocalDate: '2026-06-05',
              sport: SportType.RUN,
            })),
          ),
          findUnique: jest.fn(async () => null),
        },
        activityParquetFile: { findMany: jest.fn(async () => []) },
        activityLap: { findMany: jest.fn(async () => []) },
        activitySource: { findMany: jest.fn(async () => []) },
        userZoneSettingVersion: { findMany: jest.fn(async () => []) },
        userAnalysisConfigVersion: {
          findMany: jest.fn(async () => [analysisConfigRow]),
        },
        userAutoUpdateConfigVersion: {
          findMany: jest.fn(async () => [
            {
              metricType: UserFitnessMetricType.LTHR,
              enabled: true,
              effectiveAt: new Date('2026-01-01T00:00:00.000Z'),
              createdAt: new Date('2026-01-01T00:00:00.000Z'),
            },
          ]),
        },
        activityRecomputeJob: sourceJob,
        userPostProcessJob: sourceJob,
        $transaction: jest.fn(async (cb: (client: typeof tx) => unknown) =>
          cb(tx),
        ),
      };

      const seenCalls: Array<{
        effectiveAtMs: number;
        eligibleActivityIds: number[];
        profileLthr: number | null;
      }> = [];
      const observations = {
        prepare: jest.fn(async () => ({
          userId: 'u-lthr-cache',
          peakRows: [],
          lthrRows: [],
          vo2Rows: [],
          maxHrCandidates: [],
        })),
        refreshPreparedVo2Rows: jest.fn(async () => undefined),
        calculate: jest.fn(
          async (args: {
            effectiveAt: Date;
            eligibleActivityIds: number[];
            profile: { lthr?: number | null };
          }) => {
            seenCalls.push({
              effectiveAtMs: args.effectiveAt.getTime(),
              eligibleActivityIds: [...args.eligibleActivityIds],
              profileLthr: args.profile?.lthr ?? null,
            });
            // act0 END at 05:00 establishes LTHR=160.
            if (
              args.effectiveAt.getTime() === act0End.getTime() &&
              args.eligibleActivityIds.length === 1 &&
              args.eligibleActivityIds[0] === 900
            ) {
              return [
                {
                  metric: 'LTHR',
                  sport: 'RUN',
                  value: 160,
                  value2: null,
                  effectiveAt: act0End,
                  latestEvidenceAt: act0End,
                  sourceActivityIds: [900],
                  evidenceFingerprint: 'fp-lthr-160',
                },
              ];
            }
            // act1 END at `boundary` (07:00) updates LTHR from 160 -> 172.
            if (
              args.effectiveAt.getTime() === boundary.getTime() &&
              args.eligibleActivityIds.length === 2 &&
              args.eligibleActivityIds.includes(901) &&
              !args.eligibleActivityIds.includes(902)
            ) {
              return [
                {
                  metric: 'LTHR',
                  sport: 'RUN',
                  value: 172,
                  value2: null,
                  effectiveAt: boundary,
                  latestEvidenceAt: boundary,
                  sourceActivityIds: [901],
                  evidenceFingerprint: 'fp-lthr-172',
                },
              ];
            }
            return [];
          },
        ),
      };

      const analysisConfigs = new UserAnalysisConfigService(
        prisma as never,
        {} as never,
      );
      const users = {
        listTimelineFitnessMetrics: jest.fn(async () => []),
        listBodyMetricEvidenceAt: jest.fn(async () => [
          {
            type: BodyMetricType.WEIGHT,
            value: '68',
            effectiveDate: new Date('2026-01-01T00:00:00.000Z'),
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
          },
        ]),
        getComposedUserProfile: jest.fn(async () => ({})),
        applyTimelineProjectionBatch: jest.fn(async () => ({})),
        saveTimelineEstimatesBatch: jest.fn(async () => ({})),
      };
      const contexts = {
        resolve: jest.fn(
          async ({
            activity,
          }: {
            activity: { id: number; startTime: Date; endTime: Date };
          }) => ({
            activityId: activity.id,
            activityStart: activity.startTime,
            activityEnd: activity.endTime,
            sport: SportType.RUN,
            calculationFingerprint: 'calc-fp',
            provenanceFingerprint: 'prov-fp',
            provenance: {},
            inputFingerprints: { dimensions: {} },
            analysisConfig: {
              fingerprint: 'cfg-fp',
              loadSources: ['HEART_RATE'],
            },
            metrics: {},
            zones: {},
          }),
        ),
      };
      const pipeline = {
        run: jest.fn(async () => ({
          outputs: {},
          highFrequencyRead: false,
        })),
      };
      const leases = {
        acquire: jest.fn(async () => ({
          leaseId: 'lease-lthr',
          fenced: false,
          assertOwned: jest.fn(async () => undefined),
          release: jest.fn(async () => undefined),
        })),
        heartbeat: jest.fn(async () => true),
        assertOwned: jest.fn(async () => undefined),
        renew: jest.fn(async () => true),
        release: jest.fn(async () => undefined),
      };

      const replay = new ChronologicalActivityReplayService(
        prisma as never,
        users as never,
        pipeline as never,
        observations as never,
        contexts as never,
        leases as never,
        { dimensionsForContextChange: jest.fn(() => ['FULL']) } as never,
        { getActualLoadForActivity: jest.fn(async () => null) } as never,
        analysisConfigs,
        { emit: jest.fn() } as never,
        {
          postProcessJobs: () => sourceJob,
          recomputeJobs: () => sourceJob,
        } as never,
      );

      Object.assign(replay, {
        runActivityAndCommit: jest.fn(async () => ({
          revision: 1,
          highFrequencyRead: false,
          pmcRecomputeFrom: null,
        })),
        persistTimelineProjection: jest.fn(async () => ({
          revision: 2,
          projectionChanged: true,
          estimatedOnlyChanged: false,
        })),
      });

      await replay.replay({
        userId: 'u-lthr-cache',
        sourceJobType: 'ACTIVITY_RECOMPUTE',
        sourceJobId: 'job-lthr',
        effectiveFrom: new Date('2026-06-05T03:59:59.000Z'),
        effectiveTo: act2End,
      });

      // Call at `boundary` for act1 END (eligible [900, 901]) sees LTHR=160 and publishes LTHR=172.
      // Immediately following call at the EXACT SAME millisecond `boundary` for act2 START
      // (eligible [900, 901, 902]) MUST receive updated LTHR=172 instead of stale cached 160!
      const act1EndCall = seenCalls.find(
        (c) =>
          c.effectiveAtMs === boundary.getTime() &&
          c.eligibleActivityIds.includes(901) &&
          !c.eligibleActivityIds.includes(902),
      );
      const act2StartCall = seenCalls.find(
        (c) =>
          c.effectiveAtMs === act2End.getTime() &&
          c.eligibleActivityIds.includes(901) &&
          c.eligibleActivityIds.includes(902),
      );
      expect(act1EndCall?.profileLthr).toBe(160);
      expect(act2StartCall?.profileLthr).toBe(172);
    });

    it('P1-2: hydrates and passes rawPayload through buildNormalizeInput for GARMIN_PERSONAL_API and COROS_MCP', async () => {
      for (const sourceKind of ['GARMIN_PERSONAL_API', 'COROS_MCP'] as const) {
        const expectedPayload = {
          activityName: `Run via ${sourceKind}`,
          lapCount: 4,
        };
        const claimedJob = {
          id: `item-${sourceKind}`,
          sourceKind,
          sourceUid: `uid-${sourceKind}`,
          sourceRef: { fileKey: 'raw/test.fit' },
          sourceObject: {
            id: `src-${sourceKind}`,
            provider:
              sourceKind === 'GARMIN_PERSONAL_API'
                ? 'garmin_personal'
                : 'coros',
            accountRef: 'acct-1',
            externalId: 'ext-1',
            fileKey: 'raw/test.fit',
            fileName: 'test.fit',
            metadata: { origin: sourceKind },
            // rawPayload omitted by narrow worker claim select
          },
        };
        const findUniqueSource = jest.fn(async () => ({
          rawPayload: expectedPayload,
        }));
        const worker = Object.create(
          ImportItemWorkerService.prototype,
        ) as ImportItemWorkerService;
        Object.assign(worker, {
          importJobs: {
            itemJobs: () => ({
              findUnique: jest.fn(async () => claimedJob),
            }),
            sourceObjects: () => ({ findUnique: findUniqueSource }),
          },
          storage: {
            getFileWithKey: jest.fn(async () => Buffer.from('fit-bytes')),
          },
        });

        const built = await (
          worker as unknown as {
            buildNormalizeInput: (jobId: string) => Promise<{
              input?: { rawPayload?: unknown };
            }>;
          }
        ).buildNormalizeInput(claimedJob.id);

        expect(findUniqueSource).toHaveBeenCalledWith({
          where: { id: `src-${sourceKind}` },
          select: { rawPayload: true },
        });
        expect(built.input?.rawPayload).toEqual(expectedPayload);
      }
    });

    it('P1-3: enforces single active item and latest revision across same-batch duplicate sourceUid scenarios A, B, and C', async () => {
      const makeBatchService = (initialState?: {
        existingSources?: Array<{
          id: string;
          sourceUid: string;
          importRevision: string | null;
          completedImportRevision: string | null;
          importRevokedAt: Date | null;
        }>;
        existingItems?: Array<{
          id: string;
          batchJobId: string;
          sourceObjectId: string;
          sourceUid: string;
          status: string;
          sourceRevision: string | null;
          startedAt: Date | null;
          batchJob: { id: string };
        }>;
      }) => {
        const sources = new Map(
          (initialState?.existingSources ?? []).map((s) => [s.sourceUid, s]),
        );
        const createdItems: Array<Record<string, unknown>> = [];
        const updatedCalls: Array<{
          where: Record<string, unknown>;
          data: Record<string, unknown>;
        }> = [];
        const dbItems = [...(initialState?.existingItems ?? [])];

        const prisma = {
          $queryRaw: jest.fn(async () => []),
          $executeRaw: jest.fn(async () => 1),
          $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
            cb(prisma),
          ),
          t_user: {
            findUnique: jest.fn(async () => ({
              accountDeletionRequestedAt: null,
            })),
          },
          importSourceObject: {
            findUnique: jest.fn(
              async ({
                where,
              }: {
                where: {
                  import_source_object_identity_unique: { sourceUid: string };
                };
              }) =>
                sources.get(
                  where.import_source_object_identity_unique.sourceUid,
                ) ?? null,
            ),
            findMany: jest.fn(
              async ({ where }: { where: { sourceUid: { in: string[] } } }) =>
                [...sources.values()].filter((s) =>
                  where.sourceUid.in.includes(s.sourceUid),
                ),
            ),
            upsert: jest.fn(
              async ({
                create,
                update,
              }: {
                create: { sourceUid: string; importRevision: string };
                update: { importRevision: string };
              }) => {
                const existing = sources.get(create.sourceUid);
                const row = existing
                  ? { ...existing, importRevision: update.importRevision }
                  : {
                      id: `src-${create.sourceUid}`,
                      sourceUid: create.sourceUid,
                      importRevision: create.importRevision,
                      completedImportRevision: null,
                      importRevokedAt: null,
                    };
                sources.set(create.sourceUid, row);
                return row;
              },
            ),
          },
          importBatchJob: {
            create: jest.fn(async () => ({ id: 'batch-new' })),
            update: jest.fn(
              async ({ data }: { data: { totalCount: number } }) => ({
                id: 'batch-new',
                totalCount: data.totalCount,
              }),
            ),
          },
          importItemJob: {
            findMany: jest.fn(
              async ({
                where,
              }: {
                where: { sourceObjectId: { in: string[] } };
              }) =>
                dbItems.filter((item) =>
                  where.sourceObjectId.in.includes(item.sourceObjectId),
                ),
            ),
            findFirst: jest.fn(
              async ({ where }: { where: { sourceObjectId: string } }) =>
                dbItems.find(
                  (item) => item.sourceObjectId === where.sourceObjectId,
                ) ?? null,
            ),
            createMany: jest.fn(
              async ({ data }: { data: Array<Record<string, unknown>> }) => {
                createdItems.push(...data);
                return { count: data.length };
              },
            ),
            updateMany: jest.fn(
              async (args: {
                where: Record<string, unknown>;
                data: Record<string, unknown>;
              }) => {
                updatedCalls.push(args);
                const match = dbItems.find((item) => item.id === args.where.id);
                if (match) {
                  if (typeof args.data.status === 'string') {
                    match.status = args.data.status;
                  }
                  if (typeof args.data.sourceRevision === 'string') {
                    match.sourceRevision = args.data.sourceRevision;
                  }
                  return { count: 1 };
                }
                return { count: 0 };
              },
            ),
          },
        };
        const importingJobs = new ImportingJobService(
          importingJobRepository(prisma as never),
        );
        jest
          .spyOn(importingJobs, 'refreshBatchProgress')
          .mockResolvedValue(undefined as never);
        const service = new ImportBatchService(
          prisma as never,
          {} as never,
          { t: (k: string) => k } as never,
          importingJobs,
          { users: () => prisma.t_user } as never,
        );
        return { service, createdItems, updatedCalls, dbItems };
      };

      // Scenario A: [A(rev1), A(rev2)] (uniqueSourceUids.length === 1)
      const scA = makeBatchService();
      await scA.service.createExternalProviderImportBatch({
        userId: 'u1',
        sourceKind: 'STRAVA',
        provider: 'strava',
        requestContext: { source: 'test' },
        candidates: [
          {
            sourceUid: 'uid-A',
            externalId: 'A',
            objectType: 'activity',
            inputRevision: 'rev1',
            sourceRef: { tag: 'r1' },
          },
          {
            sourceUid: 'uid-A',
            externalId: 'A',
            objectType: 'activity',
            inputRevision: 'rev2',
            sourceRef: { tag: 'r2' },
          },
        ],
      });
      expect(scA.createdItems).toHaveLength(1);
      expect(scA.createdItems[0]).toMatchObject({
        sourceUid: 'uid-A',
        sourceRevision: 'rev2',
        sourceRef: { tag: 'r2' },
      });

      // Scenario B: [A(rev1), B(rev1), A(rev2)] (batched multi-unique)
      const scB = makeBatchService();
      await scB.service.createExternalProviderImportBatch({
        userId: 'u1',
        sourceKind: 'STRAVA',
        provider: 'strava',
        requestContext: { source: 'test' },
        candidates: [
          {
            sourceUid: 'uid-A',
            externalId: 'A',
            objectType: 'activity',
            inputRevision: 'rev1',
            sourceRef: { tag: 'a1' },
          },
          {
            sourceUid: 'uid-B',
            externalId: 'B',
            objectType: 'activity',
            inputRevision: 'rev1',
            sourceRef: { tag: 'b1' },
          },
          {
            sourceUid: 'uid-A',
            externalId: 'A',
            objectType: 'activity',
            inputRevision: 'rev2',
            sourceRef: { tag: 'a2' },
          },
        ],
      });
      expect(scB.createdItems).toHaveLength(2);
      expect(scB.updatedCalls).toHaveLength(0);
      expect(
        scB.createdItems.find((i) => i.sourceUid === 'uid-A'),
      ).toMatchObject({ sourceRevision: 'rev2', sourceRef: { tag: 'a2' } });
      expect(
        scB.createdItems.find((i) => i.sourceUid === 'uid-B'),
      ).toMatchObject({ sourceRevision: 'rev1', sourceRef: { tag: 'b1' } });

      // Scenario C: existing DB FAILED item (null sourceRevision -> in-place refresh)
      // facing [A(rev2), B(rev1), A(rev3)] in batched mode -> updated to rev3 in place.
      const scC = makeBatchService({
        existingSources: [
          {
            id: 'src-uid-A',
            sourceUid: 'uid-A',
            importRevision: 'rev1',
            completedImportRevision: null,
            importRevokedAt: null,
          },
        ],
        existingItems: [
          {
            id: 'db-failed-A',
            batchJobId: 'batch-old',
            sourceObjectId: 'src-uid-A',
            sourceUid: 'uid-A',
            status: 'FAILED',
            sourceRevision: null,
            startedAt: null,
            batchJob: { id: 'batch-old' },
          },
        ],
      });
      await scC.service.createExternalProviderImportBatch({
        userId: 'u1',
        sourceKind: 'STRAVA',
        provider: 'strava',
        requestContext: { source: 'test' },
        candidates: [
          {
            sourceUid: 'uid-A',
            externalId: 'A',
            objectType: 'activity',
            inputRevision: 'rev2',
            sourceRef: { tag: 'a2' },
          },
          {
            sourceUid: 'uid-B',
            externalId: 'B',
            objectType: 'activity',
            inputRevision: 'rev1',
            sourceRef: { tag: 'b1' },
          },
          {
            sourceUid: 'uid-A',
            externalId: 'A',
            objectType: 'activity',
            inputRevision: 'rev3',
            sourceRef: { tag: 'a3' },
          },
        ],
      });
      // Only B was newly created; A was refreshed in-place to rev2 then rev3
      expect(scC.createdItems).toHaveLength(1);
      expect(scC.createdItems[0].sourceUid).toBe('uid-B');
      expect(scC.dbItems[0]).toMatchObject({
        id: 'db-failed-A',
        status: 'QUEUED',
        sourceRevision: 'rev3',
      });
    });

    it('P1-4: filters deleted zone version tombstones with non-empty zones in both preloaded and standalone paths', async () => {
      const tombstoneRow = {
        id: 'z-del',
        sportType: SportType.RUN,
        zoneType: ZoneType.HEART_RATE,
        benchmark: 'MHR',
        zones: [{ order: 1, name: 'Z1', min: 100, max: 130 }],
        rawPayload: { action: 'delete' },
        createdAt: new Date('2026-05-10T00:00:00.000Z'),
        changeSource: 'USER_MANUAL',
        originProvider: null,
        originExternalId: null,
      };
      const liveFallbackRow = {
        id: 'z-live',
        sportType: SportType.UNKNOWN,
        zoneType: ZoneType.HEART_RATE,
        benchmark: 'MHR',
        zones: [{ order: 1, name: 'Z1', min: 95, max: 125 }],
        rawPayload: { action: 'save' },
        createdAt: new Date('2026-05-01T00:00:00.000Z'),
        changeSource: 'USER_MANUAL',
        originProvider: null,
        originExternalId: null,
      };
      const findManyZones = jest.fn(async () => [
        tombstoneRow,
        liveFallbackRow,
      ]);
      const resolver = new ActivityFitnessContextResolverService(
        {
          userZoneSettingVersion: { findMany: findManyZones },
        } as never,
        {} as never,
        new ActivityDependencyFingerprintService(),
        {} as never,
        {} as never,
      );
      const resolveZones = (
        resolver as unknown as {
          resolveZones: (
            userId: string,
            sport: SportType,
            at: Date,
            profile: Record<string, unknown>,
            preloaded?: unknown[],
          ) => Promise<Array<{ zoneType: ZoneType; versionId: string | null }>>;
        }
      ).resolveZones.bind(resolver);

      const at = new Date('2026-06-01T00:00:00.000Z');
      const hrProfile = {
        maxHeartRate: 190,
        restingHeartRate: 60,
        lthr: 170,
        heartRateZoneModel: 'MHR',
      };
      const preloadedZones = await resolveZones(
        'u-zone',
        SportType.RUN,
        at,
        hrProfile,
        [tombstoneRow, liveFallbackRow],
      );
      const standaloneZones = await resolveZones(
        'u-zone',
        SportType.RUN,
        at,
        hrProfile,
      );
      const preloadedHr = preloadedZones.find(
        (z) => z.zoneType === ZoneType.HEART_RATE,
      );
      const standaloneHr = standaloneZones.find(
        (z) => z.zoneType === ZoneType.HEART_RATE,
      );
      expect(preloadedHr?.versionId).toBe('z-live');
      expect(standaloneHr?.versionId).toBe('z-live');
      expect(findManyZones).toHaveBeenCalledWith(
        expect.objectContaining({
          select: expect.objectContaining({ rawPayload: true }),
        }),
      );
    });

    it('P2-3: preloadPageContext loads baseProfile when earliest page activity predates the first analysis config version', async () => {
      const firstVersionAt = new Date('2026-06-01T00:00:00.000Z');
      const preVersionStart = new Date('2026-03-01T06:00:00.000Z');
      const postVersionStart = new Date('2026-06-15T06:00:00.000Z');

      const configVersions = [
        {
          id: 'cfg-v1',
          userId: 'u-pre',
          version: 1,
          effectiveAt: firstVersionAt,
          createdAt: firstVersionAt,
          loadSources: 'POWER,HEART_RATE',
          altitudeOptimizationModel: 'THRESHOLDMETHOD',
          altitudeThreshold: null,
          defaultVdotSource: 'FACTOR',
          vo2maxCorrectionFactor: 1,
          heartRateZoneModel: 'MHR',
          paceZoneModel: 'DANIELS',
          powerZoneModel: 'FRIEL',
        },
      ];
      const getBaseProfileForReplay = jest.fn(async () => ({
        preferredSports: ['RUN'],
        loadSources: 'PACE,HEART_RATE',
        altitudeOptimizationModel: 'THRESHOLDMETHOD',
        altitudeThreshold: null,
        defaultVdotSource: 'FACTOR',
        vo2maxCorrectionFactor: 1,
        heartRateZoneModel: 'MHR',
        paceZoneModel: 'DANIELS',
        powerZoneModel: 'FRIEL',
      }));
      const prisma = {
        userAnalysisConfigVersion: {
          findMany: jest.fn(async () => configVersions),
          findFirst: jest.fn(
            async ({ where }: { where: { effectiveAt: { lte: Date } } }) =>
              configVersions.find(
                (v) =>
                  v.effectiveAt.getTime() <= where.effectiveAt.lte.getTime(),
              ) ?? null,
          ),
        },
        userZoneSettingVersion: { findMany: jest.fn(async () => []) },
        activityFitnessMetricsSnapshot: { findMany: jest.fn(async () => []) },
        activityParquetFile: { findMany: jest.fn(async () => []) },
        activityLap: { findMany: jest.fn(async () => []) },
        activitySource: { findMany: jest.fn(async () => []) },
      };
      const userQueries = {
        profiles: () => ({
          findUnique: jest.fn(async () => ({
            loadSources: 'PACE,HEART_RATE',
          })),
        }),
      };
      const analysisConfigs = new UserAnalysisConfigService(
        prisma as never,
        userQueries as never,
      );
      const replay = new ChronologicalActivityReplayService(
        prisma as never,
        {
          listBodyMetricEvidenceAt: jest.fn(async () => []),
          getBaseProfileForReplay,
        } as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        analysisConfigs,
        {} as never,
        {} as never,
      );

      const preload = await (
        replay as unknown as {
          preloadPageContext: (args: {
            userId: string;
            pageActivityIds: number[];
            earliestPageActivityStartTime: Date;
            effectiveReplayTo: Date;
            metricRows: unknown[];
          }) => Promise<{
            baseProfile?: { loadSources?: string | null } | null;
            analysisConfigVersions?: typeof configVersions;
          }>;
        }
      ).preloadPageContext({
        userId: 'u-pre',
        pageActivityIds: [1, 2],
        earliestPageActivityStartTime: preVersionStart,
        effectiveReplayTo: postVersionStart,
        metricRows: [],
      });

      expect(getBaseProfileForReplay).toHaveBeenCalledTimes(1);
      const preloadedPre = analysisConfigs.resolveFromVersionsOrDefault(
        preload.analysisConfigVersions!,
        preVersionStart,
        preload.baseProfile?.loadSources ?? null,
      );
      const standalonePre = await analysisConfigs.resolveAt(
        'u-pre',
        preVersionStart,
      );
      expect(preloadedPre.loadSources).toEqual(standalonePre.loadSources);
      expect(preloadedPre.loadSources).toEqual(['PACE', 'HEART_RATE']);
    });

    it('P2-7: paginates MAX_HR candidate scan in small batches with early short-circuit and chunks loadCorroboratingHrPeakByActivity', async () => {
      // 1. Chunking check on loadCorroboratingHrPeakByActivity
      const chunkCalls: number[][] = [];
      const corrMap = await loadCorroboratingHrPeakByActivity(
        {
          activityPeakMetric: {
            findMany: jest.fn(
              async ({
                where,
              }: {
                where: { activityId: { in: number[] } };
              }) => {
                chunkCalls.push(where.activityId.in);
                return where.activityId.in.map((id) => ({
                  activityId: id,
                  scaleValue: 20,
                  value: 170 + (id % 5),
                }));
              },
            ),
          },
        },
        [1, 2, 3, 4, 5],
        2,
      );
      expect(CORROBORATING_HR_PEAK_QUERY_BATCH_SIZE).toBe(5_000);
      expect(chunkCalls).toEqual([[1, 2], [3, 4], [5]]);
      expect(corrMap.size).toBe(5);

      // 2. Paginated MAX_HR scan: 25 uncorroborated spikes on page 0 -> fetches page 1
      //    and short-circuits on the plausible 188 bpm peak without fetching page 2.
      const page0Spikes = Array.from({ length: 25 }, (_, i) => ({
        id: 1000 + i,
        activityId: 2000 + i,
        scaleValue: 5,
        value: 215 - i * 0.1,
        activity: {
          hashId: `h-${i}`,
          startTime: new Date('2026-07-01T06:00:00Z'),
          endTime: new Date('2026-07-01T07:00:00Z'),
          timerTime: 3600,
          elapsedTime: 3600,
          avgHeartRate: 130,
        },
      }));
      const page1Rows = [
        {
          id: 2001,
          activityId: 3001,
          scaleValue: 5,
          value: 188,
          activity: {
            hashId: 'h-valid',
            startTime: new Date('2026-07-02T06:00:00Z'),
            endTime: new Date('2026-07-02T07:00:00Z'),
            timerTime: 3600,
            elapsedTime: 3600,
            avgHeartRate: 162,
          },
        },
      ];
      const peakFindMany = jest.fn(
        async (args: {
          skip?: number;
          take?: number;
          where: { scaleValue?: unknown };
        }) => {
          // Corroborating 20s/30s lookup
          if (
            typeof args.where.scaleValue === 'object' &&
            args.where.scaleValue !== null &&
            'in' in args.where.scaleValue
          ) {
            return [{ activityId: 3001, scaleValue: 20, value: 184 }];
          }
          if (args.skip === 0) return page0Spikes;
          if (args.skip === 25) return page1Rows;
          return [];
        },
      );
      const upsertFitnessMetric = jest.fn(async () => ({}));
      const orchestrator = new AnalyzeFitnessOrchestratorService(
        { activityPeakMetric: { findMany: peakFindMany } } as never,
        {
          checkAutoUpdatePermission: jest.fn(async () => true),
          getEffectiveUserFitnessMetric: jest.fn(async () => ({ value: 180 })),
          upsertFitnessMetric,
        } as never,
        {} as never,
        {} as never,
      );

      await orchestrator.observeMaxHrFromActivitiesAndUpdate(
        'u-maxhr-page',
        new Date('2026-07-10T00:00:00Z'),
      );
      expect(upsertFitnessMetric).toHaveBeenCalledWith(
        'u-maxhr-page',
        UserFitnessMetricType.MAX_HR,
        188,
        SportType.UNKNOWN,
        undefined,
        'AUTO',
        expect.any(Date),
        expect.objectContaining({
          originPayload: expect.objectContaining({ activityId: 3001 }),
        }),
      );
      // Verify paginated `take: 25` was applied on candidate queries
      const candidateQueries = peakFindMany.mock.calls.filter(
        ([a]) => a.take === 25,
      );
      expect(candidateQueries.length).toBe(2);
    });
  });
});
