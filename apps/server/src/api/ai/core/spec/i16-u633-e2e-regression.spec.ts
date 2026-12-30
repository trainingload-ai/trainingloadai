import { describe, expect, it, jest } from '@jest/globals';
import { MockLanguageModelV3, convertArrayToReadableStream } from 'ai/test';
import {
  ChangeSource,
  MetricSource,
  PaceZoneModel,
  PeakType,
  PlanLoadSource,
  SportType,
  UserFitnessMetricType,
  ZoneBase,
  ZoneType,
} from '@prisma/client';
import {
  FitnessTimelineProjector,
  fitnessTimelineFingerprint,
} from '@/algorithm/fitness-timeline';
import { FitnessTimelineObservationService } from '@/analyze/fitness-timeline-observation.service';
import { Vo2MaxEngineService } from '@/analyze/vo2max/vo2max-engine.service';
import { generatePaceZonesFromProfile } from '@/api/pace/pace.utils';
import { composeUserProfile } from '@/api/user/composed-user-profile';
import { selectEffectiveFitnessMetric } from '@/api/user/fitness-metric-selection';
import { resolveEffectiveZonesForSport } from '@/api/user/resolved-zones.query';
import { WorkoutPrescriptionService } from '@/api/workout/workout-prescription.service';
import { WorkoutService } from '@/api/workout/workout.service';
import { PlanWorkoutTargetResolver } from '@/api/plan/application/plan-workout-target-resolver.service';
import { PlanLoadEstimatorService } from '@/api/plan/application/plan-load-estimator.service';
import { CoachToolsService } from '../coach-tools.service';
import { buildCoachFailureReceipt } from '../coach-failure-receipt';
import { streamCoachAnswer } from '../tool-loop-agent.runtime';
import { planCalendarEditTool } from '../tools/planCalendarEdit.tool';
import type { AiToolContext, AiToolDef } from '../tool.types';
import type { CoachQueryYield } from '../coach-query-yield';
import type { CalendarWorkingDraft } from '@shared/plan-calendar-draft';

let mockModel: MockLanguageModelV3;

jest.mock('../coach-upstream.adapter', () => ({
  ...jest.requireActual<typeof import('../coach-upstream.adapter')>(
    '../coach-upstream.adapter',
  ),
  getCoachModel: () => 'deepseek-flash',
  getCoachUpstreamProvider: () => 'deepseek',
  createCoachLanguageModel: () => mockModel,
  getCoachBaseUrlForLog: () => 'https://api.deepseek.com',
}));

type StreamChunk =
  Awaited<
    ReturnType<MockLanguageModelV3['doStream']>
  >['stream'] extends ReadableStream<infer T>
    ? T
    : never;

const USAGE = {
  inputTokens: { total: 1200, noCache: 1200, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 120, text: 120, reasoning: 0 },
};

function makeTextStream(
  chunks: string[],
): Awaited<ReturnType<MockLanguageModelV3['doStream']>> {
  const parts: StreamChunk[] = [{ type: 'text-start', id: 'txt-1' }];
  for (const delta of chunks) {
    parts.push({ type: 'text-delta', id: 'txt-1', delta });
  }
  parts.push(
    { type: 'text-end', id: 'txt-1' },
    {
      type: 'finish',
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: USAGE,
    },
  );
  return { stream: convertArrayToReadableStream(parts) };
}

function makeToolCallStream(args: {
  toolCallId: string;
  toolName: string;
  input: Record<string, unknown>;
}): Awaited<ReturnType<MockLanguageModelV3['doStream']>> {
  return {
    stream: convertArrayToReadableStream([
      {
        type: 'tool-call',
        toolCallId: args.toolCallId,
        toolName: args.toolName,
        input: JSON.stringify(args.input),
      },
      {
        type: 'finish',
        finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
        usage: USAGE,
      },
    ] as StreamChunk[]),
  };
}

