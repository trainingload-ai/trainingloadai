import { describe, expect, it, jest } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { SportType } from '@prisma/client';
import {
  validateMemoryDocument,
  validateMemoryDocumentSemanticDates,
  validateMemoryDocumentUpdate,
} from '@/athlete-memory/domain/memory-document';
import { MemoryValidationError } from '@/athlete-memory/domain/memory-time';
import { memoryProposeUpdateTool } from '../tools/memoryProposeUpdate.tool';
import { createAiSdkCoachTools } from '../ai-sdk-tool-adapter';
import {
  AiCoachMemoryExtractionWorker,
  isShortAcknowledgementMessage,
} from '../../memory/ai-coach-memory-extraction.worker';
import { CoachPendingProposalService } from '../../coach-pending-proposal.service';
import { activityByHashIdTool } from '../tools/activityByHashId.tool';
import { activitySearchTool } from '../tools/activitySearch.tool';
import { activityDayViewTool } from '../tools/activityDayView.tool';
import { recentActivitiesTool } from '../tools/recentActivities.tool';
import { trainingReadinessTool } from '../tools/trainingReadiness.tool';
import { trainingWeekSummaryTool } from '../tools/trainingWeekSummary.tool';
import { bestsSummaryTool } from '../tools/bestsSummary.tool';
import { buildActivityTrainingDataset } from '../training-analytics';
import { planScheduleViewTool } from '../tools/planScheduleView.tool';
import { buildProjectedScheduleSummary } from '../calendar-facts.util';
import {
  buildTodaySuggestionSeedContext,
  type TodaySuggestionConstraintProjection,
} from '../../today-suggestion/today-suggestion-agent.service';
import { TodaySuggestionConstraintProjector } from '../../today-suggestion/today-suggestion-constraint.projector';
import { PlanCalendarDraftService } from '@/api/plan/application/plan-calendar-draft.service';
import type { AiToolContext } from '../tool.types';
import type { CalendarWorkingDraft } from '@shared/plan-calendar-draft';

describe('I-17A/B/C + P2 End-to-End CI Regression Suite', () => {
  describe('I-17A: Cross-year yearless future race/goal date semantic validation', () => {
    const baseDoc = [
      '# Athlete memory',
      '',
      '## Training background',
      '',
      '## Preferences and regular constraints',
      '',
      '## Current goals',
      '- Legacy goal: target race date 2026-06-01',
      '',
      '## Recent context',
    ].join('\n');

    it('rejects new/rewritten past target race date under Current goals with suggestedNextDate and allows 2027 rollover, Training background, and untouched legacy rows', () => {
      const badMarkdown = [
        '# Athlete memory',
        '',
        '## Current goals',
        '- Primary goal: big race, target race date 2026-07-17 (approx 15 hours)',
      ].join('\n');

      let caught: unknown;
      try {
        validateMemoryDocumentSemanticDates({
          markdown: badMarkdown,
          previousMarkdown: '',
          asOfLocalDate: '2026-12-25',
        });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(MemoryValidationError);
      expect((caught as MemoryValidationError).code).toBe(
        'PAST_TARGET_GOAL_DATE',
      );
      expect((caught as MemoryValidationError).validationFeedback).toContain(
        '2027-07-17',
      );

      // Rolled forward to 2027-07-17 passes
      expect(() =>
        validateMemoryDocument(
          {
            markdown: badMarkdown.replace('2026-07-17', '2027-07-17'),
            timing: [],
          },
          0,
          { previousMarkdown: '', asOfLocalDate: '2026-12-25' },
        ),
      ).not.toThrow();

      // Completed historical race under Training background passes
      expect(() =>
        validateMemoryDocumentSemanticDates({
          markdown: [
            '# Athlete memory',
            '',
            '## Training background',
            '- Completed a 15-hour race on 2026-07-17',
          ].join('\n'),
          previousMarkdown: '',
          asOfLocalDate: '2026-12-25',
        }),
      ).not.toThrow();

      // Untouched legacy past goal line does not block unrelated Recent context edit
      expect(() =>
        validateMemoryDocumentSemanticDates({
          markdown: `${baseDoc}\n- Mild calf fatigue reported 2026-12-25`,
          previousMarkdown: baseDoc,
          asOfLocalDate: '2026-12-25',
        }),
      ).not.toThrow();

      // Both tracks reject future "reported" dates
      expect(() =>
        validateMemoryDocument(
          {
            markdown: '# Athlete memory\n\n## Recent context\n- Race reported 2027-07-17',
            timing: [],
          },
          0,
          { previousMarkdown: '', asOfLocalDate: '2026-12-25' },
        ),
      ).toThrow(MemoryValidationError);

      expect(() =>
        validateMemoryDocumentUpdate(
          {
            markdown: badMarkdown,
            timing: [],
            lineage: [
              {
                text: '# Athlete memory',
                previousLines: [],
                usesSourceMessage: false,
              },
              {
                text: '## Current goals',
                previousLines: [],
                usesSourceMessage: false,
              },
              {
                text: '- Primary goal: big race, target race date 2026-07-17 (approx 15 hours)',
                previousLines: [],
                usesSourceMessage: true,
              },
            ],
          },
          '',
          { asOfLocalDate: '2026-12-25', sourceCreatedAt: '2026-12-25T16:00:00Z' },
        ),
      ).toThrow(MemoryValidationError);
    });

    it('surfaces PAST_TARGET_GOAL_DATE feedback via memory.propose_update tool adapter and succeeds after model self-heals to 2027-07-17', async () => {
      let savedMarkdown = '';
      const docs = {
        read: jest.fn(async () => ({
          markdown: savedMarkdown,
          timing: [],
          version: 1,
        })),
        save: jest.fn(async ({ markdown }: { markdown: string }) => {
          savedMarkdown = markdown;
          return { version: 2, markdown };
        }),
      };
      const ctx = {
        session: { user: { id: 'u_1d144fba8ff9' } },
        sid: 'sess-r2',
        currentTurnCalendar: { date: '2026-12-25', timezone: 'Europe/Berlin' },
        athleteMemoryDocuments: docs,
        prisma: {
          aiCoachMessage: {
            findFirst: jest.fn(async () => ({ id: 'msg-fallback-1' })),
          },
          aiCoachMemoryExtractionJob: {
            updateMany: jest.fn(async () => ({ count: 1 })),
          },
        },
        signal: new AbortController().signal,
      } as unknown as AiToolContext;

      const sdkTools = createAiSdkCoachTools({
        tools: [memoryProposeUpdateTool],
        ctx,
      });
      const execute = sdkTools.memory_propose_update.execute as (
        input: Record<string, unknown>,
        opts: { toolCallId: string; messages: unknown[] },
      ) => Promise<Record<string, unknown>>;

      const rejected = await execute(
        {
          operation: 'UPDATE',
          summary: 'Save July 17 big race goal',
          section: 'Current goals',
          addLines: ['Primary goal: big race, target race date 2026-07-17 (approx 15h)'],
        },
        { toolCallId: 'tc-1', messages: [] },
      );
      expect(rejected).toMatchObject({
        code: 'PAST_TARGET_GOAL_DATE',
        stage: 'execute',
      });
      expect(String(rejected.error)).toContain('2027-07-17');
      expect(docs.save).not.toHaveBeenCalled();

      const healed = await execute(
        {
          operation: 'UPDATE',
          summary: 'Save July 17 2027 big race goal',
          section: 'Current goals',
          addLines: ['Primary goal: big race, target race date 2027-07-17 (approx 15h)'],
        },
        { toolCallId: 'tc-2', messages: [] },
      );
      expect(healed).toMatchObject({
        kind: 'athlete_memory_updated',
        status: 'APPLIED',
      });
      expect(savedMarkdown).toContain('target race date 2027-07-17');
      // Fallback sourceMessageId resolved from latest USER message in ctx.sid
      expect(ctx.prisma.aiCoachMessage.findFirst).toHaveBeenCalled();
      expect(ctx.prisma.aiCoachMemoryExtractionJob.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ sourceMessageId: 'msg-fallback-1' }),
        }),
      );
    });
  });

  describe('I-17B + P2: Unified activity time facts across Today Suggestion and Coach tools (zero bare UTC startTime)', () => {
    it('Today Suggestion seed context exposes afternoon/early_morning local facts and omits bare UTC startTime', () => {
      const projection = {
        userId: 'u_time',
        locale: 'zh',
        date: '2026-12-26',
        timezone: 'Asia/Shanghai',
        edition: 'self-host',
        allowAi: true,
        featureAllowed: true,
        accessState: 'ENABLED',
        factHash: 'fh',
        whitelistTriggerHash: 'wh',
        activityTriggerHash: 'ah',
        planTriggerHash: 'ph',
        isSyncing: false,
        constraintHash: 'ch',
        continuityHash: 'cth',
        validUntil: new Date('2026-12-27T00:00:00Z'),
        localTime: '08:00',
        minutesUntilDayEnd: 960,
        constraints: [],
        requiredToolNames: [],
        activePlan: null,
        todayWorkouts: [],
        tomorrowWorkouts: [],
        lightContext: {
          todayActivities: [
            {
              hashId: 'run-0615',
              title: 'Long Run',
              sportType: 'RUN',
              // 2026-12-25 22:15 UTC = 2026-12-26 06:15 CST (early_morning today!)
              startTime: '2026-12-25T22:15:00.000Z',
              durationMinutes: 185,
              distanceKm: 30.5,
            },
          ],
          recentActivities: [
            {
              hashId: 'run-1629',
              title: 'Easy Run',
              sportType: 'RUN',
              // 2026-12-25 08:29 UTC = 2026-12-25 16:29 CST (afternoon yesterday!)
              startTime: '2026-12-25T08:29:00.000Z',
              durationMinutes: 42,
              distanceKm: 6.5,
            },
          ],
        },
      } as unknown as TodaySuggestionConstraintProjection;

      const seed = buildTodaySuggestionSeedContext(projection, 'ACTIVITY_SYNCED');
      const latest = seed.triggerEvent.latestActivities as Array<Record<string, unknown>>;
      expect(latest).toHaveLength(2);
      expect(latest[0]).toMatchObject({
        hashId: 'run-0615',
        localDate: '2026-12-26',
        dayOfWeek: 'Saturday',
        localTime: '06:15',
        localTimeOfDay: 'early_morning',
        relativeDay: 'today',
        timezone: 'Asia/Shanghai',
      });
      expect(latest[0]).not.toHaveProperty('startTime');
      expect(latest[1]).toMatchObject({
        hashId: 'run-1629',
        localDate: '2026-12-25',
        dayOfWeek: 'Friday',
        localTime: '16:29',
        localTimeOfDay: 'afternoon',
        relativeDay: 'yesterday',
        timezone: 'Asia/Shanghai',
      });
      expect(latest[1]).not.toHaveProperty('startTime');
    });

    it('Coach tool summarizeForModel surfaces server-computed dayOfWeek/localTime/localTimeOfDay and strips bare UTC startTime', async () => {
      const ctx = {
        currentTurnCalendar: { date: '2026-12-25', timezone: 'Europe/Berlin' },
      } as unknown as AiToolContext;

      // activity.byHashId (16:59 CET Friday)
      const byHash = (await activityByHashIdTool.summarizeForModel!({
        ctx,
        input: { hashId: 'ride-1' },
        output: {
          sportType: SportType.CYCLING,
          sport_context: { kind: 'CYCLING' } as never,
          start_time: '2026-12-25 16:59',
          temporal_context: {
            activity_local_date: '2026-12-25',
            activity_day_of_week: 'Friday',
            activity_local_time: '16:59',
            activity_time_of_day: 'afternoon',
            activity_timezone: 'Europe/Berlin',
            historical_load_as_of: '2026-12-25',
            historical_load_window_days: 14,
          },
          duration_min: 101,
        } as never,
        maxChars: 8000,
      })) as Record<string, unknown>;
      expect(byHash).toMatchObject({
        localDate: '2026-12-25',
        dayOfWeek: 'Friday',
        localTime: '16:59',
        localTimeOfDay: 'afternoon',
        timezone: 'Europe/Berlin',
      });
      expect(byHash).not.toHaveProperty('start_time');

      // training.aggregate (ACTIVITY & DAY)
      const dataset = buildActivityTrainingDataset({
        query: {
          source: 'ACTIVITIES',
          from: '2026-12-20',
          to: '2026-12-26',
          groupBy: 'ACTIVITY',
          measures: ['DURATION_MIN'],
        },
        timezone: 'Europe/Berlin',
        activities: [
          {
            hashId: 'ride-1',
            activityName: 'Christmas Ride',
            sportType: SportType.CYCLING,
            startTime: new Date('2026-12-25T15:59:00.000Z'),
            timezone: 'Europe/Berlin',
            timerTime: 6060,
            elapsedTime: 6060,
            distance: 45000,
            avgHeartRate: 142,
            avgPower: 185,
          },
        ],
        truncated: false,
      });
      expect(dataset.rows[0]).toMatchObject({
        start: '2026-12-25',
        dayOfWeek: 'Friday',
        localTime: '16:59',
        localTimeOfDay: 'afternoon',
        timezone: 'Europe/Berlin',
      });

      // activity.search, activity.day_view, activity.recent, training.readiness, training.weekSummary, bests.summary
      const searchOut = (await activitySearchTool.summarizeForModel!({
        ctx,
        input: {},
        output: {
          items: [
            {
              hashId: 'ride-1',
              sportType: 'CYCLING',
              startTime: '2026-12-25T15:59:00.000Z',
              timezone: 'Europe/Berlin',
            },
          ],
        },
        maxChars: 2500,
      })) as { items: Array<Record<string, unknown>> };
      expect(searchOut.items[0]).toMatchObject({
        localDate: '2026-12-25',
        dayOfWeek: 'Friday',
        localTime: '16:59',
        localTimeOfDay: 'afternoon',
      });
      expect(searchOut.items[0]).not.toHaveProperty('startTime');

      const dayOut = (await activityDayViewTool.summarizeForModel!({
        ctx,
        input: { date: '2026-12-25' },
        output: {
          kind: 'activity_day_view',
          date: '2026-12-25',
          items: [
            {
              hashId: 'ride-1',
              sportType: 'CYCLING',
              startTime: '2026-12-25T15:59:00.000Z',
            },
          ],
        },
        maxChars: 8000,
      })) as { dayOfWeek: string; items: Array<Record<string, unknown>> };
      expect(dayOut.dayOfWeek).toBe('Friday');
      expect(dayOut.items[0]).toMatchObject({
        dayOfWeek: 'Friday',
        localTime: '16:59',
        localTimeOfDay: 'afternoon',
      });
      expect(dayOut.items[0]).not.toHaveProperty('startTime');

      const recentOut = (await recentActivitiesTool.summarizeForModel!({
        ctx,
        input: {},
        output: {
          kind: 'activity_recent',
          items: [
            {
              hashId: 'ride-1',
              sportType: 'CYCLING',
              startTime: '2026-12-25T15:59:00.000Z',
            },
          ],
        },
        maxChars: 8000,
      })) as { items: Array<Record<string, unknown>> };
      expect(recentOut.items[0]).not.toHaveProperty('startTime');
      expect(recentOut.items[0].dayOfWeek).toBe('Friday');

      const readinessOut = (await trainingReadinessTool.summarizeForModel!({
        ctx,
        input: {},
        output: {
          asOf: '2026-12-25',
          loadField: 'dailyValue',
          current: {},
          windows: {
            last7: { totalLoad: 0, avgDailyLoad: 0, activeDays: 0 },
            last14: { totalLoad: 0, avgDailyLoad: 0, activeDays: 0 },
            last28: { totalLoad: 0, avgDailyLoad: 0, activeDays: 0 },
          },
          deltas: { load7VsPrev7: 0, load14VsPrev14: 0, load28VsPrev28: 0 },
          week: { currentLoad: 0, previousLoad: 0, delta: 0 },
          recentActivities: [
            {
              hashId: 'ride-1',
              sportType: 'CYCLING',
              startTime: '2026-12-25T15:59:00.000Z',
            },
          ],
        },
        maxChars: 8000,
      })) as { recentActivities: Array<Record<string, unknown>> };
      expect(readinessOut.recentActivities[0]).not.toHaveProperty('startTime');
      expect(readinessOut.recentActivities[0].localTimeOfDay).toBe('afternoon');

      const weekOut = (await trainingWeekSummaryTool.summarizeForModel!({
        ctx,
        input: {},
        output: {
          plan: null as never,
          loadField: 'dailyValue',
          anchorDate: '2026-12-25',
          week: { from: '2026-12-21', to: '2026-12-27', isoWeek: 52, isoWeekYear: 2026 },
          summary: {} as never,
          comparison: {} as never,
          activities: [
            {
              hashId: 'ride-1',
              sportType: 'CYCLING',
              startTime: '2026-12-25T15:59:00.000Z',
            },
          ],
        },
        maxChars: 8000,
      })) as { activities: Array<Record<string, unknown>> };
      expect(weekOut.activities[0]).not.toHaveProperty('startTime');
      expect(weekOut.activities[0].dayOfWeek).toBe('Friday');

      const bestsOut = (await bestsSummaryTool.summarizeForModel!({
        ctx,
        input: {},
        output: {
          sportType: 'RUN',
          mode: 'distance',
          range: {},
          itemCount: 1,
          items: [
            {
              key: '5000',
              paceSec: 300,
              timeSec: 1500,
              paceBaseM: 1000,
              activityId: 'act-pr',
              activityTime: '2026-12-25T15:59:00.000Z',
              topResults: [],
            },
          ],
        },
        maxChars: 3000,
      })) as { items: Array<Record<string, unknown>> };
      expect(bestsOut.items[0]).toMatchObject({
        localDate: '2026-12-25',
        dayOfWeek: 'Friday',
        localTime: '16:59',
        localTimeOfDay: 'afternoon',
      });
    });
  });

  describe('I-17C: Today Suggestion draft isolation & zombie draft TTL auto-discard', () => {
    it('isolates pending READY draft from plan.schedule_view under TODAY_SUGGESTION while splitting published vs pending counts in chat', async () => {
      const pendingDraft: CalendarWorkingDraft = {
        id: 'c2f21e6d-draft',
        planId: 'plan-1',
        title: 'Primary',
        revision: 2,
        stage: 'READY',
        createdAt: '2026-12-25T00:00:00.000Z',
        lastUserEditAt: '2026-12-25T00:00:00.000Z',
        updatedAt: '2026-12-25T00:00:00.000Z',
        edits: [
          {
            kind: 'ADD',
            candidateKey: 'cand-walk-run',
            targetDate: '2026-12-26',
            workout: {
              sportType: 'RUN',
              name: '24-min Walk-Run',
              definition: { text: 'work 24m' },
            },
          } as never,
        ],
        workouts: {},
        afterWorkouts: {
          'cand-walk-run': {
            name: '24-min Walk-Run',
            sportType: 'RUN',
            scheduledDate: '2026-12-26',
            plannedDurationSeconds: 1440,
          },
        },
        progress: { completed: 1, total: 1 },
      };

      const makeCtx = (background: boolean) =>
        ({
          session: { user: { id: 'u_eaf57cbccac2' } },
          currentTurnCalendar: { date: '2026-12-25', timezone: 'UTC' },
          backgroundTask: background ? { taskType: 'TODAY_SUGGESTION' } : undefined,
          planQuery: {
            findCoachPlanSnapshot: jest.fn(async () => ({
              id: 'plan-1',
              title: 'Primary',
              status: 'ACTIVE',
              periodWeeks: 6,
              startDate: '2026-12-21',
              workouts: [],
            })),
          },
          planService: {
            getPlanDetail: jest.fn(async () => ({ plan: { workouts: [] } })),
          },
          calendarDrafts: {
            current: jest.fn(async () => pendingDraft),
            dateContext: jest.fn(async () => ({
              markers: [],
              competitions: [],
              conflicts: [],
            })),
          },
        }) as unknown as AiToolContext;

      const todaySuggestionView = await planScheduleViewTool.execute(
        makeCtx(true),
        { from: '2026-12-21', to: '2026-12-27' },
      );
      expect(todaySuggestionView.draft).toBeNull();
      expect(todaySuggestionView.workouts).toEqual([]);

      const chatView = await planScheduleViewTool.execute(makeCtx(false), {
        from: '2026-12-21',
        to: '2026-12-27',
      });
      expect(chatView.workouts).toHaveLength(1);
      const summary = buildProjectedScheduleSummary(
        chatView.workouts,
        '2026-12-21',
        '2026-12-27',
        'monday',
        42,
        '2026-12-25',
      );
      expect(summary.weeks[0]).toMatchObject({
        totalSessions: 1,
        publishedSessionCount: 0,
        pendingAddCount: 1,
        pendingDeleteCount: 0,
      });
    });

    it('drops >48h stale unconfirmed drafts from TodaySuggestionConstraintProjector and auto-discards 8-day zombie READY drafts in PlanCalendarDraftService.reconcile', async () => {
      // 1. Projector hides 8-day-old unconfirmed draft (>48h)
      const eightDaysAgoIso = new Date(
        Date.now() - 8 * 24 * 60 * 60 * 1000,
      ).toISOString();
      const staleDraft: CalendarWorkingDraft = {
        id: 'c2f21e6d',
        planId: 'plan-1',
        title: 'Primary',
        revision: 4,
        stage: 'READY',
        createdAt: eightDaysAgoIso,
        lastUserEditAt: eightDaysAgoIso,
        updatedAt: new Date().toISOString(), // even if rollover touched updatedAt!
        edits: [
          {
            kind: 'ADD',
            candidateKey: 'cand-tomorrow',
            targetDate: '2026-12-26',
            workout: { sportType: 'RUN', name: '24-min Walk-Run' },
          } as never,
        ],
        workouts: {},
        afterWorkouts: {
          'cand-tomorrow': {
            name: '24-min Walk-Run',
            sportType: 'RUN',
            plannedDurationSeconds: 1440,
          },
        },
        progress: { completed: 1, total: 1 },
      };

      const projector = new TodaySuggestionConstraintProjector(
        {
          preferredTimezone: jest.fn(async () => 'UTC'),
          buildContext: jest.fn(async () => ({
            anchor: { anchorDate: '2026-12-25', timezone: 'UTC' },
            contextId: 'ctx-1',
            plan: {
              id: 'plan-1',
              status: 'ACTIVE',
              title: 'Primary',
              goal: null,
              currentWeekIndex: 1,
              updatedAt: '2026-12-25T00:00:00Z',
            },
            day: {
              plannedWorkouts: [],
              linkedActivities: [],
              unlinkedActivities: [],
              completionState: 'OPEN',
            },
            tomorrow: { plannedWorkouts: [] },
            recentEvents: [],
            recentLoad: null,
            competitionContext: null,
            workoutMatching: [],
          })),
        } as never,
        {
          build: jest.fn(async () => ({
            decisionReadStatus: 'AVAILABLE',
            assessmentReadStatus: 'AVAILABLE',
            decisions: [],
            assessments: [],
          })),
          forFactRevision: jest.fn((state) => state),
        } as never,
        {
          pendingInquiry: jest.fn(async () => null),
        } as never,
        {
          activityEvidence: jest.fn(async () => ({
            activities: { readyCount: 0, latestReadyAt: null, processing: [] },
            windowDays: 35,
            asOf: '2026-12-25T00:00:00Z',
          })),
          snapshot: jest.fn(async () => ({
            kind: 'training_data_coverage',
            asOf: '2026-12-25T00:00:00Z',
            window: { days: 35, since: '2026-11-20T00:00:00Z' },
            availableActivityImportMethods: {
              fileUpload: { enabled: true, formats: ['FIT', 'TCX', 'GPX'] },
              providers: [],
            },
            activities: {
              readyCount: 0,
              latestReadyAt: null,
              processing: [],
              recentFailed: [],
            },
            imports: { activeBatchCount: 0, recentBatches: [] },
            integrations: [],
            signals: {
              hasConnectedActivityImport: false,
              hasAutomaticActivityImport: false,
              hasRecentFileImport: false,
              syncInProgress: false,
              syncError: false,
              activityProcessingPending: false,
            },
          })),
          recentActivityFacts: jest.fn(async () => []),
        } as never,
        undefined,
        {
          snapshot: jest.fn(() => ({
            edition: 'self-host',
            capabilities: { ai: { state: 'enabled' } },
          })),
        } as never,
        {
          evaluate: jest.fn(async () => ({
            features: { 'ai.todaySuggestion': { allowed: true } },
          })),
        } as never,
        {
          feedbackForDate: jest.fn(async () => null),
          getLatestForDate: jest.fn(async () => null),
          getLatestUserFeedback: jest.fn(async () => null),
          loadTodayFeedback: jest.fn(async () => null),
        } as never,
        {
          findMany: jest.fn(async () => []),
          findStandaloneInRange: jest.fn(async () => []),
        } as never,
        undefined,
        {
          calendarDayMarker: { findMany: jest.fn(async () => []) },
          aiCoachSession: { findMany: jest.fn(async () => []) },
        } as never,
        { current: jest.fn(async () => staleDraft) } as never,
        {
          users: jest.fn(() => ({
            findUnique: jest.fn(async () => null),
          })),
        } as never,
      );
      const projected = await projector.project({
        userId: 'u_eaf57cbccac2',
        locale: 'en',
        allowAi: true,
      });
      expect(projected.pendingCalendarDraft).toBeNull();

      // 2. PlanCalendarDraftService.reconcile discards 8-day-old zombie draft instead of auto-reviewing it back to READY
      let storedRow: {
        id: string;
        userId: string;
        planId: string;
        revision: number;
        current: boolean | null;
        data: Record<string, unknown>;
        createdAt: Date;
        updatedAt: Date;
      } = {
        id: 'c2f21e6d',
        userId: 'u_eaf57cbccac2',
        planId: 'plan-1',
        revision: 4,
        current: true,
        data: {
          title: 'Primary',
          stage: 'READY',
          createdAt: '2026-12-17T08:00:00.000Z',
          lastUserEditAt: '2026-12-17T08:00:00.000Z',
          edits: [
            {
              kind: 'ADD',
              candidateKey: 'expired-1220',
              targetDate: '2026-12-20',
              workout: { sportType: 'RUN', name: 'Old Run' },
            },
            {
              kind: 'ADD',
              candidateKey: 'future-1226',
              targetDate: '2026-12-26',
              workout: { sportType: 'RUN', name: '24-min Walk-Run' },
            },
          ],
          workouts: {},
          afterWorkouts: {},
          progress: { completed: 2, total: 2 },
        },
        createdAt: new Date('2026-12-17T08:00:00.000Z'),
        updatedAt: new Date('2026-12-24T00:00:00.000Z'),
      };

      const prismaMock = {
        $executeRaw: jest.fn(async () => 1),
        $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
          fn(prismaMock),
        ),
        planCalendarDraft: {
          findMany: jest.fn(async () =>
            storedRow.current ? [storedRow] : [],
          ),
          findUniqueOrThrow: jest.fn(async () => storedRow),
          update: jest.fn(
            async (args: {
              data: {
                current?: boolean | null;
                data: Record<string, unknown>;
                revision: { increment: number };
              };
            }) => {
              storedRow = {
                ...storedRow,
                current:
                  args.data.current !== undefined
                    ? args.data.current
                    : storedRow.current,
                data: args.data.data,
                revision: storedRow.revision + 1,
                updatedAt: new Date('2026-12-25T12:00:00.000Z'),
              };
              return storedRow;
            },
          ),
        },
        planProposalPreview: { updateMany: jest.fn(async () => ({ count: 0 })) },
      };
      const draftService = new PlanCalendarDraftService(
        prismaMock as never,
        {} as never,
        {
          workingDraftTimeContext: jest.fn(async () => ({
            date: '2026-12-25',
            timeZone: 'UTC',
            refreshAt: '2026-12-26T00:00:00.000Z',
          })),
        } as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const reviewSpy = jest.spyOn(draftService, 'review');
      const nowSpy = jest
        .spyOn(Date, 'now')
        .mockReturnValue(Date.parse('2026-12-25T12:00:00.000Z'));
      let currentAfter: CalendarWorkingDraft | null;
      try {
        currentAfter = await draftService.current('u_eaf57cbccac2', 'plan-1');
      } finally {
        nowSpy.mockRestore();
      }
      expect(currentAfter).toBeNull();
      expect(storedRow.current).toBeNull();
      expect(storedRow.data.stage).toBe('DISCARDED');
      expect(storedRow.data.discardReason).toBe('EXPIRED_UNCONFIRMED');
      expect(reviewSpy).not.toHaveBeenCalled();
    });
  });

  describe('P2: Memory dual-track deduplication, short-ack pre-filter, and memory proposal retirement', () => {
    it('filters pure short acknowledgements deterministically without blocking goal/date messages', () => {
      expect(isShortAcknowledgementMessage('好的')).toBe(true);
      expect(isShortAcknowledgementMessage('收到！')).toBe(true);
      expect(isShortAcknowledgementMessage('ok')).toBe(true);
      expect(isShortAcknowledgementMessage('Thanks!')).toBe(true);
      expect(isShortAcknowledgementMessage('ok, race is July 17')).toBe(false);
      expect(isShortAcknowledgementMessage('好的，我10月跑全马')).toBe(false);
    });

    it('marks prior direct-tool-v1 user turns as alreadyAppliedToMemory and short-circuits Turn N+1 "好的" before calling Judge', async () => {
      const completeUpdate = jest.fn(async () => ({ count: 1 }));
      const reviseDocument = jest.fn(async () => ({
        decision: { operation: 'IGNORE' as const },
        model: 'deepseek-flash',
      }));
      const prisma = {
        aiCoachMemoryExtractionJob: {
          updateMany: completeUpdate,
          findFirst: jest.fn(async () => null),
          findMany: jest.fn(async () => [
            {
              sourceMessageId: 'msg-turn-1',
              decisionJson: { applied: true },
            },
          ]),
        },
        coachDecision: { findMany: jest.fn(async () => []) },
        aiCoachMessage: {
          findFirst: jest.fn(),
          findMany: jest.fn(),
        },
      };
      const worker = new AiCoachMemoryExtractionWorker(
        prisma as never,
        { getPreferredTimezone: jest.fn(async () => 'Asia/Shanghai') } as never,
        {
          read: jest.fn(async () => ({
            markdown: '# Athlete memory\n\n## Current goals\n- Sub-3 marathon',
            timing: [],
            version: 2,
            userEditedAt: null,
          })),
          apply: jest.fn(),
        } as never,
        {
          get: jest.fn(async () => ({ enabled: true })),
          isEnabled: jest.fn(async () => true),
          isAccountDeletionPending: jest.fn(async () => false),
        } as never,
        { reviseDocument } as never,
        { isGranted: jest.fn(async () => true) } as never,
      );

      // Case A: Turn 2 is "好的" -> short-circuit IGNORE without calling Judge
      const ackMsg = {
        id: 'msg-turn-2-ack',
        userId: 'u_ee2a82257df0',
        sessionId: 'sess-p2',
        role: 'USER',
        sequence: 3,
        content: '好的',
        message: null,
        createdAt: new Date('2026-12-25T11:37:32Z'),
      };
      prisma.aiCoachMessage.findFirst.mockResolvedValueOnce(ackMsg as never);
      prisma.aiCoachMessage.findMany.mockResolvedValueOnce([ackMsg] as never);

      await (
        worker as unknown as {
          process: (job: Record<string, unknown>) => Promise<void>;
        }
      ).process({
        id: 'job-ack',
        userId: 'u_ee2a82257df0',
        sessionId: 'sess-p2',
        sourceMessageId: 'msg-turn-2-ack',
        attempts: 1,
      });
      expect(reviseDocument).not.toHaveBeenCalled();
      expect(completeUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'SUCCEEDED',
            decisionJson: expect.objectContaining({
              operation: 'IGNORE',
              reason: 'SHORT_ACKNOWLEDGEMENT',
            }),
          }),
        }),
      );

      // Case B: Turn 2 is substantive -> Judge sees alreadyAppliedToMemory: true on Turn 1
      const turn1Msg = {
        id: 'msg-turn-1',
        userId: 'u_ee2a82257df0',
        sessionId: 'sess-p2',
        role: 'USER',
        sequence: 1,
        content: 'My goal is a sub-3 marathon in October 2027',
        message: null,
        createdAt: new Date('2026-12-25T11:36:52Z'),
      };
      const turn2Msg = {
        id: 'msg-turn-2-sub',
        userId: 'u_ee2a82257df0',
        sessionId: 'sess-p2',
        role: 'USER',
        sequence: 3,
        content: 'What should my weekly mileage target be?',
        message: null,
        createdAt: new Date('2026-12-25T11:37:32Z'),
      };
      prisma.aiCoachMessage.findFirst.mockResolvedValueOnce(turn2Msg as never);
      prisma.aiCoachMessage.findMany.mockResolvedValueOnce([
        turn2Msg,
        turn1Msg,
      ] as never);

      await (
        worker as unknown as {
          process: (job: Record<string, unknown>) => Promise<void>;
        }
      ).process({
        id: 'job-sub',
        userId: 'u_ee2a82257df0',
        sessionId: 'sess-p2',
        sourceMessageId: 'msg-turn-2-sub',
        attempts: 1,
      });
      expect(reviseDocument).toHaveBeenCalledWith(
        expect.objectContaining({
          recentConversation: expect.arrayContaining([
            expect.objectContaining({
              role: 'user',
              content: turn1Msg.content,
              alreadyAppliedToMemory: true,
            }),
          ]),
        }),
      );
    });

    it('rejects creating new memory pending confirmation proposals', async () => {
      const proposals = new CoachPendingProposalService(
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      await expect(
        proposals.createProposal({
          userId: 'u_ee2a82257df0',
          category: 'memory',
          summary: 'Save marathon goal',
          payload: {
            kind: 'athlete_memory_update',
            operation: 'UPDATE',
            summary: 'Save marathon goal',
            expectedDocumentVersion: 1,
            beforeMarkdown: '',
            afterMarkdown: '# Athlete memory',
            addedLines: [],
            removedLines: [],
          },
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