describe('P0 I-16 E2E Regression (u_633debbed630 full production scenario)', () => {
  const AS_OF = new Date('2026-12-26T00:00:00.000Z');
  const MANUAL_CREATED_AT = new Date('2026-12-23T20:11:11.000Z');
  const RUN_TP_MPS = 1000 / 375.308; // 6:15/km

  describe('Chain 1: Fitness Profile -> Zone Resolution -> Workout Target -> Load Estimation', () => {
    it.each([
      {
        label:
          'new manual baseline using authored-now effectiveDate (2026-12-23)',
        manualRecordedAt: new Date('2026-12-23T00:00:00.000Z'),
      },
      {
        label:
          'legacy stored manual baseline using 1970-01-01 with createdAt=2026-12-23',
        manualRecordedAt: new Date('1970-01-01T00:00:00.000Z'),
      },
    ])(
      'keeps MAX_HR=175 immune to 2014 240bpm spike, degrades >120d AUTO VO2_MAX=65.63 to reference-only, resolves realistic TP pace zones, and estimates 30m Easy Run load in [18, 30] ($label)',
      async ({ manualRecordedAt }) => {
        // 1. Chronological observation & timeline replay: 2014 optical spike
        // (avg_hr=126, peak_hr=240) must NOT penetrate observation or overwrite MANUAL 175.
        const observationService = new FitnessTimelineObservationService(
          {
            activityPeakMetric: {
              findMany: jest.fn(
                async (args?: { where?: { type?: unknown } }) =>
                  args?.where?.type === PeakType.hr
                    ? [
                        {
                          activityId: 7294,
                          scaleValue: 5,
                          value: 240,
                          activity: {
                            avgHeartRate: 126,
                            sportType: SportType.RUN,
                            startTime: new Date('2014-03-01T08:00:00.000Z'),
                          },
                        },
                      ]
                    : [],
              ),
            },
            activityLthrObservation: { findMany: jest.fn(async () => []) },
            activitySource: { findMany: jest.fn(async () => []) },
            activity: { findMany: jest.fn(async () => []) },
          } as never,
          {
            listVersions: jest.fn(async () => []),
            resolveFromVersionsOrDefault: jest.fn(() => ({
              defaultVdotSource: 'FACTOR',
              vo2maxCorrectionFactor: 1,
            })),
          } as never,
        );

        const spikeObservations = await observationService.calculate({
          userId: 'u_633debbed630',
          effectiveAt: new Date('2014-03-01T09:00:00.000Z'),
          eligibleActivityIds: [7294],
          profile: {},
          currentMaxHr: 175,
          currentRestingHr: null,
        });
        expect(spikeObservations.filter((o) => o.metric === 'MAX_HR')).toEqual(
          [],
        );

        // Even if a historical 2014 AUTO MAX_HR observation (e.g. 195) existed,
        // FitnessTimelineProjector protects the user's MANUAL 175 baseline.
        const projector = new FitnessTimelineProjector([
          {
            metric: 'MAX_HR',
            sport: 'UNKNOWN',
            value: 175,
            value2: null,
            effectiveAt: manualRecordedAt,
            authoredAt: MANUAL_CREATED_AT,
            origin: 'MANUAL',
            evidenceFingerprint: fitnessTimelineFingerprint({ manual: 175 }),
          },
        ]);
        const preAuthoredChanges = projector.applyObservationGroup({
          effectiveAt: new Date('2014-03-01T09:00:00.000Z'),
          observations: [
            {
              metric: 'MAX_HR',
              sport: 'UNKNOWN',
              value: 195,
              value2: null,
              effectiveAt: new Date('2014-03-01T09:00:00.000Z'),
              evidenceFingerprint: fitnessTimelineFingerprint({ auto: 195 }),
            },
          ],
          autoUpdateEnabled: true,
        });
        if (manualRecordedAt.getTime() === 0) {
          expect(preAuthoredChanges).toEqual([]);
        }

        // 2. Verify VO2max calculation for 2023 5.7km run (5:00/km, avgHr=161)
        // under clean MAX_HR=175 produces realistic VDOT (~41-46), NOT 65.63!
        const vo2Engine = new Vo2MaxEngineService();
        const clean2023Vo2 = vo2Engine.calculateRunActivityVo2Max(
          5700,
          5700 / (1000 / 300),
          1000 / 300,
          161,
          [],
          { MHR: 175 },
        );
        expect(clean2023Vo2.vo2maxVdotByHr).toBeGreaterThan(35);
        expect(clean2023Vo2.vo2maxVdotByHr).toBeLessThan(50);

        // 3. Simulate DB rows already present for u_633debbed630 (including
        // dirty 2014 AUTO MAX_HR=240, stale 2023 AUTO VO2_MAX=65.63, and 2025 TP=6:15/km).
        const fitnessMetrics = [
          {
            sport: SportType.UNKNOWN,
            type: UserFitnessMetricType.MAX_HR,
            source: MetricSource.MANUAL,
            changeSource: ChangeSource.USER_MANUAL,
            value: 175,
            value2: null,
            recordedAt: manualRecordedAt,
            createdAt: MANUAL_CREATED_AT,
          },
          {
            sport: SportType.UNKNOWN,
            type: UserFitnessMetricType.MAX_HR,
            source: MetricSource.AUTO,
            changeSource: ChangeSource.ACTIVITY_AUTO,
            value: 240,
            value2: null,
            recordedAt: new Date('2014-03-01T08:00:00.000Z'),
            createdAt: new Date('2026-12-24T10:00:00.000Z'),
          },
          {
            sport: SportType.UNKNOWN,
            type: UserFitnessMetricType.VO2_MAX,
            source: MetricSource.AUTO,
            changeSource: ChangeSource.ACTIVITY_AUTO,
            value: 65.63,
            value2: null,
            recordedAt: new Date('2023-09-10T08:00:00.000Z'),
            createdAt: new Date('2026-12-24T10:00:00.000Z'),
          },
          {
            sport: SportType.RUN,
            type: UserFitnessMetricType.TP,
            source: MetricSource.AUTO,
            changeSource: ChangeSource.ACTIVITY_AUTO,
            value: RUN_TP_MPS,
            value2: 375.308,
            recordedAt: new Date('2025-01-03T08:00:00.000Z'),
            createdAt: new Date('2026-12-24T10:00:00.000Z'),
          },
        ];

        const selectedMaxHr = selectEffectiveFitnessMetric(
          fitnessMetrics,
          UserFitnessMetricType.MAX_HR,
          SportType.RUN,
        );
        expect(selectedMaxHr).toMatchObject({
          source: MetricSource.MANUAL,
          value: 175,
        });

        // 4. Composed profile + Resolved Zones (SSOT)
        const profile = composeUserProfile({
          sport: SportType.RUN,
          base: { paceZoneModel: PaceZoneModel.DANIELS },
          bodyMetrics: [],
          fitnessMetrics,
          asOf: AS_OF,
        });
        expect(profile.maxHeartRate).toBe(175);
        expect(profile.vo2max).toBeUndefined();
        expect(profile.paceZoneModel).toBe(PaceZoneModel.FRIEL);
        expect(profile.paceZoneBenchmarkFallback).toMatchObject({
          code: 'STALE_AUTO_VO2MAX',
          staleReferenceOnly: true,
          excludedVo2max: 65.63,
          fallbackBenchmark: 'TP',
        });

        const resolvedGroups = await resolveEffectiveZonesForSport(
          {
            userProfile: {
              findUnique: jest.fn(async () => ({
                paceZoneModel: PaceZoneModel.DANIELS,
              })),
            },
            userSetting: { findMany: jest.fn(async () => []) },
            userFitnessMetric: {
              findMany: jest.fn(async () => fitnessMetrics),
            },
            userZoneSetting: { findMany: jest.fn(async () => []) },
          } as never,
          'u_633debbed630',
          SportType.RUN,
          AS_OF,
        );
        const paceGroup = resolvedGroups.find(
          (g) => g.zoneType === ZoneType.PACE,
        );
        expect(paceGroup?.benchmark).toBe(ZoneBase.TP);
        // Z1 Easy pace must be realistic (> 450 sec/km = >7:30/km), NEVER 249-312 sec/km (4:09-5:13/km)!
        const z1FastSecPerKm = (paceGroup?.zones[0]?.min ?? 0) * 1000;
        expect(z1FastSecPerKm).toBeGreaterThan(450);

        // 5. Target resolution + Load estimation on 30-min Easy Run ("warmup 5m pace z1 / work 20m pace z1 / cooldown 5m pace z1")
        const paceZones = generatePaceZonesFromProfile(profile, SportType.RUN);
        expect(paceZones?.benchmark).toBe(ZoneBase.TP);

        const workoutService = new WorkoutService({
          t: (k: string) => k,
        } as never);
        const targetResolver = new PlanWorkoutTargetResolver(
          {
            getComposedUserProfile: jest.fn(async () => profile),
            getPaceZoneSettingResolved: jest.fn(async () => ({
              ...paceZones,
              configurationSource: 'generated',
            })),
            getHeartRateZoneSetting: jest.fn(async () => ({ zones: [] })),
            getPowerZoneSettingResolved: jest.fn(async () => ({ zones: [] })),
          } as never,
          new WorkoutPrescriptionService(),
        );
        const estimator = new PlanLoadEstimatorService(
          {} as never,
          {
            getComposedUserProfile: jest.fn(async () => profile),
            getEffectiveUserFitnessMetric: jest.fn(async () => null),
          } as never,
          workoutService,
          {} as never,
          {} as never,
          targetResolver,
        );

        const [estimated] = await estimator.estimateForViewerWorkouts(
          'u_633debbed630',
          [
            {
              sportType: SportType.RUN,
              structureKind: 'ENDURANCE',
              text: 'warmup 5m pace z1\nwork 20m pace z1\ncooldown 5m pace z1',
            },
          ],
        );
        expect(estimated.estimatedLoadSource).toBe(PlanLoadSource.PACE);
        expect(estimated.estimatedLoad).toBeGreaterThanOrEqual(18);
        expect(estimated.estimatedLoad).toBeLessThanOrEqual(30);

        // 6. Coach workout.intensity_strategy transparently surfaces staleReferenceOnly
        const coachTools = new CoachToolsService(
          {} as never,
          {} as never,
          {} as never,
          {} as never,
          {} as never,
          {} as never,
          {} as never,
        );
        const strategy = await coachTools.workoutIntensityStrategy(
          {
            session: { user: { id: 'u_633debbed630' } },
            i18n: { t: (k: string) => k },
            activities: {
              findMany: jest.fn(async () => [
                {
                  startTime: new Date('2026-12-20T01:00:00.000Z'),
                  timerTime: 2280,
                  distance: 4653,
                  avgSpeed: 4653 / 2280,
                  avgHeartRate: 148,
                },
                {
                  startTime: new Date('2026-12-23T01:00:00.000Z'),
                  timerTime: 2260,
                  distance: 4610,
                  avgSpeed: 4610 / 2260,
                  avgHeartRate: 146,
                },
              ]),
            },
            userService: {
              getComposedUserProfile: jest.fn(async () => profile),
              getPaceZoneSettingResolved: jest.fn(async () => ({
                ...paceZones,
                configurationSource: 'generated',
              })),
              getHeartRateZoneSetting: jest.fn(async () => ({ zones: [] })),
              getPowerZoneSettingResolved: jest.fn(async () => ({ zones: [] })),
              getUnitSystem: jest.fn(async () => 'METRIC'),
              getDefaultSwimPool: jest.fn(async () => null),
              getEffectiveUserFitnessMetric: jest.fn(async () => null),
              getUserFitnessMetric: jest.fn(async () => null),
              getFitnessMetricPairs: jest.fn(async () => []),
              listAutoUpdateConfigs: jest.fn(async () => []),
              isAutoUpdateMetricSupported: jest.fn(() => true),
              checkAutoUpdatePermission: jest.fn(async () => true),
            },
          } as never,
          { sportType: 'RUN', workoutGoal: 'endurance', asOf: '2026-12-26' },
        );

        expect(strategy.thresholds.pace).toMatchObject({
          vo2max: null,
          vo2maxStaleReferenceOnly: true,
          vo2maxReferenceValue: 65.63,
        });
        expect(strategy.selectedZoneRanges?.benchmark).toBe(ZoneBase.TP);
        expect(strategy.recommendation.notesGuidance.join('\n')).toContain(
          'STALE_VO2MAX',
        );
      },
    );
  });

  describe('Chain 2: plan.calendar_edit 6-week 25-edit reschedule + DSML retry + failureReceipt', () => {
    it('completes 6-delete + 19-add recurring Easy Run draft with 0 cross-week warnings, <10KB payload, deliveryOnly DSML retry, summary fallback, and failureReceipt coverage', async () => {
      const edits: CalendarWorkingDraft['edits'] = [];
      const workouts: Record<string, unknown> = {};
      const afterWorkouts: Record<string, unknown> = {};

      for (let i = 0; i < 6; i += 1) {
        const wid = `old-run-${i + 1}`;
        edits.push({ kind: 'DELETE', workoutId: wid, expectedRevision: 1 });
        workouts[wid] = {
          id: wid,
          name: `Old Run ${i + 1}`,
          sportType: 'RUN',
          scheduledDate: `2026-12-${String(27 + (i % 4)).padStart(2, '0')}`,
        };
      }
      for (let w = 0; w < 6; w += 1) {
        const offsets = [0, 3, 5]; // Sun, Wed, Fri
        for (const off of offsets) {
          if (edits.length >= 25) break;
          const idx = edits.length - 6;
          const key = `23fdaf75-71cf-47e9-8fe3-5b51708475${String(idx).padStart(2, '0')}`;
          const date = new Date(Date.UTC(2026, 11, 27 + w * 7 + off))
            .toISOString()
            .slice(0, 10);
          edits.push({
            kind: 'ADD',
            candidateKey: key,
            targetDate: date,
            workout: {
              sportType: 'RUN',
              name: 'Easy Run 30 min',
              definition: {
                kind: 'ENDURANCE',
                version: 1,
                source: 'TEXT',
                text: 'warmup 5m pace z1\nwork 20m pace z1\ncooldown 5m pace z1',
              },
            },
          });
          afterWorkouts[key] = {
            id: key,
            name: 'Easy Run 30 min',
            sportType: 'RUN',
            scheduledDate: date,
            plannedDurationSeconds: 1800,
            estimatedLoad: 22.4,
          };
        }
      }
      // 19th add
      const key19 = '23fdaf75-71cf-47e9-8fe3-5b5170847599';
      edits.push({
        kind: 'ADD',
        candidateKey: key19,
        targetDate: '2027-02-07',
        workout: {
          sportType: 'RUN',
          name: 'Easy Run 30 min',
          definition: {
            kind: 'ENDURANCE',
            version: 1,
            source: 'TEXT',
            text: 'warmup 5m pace z1\nwork 20m pace z1\ncooldown 5m pace z1',
          },
        },
      });
      afterWorkouts[key19] = {
        id: key19,
        name: 'Easy Run 30 min',
        sportType: 'RUN',
        scheduledDate: '2027-02-07',
        plannedDurationSeconds: 1800,
        estimatedLoad: 22.4,
      };
      expect(edits).toHaveLength(25);

      const readyDraft: CalendarWorkingDraft = {
        id: '23fdaf75-71cf-47e9-8fe3-5b51708475d9',
        planId: 'plan-1',
        title: '6-Week Base Running Plan',
        revision: 4,
        stage: 'READY',
        edits,
        workouts,
        afterWorkouts,
        progress: { completed: 25, total: 25 },
        updatedAt: '2026-12-26T00:00:00.000Z',
      };

      const modelSummary = planCalendarEditTool.summarizeForModel!({
        ctx: {} as AiToolContext,
        input: { action: 'EDIT' },
        output: { ...readyDraft, requestedAction: 'EDIT' },
        maxChars: 10_000,
      }) as Record<string, unknown>;

      expect(modelSummary.warnings).toBeUndefined();
      expect(JSON.stringify(modelSummary).length).toBeLessThan(10_000);
      expect(String(modelSummary.instruction)).toContain('Draft READY');

      // Stream full runtime turn: Step 1 builds READY draft -> Step 2 leaks DSML
      // -> retry inherits deliveryOnly (toolChoice=none) -> empty retry text
      // gracefully yields changeSummaryFallback (NOT business / AI_USAGE_FAILED).
      const toolExecute = jest.fn(async () => modelSummary);
      const calendarTool: AiToolDef = {
        name: 'plan_calendar_edit',
        kind: 'draft',
        cost: 'low',
        description: 'Calendar edit',
        parameters: {
          type: 'object',
          properties: { action: { type: 'string' } },
          additionalProperties: false,
        },
        execute: toolExecute,
      };
      const responses = [
        makeToolCallStream({
          toolCallId: 'call-i16-1',
          toolName: 'plan_calendar_edit',
          input: { action: 'EDIT' },
        }),
        makeTextStream([
          '< | DSML | | calls>< | DSML | | invoke name="plan_calendar_edit"></ | DSML | | invoke></ | DSML | | calls>',
        ]),
        makeTextStream(['']),
      ];
      let idx = 0;
      mockModel = new MockLanguageModelV3({
        doStream: async () =>
          responses[idx++] ?? responses[responses.length - 1],
      });

      const events: CoachQueryYield[] = [];
      for await (const ev of streamCoachAnswer({
        ctx: {
          signal: new AbortController().signal,
          lang: 'zh',
          sid: 's_1e7fe3ddfd',
          session: { user: { id: 'u_633debbed630' } },
          userService: { getPreferredTimezone: async () => 'Asia/Shanghai' },
          i18n: { t: (k: string) => k },
        } as unknown as AiToolContext,
        tools: [calendarTool],
        messages: [
          {
            role: 'user',
            content:
              '删掉现有6节课，建6周基础跑步计划（周日/周三跑、周五可选轻松跑）',
          },
        ],
      })) {
        events.push(ev);
      }

      expect(toolExecute).toHaveBeenCalledTimes(1);
      expect(mockModel.doStreamCalls).toHaveLength(3);
      expect(mockModel.doStreamCalls[2].toolChoice).toEqual({ type: 'none' });
      const result = events.find((e) => e.type === 'result') as
        | { is_error?: boolean; result?: string; error_code?: string }
        | undefined;
      expect(result?.is_error).toBe(false);
      expect(result?.error_code).toBeUndefined();
      expect(String(result?.result ?? '').trim().length).toBeGreaterThan(0);

      // Even if a downstream failure ever occurred, failureReceipt records the READY draft.
      const receipt = buildCoachFailureReceipt({
        outcome: 'failed',
        terminal: { code: 'internal', message: 'Upstream disconnected' },
        providerHistory: [
          {
            role: 'ASSISTANT',
            content: '',
            message: {
              role: 'assistant',
              content: [
                {
                  type: 'tool_use',
                  id: 'call-i16-1',
                  name: 'plan_calendar_edit',
                  input: { action: 'EDIT' },
                },
              ],
            },
          },
          {
            role: 'USER',
            content: '',
            message: {
              role: 'user',
              content: [
                {
                  type: 'tool_result',
                  tool_use_id: 'call-i16-1',
                  content: JSON.stringify(modelSummary),
                },
              ],
            },
          },
        ],
      });
      expect(receipt?.completedChanges).toEqual([
        expect.objectContaining({
          type: 'calendar_draft_ready',
          summary: expect.stringContaining('25'),
        }),
      ]);
      expect(JSON.stringify(receipt)).not.toContain(readyDraft.id);
    });
  });
});
