import {
  buildTodaySuggestionSeedContext,
  TODAY_SUGGESTION_ALLOWED_TOOLS,
  TodaySuggestionAgentService,
} from './today-suggestion-agent.service';
import { COACH_TOOL_DEFINITIONS } from '../core/tool.registry';
import { ATHLETE_STATE_FACT_TOOLS } from '../athlete-state/athlete-state-result.contract';
import type { TodaySuggestionConstraintProjection } from './today-suggestion.types';

import { makeBaseProjection } from './today-suggestion-projection.test-util';

describe('TodaySuggestionAgentService', () => {
  it('rejects Chinese prose submitted for an English suggestion', async () => {
    const runBackgroundCoachTask = jest.fn(async (input) => ({
      result: input.validateResult({
        headline: 'Recover today',
        summary: '今天的训练已经足够，剩余时间请放松休息，不要再叠加强度。',
        recommendation: { kind: 'RECOVER' },
        confidence: 'MEDIUM',
        evidenceCodes: [],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [],
      }),
    }));
    const service = new TodaySuggestionAgentService({
      runBackgroundCoachTask,
    } as never);

    await expect(
      service.run({
        projection: makeBaseProjection({ locale: 'en' }),
      }),
    ).rejects.toMatchObject({ code: 'TODAY_SUGGESTION_LANGUAGE_MISMATCH' });
  });

  it('uses the shared core coach prompt (activeSkillName: null), Mode B read-only tools, and zero requiredToolNames', async () => {
    const runBackgroundCoachTask = jest.fn(async (input) => ({
      result: input.validateResult({
        headline: 'Ready to get started',
        summary:
          'No activities or scheduled workouts are on your calendar yet.\n\nTell me your goal and weekly schedule whenever you want to map out your upcoming weeks.',
        proactiveSignal: { kind: 'DAILY_BRIEF' },
        recommendation: { kind: 'CHECK_IN' },
        confidence: 'LOW',
        preferredIntent: 'ASK_COACH',
      }),
      provider: 'test',
      model: 'test-model',
      runId: 'run-1',
      operationId: 'operation-1',
      replayed: false,
    }));
    const service = new TodaySuggestionAgentService({
      runBackgroundCoachTask,
    } as never);

    const projection = makeBaseProjection({
      constraints: ['NEVER_RECORDED_ACTIVITY', 'NO_ACTIVE_PLAN'],
    });
    const output = await service.run({ projection });

    expect(output.runId).toBe('run-1');
    expect(runBackgroundCoachTask).toHaveBeenCalledWith(
      expect.objectContaining({
        taskType: 'TODAY_SUGGESTION',
        activeSkillName: null,
        funding: 'PLATFORM',
        requiredToolNames: [],
        allowedToolNames: TODAY_SUGGESTION_ALLOWED_TOOLS,
        dedupeKey: 'today-suggestion:user-1:en:2026-12-24:whitelist-hash-1',
      }),
    );

    const { instructions, allowedToolNames } =
      runBackgroundCoachTask.mock.calls[0][0];
    expect(allowedToolNames).toEqual([
      'activity.search',
      'activity.day_view',
      'activity.byHashId',
      'training.readiness',
      'training.data_coverage',
      'health.summary',
      'calendar.day_markers.list',
      'plan.schedule_view',
      'competition.events.list',
      'coach_task_submit_result',
    ]);
    expect(allowedToolNames).not.toContain('activity.recent');
    expect(allowedToolNames).not.toContain('activity.series');
    expect(allowedToolNames).not.toContain('plan.execution_context');
    expect(allowedToolNames).not.toContain('integration.status');
    expect(instructions).toContain('activity.search');
    expect(instructions).not.toContain('activity.recent');
    expect(instructions).toContain('TODAY_SUGGESTION_SEED_CONTEXT_BEGIN');
    expect(instructions).not.toContain('SERVER_PROJECTION_BEGIN');
    const [, rawSeed] = instructions.split(
      'TODAY_SUGGESTION_SEED_CONTEXT_BEGIN\n',
    );
    const seedJson = rawSeed.split('\nTODAY_SUGGESTION_SEED_CONTEXT_END')[0];
    expect(seedJson).not.toContain('Training Plan');
    expect(seedJson).not.toContain('REST_DAY');
    expect(seedJson).not.toContain('REST_MARKER');
    expect(seedJson).not.toContain('sharedFacts');
    expect(seedJson).not.toContain('coverageDiagnosis');
  });

  it('builds tailored, deduplicated seed contexts for ACTIVITY_SYNCED, PLAN_CHANGED, and DAY_ROLLOVER', () => {
    const activitySeed = buildTodaySuggestionSeedContext(
      makeBaseProjection({
        recentChatDigest: [
          {
            title: '10k race pacing',
            summary: 'Targeting sub-42m next month.',
            updatedAt: '2026-12-23T12:00:00.000Z',
          },
        ],
        todayWorkouts: [
          {
            id: 'w-1',
            planId: 'plan-default-shell',
            scheduledDate: '2026-12-24',
            name: 'Threshold 4x8m',
            sportType: 'RUN',
            status: 'DONE',
            plannedDurationSeconds: 3600,
            linkedActivityCount: 1,
          },
        ],
        lightContext: {
          activityCoverage: { readyCount: 14, daysSinceLatestReady: 0 },
          todayActivities: [
            {
              hashId: 'act-1',
              title: 'Morning Threshold Run',
              sportType: 'RUN',
              startTime: '2026-12-24T00:30:00.000Z',
              durationMinutes: 58.4,
              distanceKm: 12.123,
              avgHeartRate: 168.4,
              actualLoad: 84.23,
              linkedPlanWorkout: { name: 'Threshold 4x8m' },
            },
          ],
          recentActivities: [
            {
              hashId: 'act-1',
              title: 'Morning Threshold Run',
              sportType: 'RUN',
              startTime: '2026-12-24T00:30:00.000Z',
              durationMinutes: 58.4,
            },
            {
              hashId: 'act-2',
              title: 'Easy Spin',
              sportType: 'CYCLING',
              startTime: '2026-12-23T01:00:00.000Z',
              durationMinutes: 45,
            },
          ],
          sharedFacts: {
            memory: { markdown: 'Recovering from mild left calf tightness.' },
          },
        },
      }),
      'ACTIVITY_SYNCED',
    );
    expect(activitySeed.triggerEvent).toEqual({
      reason: 'ACTIVITY_SYNCED',
      latestActivities: [
        {
          hashId: 'act-1',
          title: 'Morning Threshold Run',
          sportType: 'RUN',
          localDate: '2026-12-24',
          dayOfWeek: 'Thursday',
          localTime: '08:30',
          localDateTime: '2026-12-24 08:30',
          localTimeOfDay: 'morning',
          timezone: 'Asia/Shanghai',
          relativeDay: 'today',
          durationMinutes: 58,
          distanceKm: 12.12,
          avgHeartRate: 168,
          actualLoad: 84.2,
          linkedWorkoutName: 'Threshold 4x8m',
        },
        {
          hashId: 'act-2',
          title: 'Easy Spin',
          sportType: 'CYCLING',
          localDate: '2026-12-23',
          dayOfWeek: 'Wednesday',
          localTime: '09:00',
          localDateTime: '2026-12-23 09:00',
          localTimeOfDay: 'morning',
          timezone: 'Asia/Shanghai',
          relativeDay: 'yesterday',
          durationMinutes: 45,
        },
      ],
      todayWorkouts: [
        {
          id: 'w-1',
          name: 'Threshold 4x8m',
          sportType: 'RUN',
          status: 'DONE',
          plannedDurationMinutes: 60,
          linkedActivityCount: 1,
        },
      ],
    });
    expect(activitySeed.baseContext.athleteMemory).toBe(
      'Recovering from mild left calf tightness.',
    );
    expect(activitySeed.baseContext.recentChatDigest).toHaveLength(1);
    expect(activitySeed.baseContext).not.toHaveProperty('weather');

    const planChangedSeed = buildTodaySuggestionSeedContext(
      makeBaseProjection({
        tomorrowWorkouts: [
          {
            id: 'w-2',
            planId: 'plan-default-shell',
            scheduledDate: '2026-12-25',
            name: 'Long Endurance Run',
            sportType: 'RUN',
            status: 'PLANNED',
            plannedDurationSeconds: 5400,
            linkedActivityCount: 0,
          },
        ],
        pendingCalendarDraft: {
          draftId: 'draft-1',
          revision: 2,
          stage: 'PENDING',
          confirmed: false,
          ageHours: 2,
          note: 'Unconfirmed draft only — NOT on the athlete calendar yet.',
          totalEditCount: 1,
          affectingTodayOrTomorrow: [],
        },
      }),
      'PLAN_CHANGED',
    );
    expect(planChangedSeed.triggerEvent).toEqual({
      reason: 'PLAN_CHANGED',
      todayWorkouts: [],
      tomorrowWorkouts: [
        {
          id: 'w-2',
          name: 'Long Endurance Run',
          sportType: 'RUN',
          status: 'PLANNED',
          plannedDurationMinutes: 90,
        },
      ],
    });
    expect(planChangedSeed.baseContext.unconfirmedCalendarDraft).toEqual({
      draftId: 'draft-1',
      revision: 2,
      stage: 'PENDING',
      confirmed: false,
      ageHours: 2,
      note: 'Unconfirmed draft only — NOT on the athlete calendar yet.',
      totalEditCount: 1,
      affectingTodayOrTomorrow: [],
    });

    const rolloverSeed = buildTodaySuggestionSeedContext(
      makeBaseProjection({
        activePlan: {
          id: 'plan-default-shell',
          title: 'Training Plan',
          goal: 'Sub-3:30 Spring Marathon',
          currentWeekIndex: 4,
        },
        weatherImpact: {
          status: 'available',
          confidence: 'HIGH',
          summary: 'Light rain expected this evening',
        } as unknown as TodaySuggestionConstraintProjection['weatherImpact'],
      }),
      'DAY_ROLLOVER',
    );
    expect(rolloverSeed.triggerEvent).toEqual({
      reason: 'DAY_ROLLOVER',
      todayScheduleState: 'UNSCHEDULED',
      trainingGoal: 'Sub-3:30 Spring Marathon',
    });
    expect(rolloverSeed.baseContext.weather).toMatchObject({
      status: 'available',
    });
  });

  it('keeps task instructions in English while preserving multilingual fact data', async () => {
    const runBackgroundCoachTask = jest.fn(
      async (_input: { instructions: string }) => ({ result: {} }),
    );
    const service = new TodaySuggestionAgentService({
      runBackgroundCoachTask,
    } as never);
    await service.run({
      projection: makeBaseProjection({
        locale: 'zh',
        todayWorkouts: [
          {
            id: 'w-zh',
            planId: null,
            scheduledDate: '2026-12-24',
            name: '轻松骑行',
            sportType: 'CYCLING',
            status: 'PLANNED',
            plannedDurationSeconds: 2700,
            linkedActivityCount: 0,
          },
        ],
      }),
    });
    const { instructions } = runBackgroundCoachTask.mock.calls[0][0];
    const [rules, facts] = instructions.split(
      'TODAY_SUGGESTION_SEED_CONTEXT_BEGIN',
    );
    expect(rules).not.toMatch(
      /\p{Script=Han}|\p{Script=Hangul}|\p{Script=Hiragana}|\p{Script=Katakana}/u,
    );
    expect(rules).toContain(
      'Write every athlete-facing field strictly in locale zh',
    );
    expect(rules).toContain('personal endurance coach');
    expect(rules).toContain('Take personal coaching ownership');
    expect(rules).not.toContain('separated by a blank line');
    expect(facts).toContain('轻松骑行');
  });

  it('passes a stable dedupeKey independent of localTime and minutesUntilDayEnd', async () => {
    const runBackgroundCoachTask = jest.fn(
      async (_input: { dedupeKey: string }) => ({
        result: {},
        provider: 'test',
        model: 'test-model',
        runId: 'run-1',
        operationId: 'op-1',
        replayed: false,
      }),
    );
    const service = new TodaySuggestionAgentService({
      runBackgroundCoachTask,
    } as never);
    await service.run({
      projection: makeBaseProjection({
        localTime: '08:01',
        minutesUntilDayEnd: 959,
      }),
    });
    await service.run({
      projection: makeBaseProjection({
        localTime: '08:42',
        minutesUntilDayEnd: 918,
      }),
    });
    expect(runBackgroundCoachTask.mock.calls[0][0].dedupeKey).toBe(
      'today-suggestion:user-1:en:2026-12-24:whitelist-hash-1',
    );
    expect(runBackgroundCoachTask.mock.calls[1][0].dedupeKey).toBe(
      runBackgroundCoachTask.mock.calls[0][0].dedupeKey,
    );
  });

  it('accepts slim conversational coach opener with multi-paragraph summary and kind-only proactiveSignal', async () => {
    const runBackgroundCoachTask = jest.fn(async (input) => ({
      result: input.validateResult({
        headline: '今天先轻松恢复',
        summary:
          '昨天那次强度跑后疲劳有所上来，今天没必要硬顶。\n\n要不要先改成轻松慢跑，或者聊聊这周后面怎么重新排课？',
        proactiveSignal: { kind: 'OVERLOAD_WARNING' },
        recommendation: { kind: 'RECOVER' },
        confidence: 'HIGH',
        evidenceCodes: ['RECENT_LOAD'],
        preferredIntent: 'ASK_COACH',
      }),
      provider: 'test',
      model: 'test-model',
      runId: 'run-2',
      operationId: 'op-2',
      replayed: false,
    }));
    const service = new TodaySuggestionAgentService({
      runBackgroundCoachTask,
    } as never);

    const output = await service.run({
      projection: makeBaseProjection({
        locale: 'zh',
        lightContext: {
          load: {
            rolling7DayLoad: 260,
            currentWeekLoad: 120,
            previousWeekLoad: 210,
          },
          activityCoverage: { readyCount: 10 },
        },
      }),
    });

    expect(output.draft.summary).toContain('\n\n');
    expect(output.draft.proactiveSignal).toEqual({ kind: 'OVERLOAD_WARNING' });
    expect(output.draft.evidenceCodes).toEqual(['RECENT_LOAD']);
  });

  it('reproduces I-25 (u_ee2a82257df0): surfaces yesterday MISSED_OR_UNLINKED, latestActivityDate 12/27, and cross-year upcoming dayOffsets (+1d Thu, +3d Sat)', async () => {
    const projection = makeBaseProjection({
      locale: 'zh',
      date: '2026-12-30',
      timezone: 'Asia/Shanghai',
      todayWorkouts: [],
      tomorrowWorkouts: [
        {
          id: 'w-1231',
          planId: 'plan-1',
          scheduledDate: '2026-12-31',
          name: '轻松跑',
          sportType: 'RUN',
          status: 'PLANNED',
          plannedDurationSeconds: 1500,
          linkedActivityCount: 0,
        },
      ],
      latestActivityAt: '2026-12-27T08:30:00+08:00',
      lightContext: {
        activityCoverage: {
          readyCount: 5,
          daysSinceLatestReady: 3,
        },
        recentActivities: [
          {
            hashId: 'act-1227',
            title: '轻松跑',
            sportType: 'RUN',
            startTime: '2026-12-27T00:30:00.000Z',
            timezone: 'Asia/Shanghai',
            durationMinutes: 25,
          },
        ],
        sharedFacts: {
          training: {
            facts: {
              currentWeek: {
                from: '2026-12-28',
                to: '2027-01-03',
                days: [
                  { date: '2026-12-28', state: 'REST_MARKER' },
                  {
                    date: '2026-12-29',
                    state: 'MISSED',
                    planned: [
                      {
                        workoutId: 'w-1229',
                        name: '轻松跑',
                        sport: 'RUN',
                        min: 25,
                        matched: false,
                      },
                    ],
                  },
                  { date: '2026-12-30', state: 'FUTURE_OPEN' },
                  {
                    date: '2026-12-31',
                    state: 'FUTURE_PLANNED',
                    planned: [
                      {
                        workoutId: 'w-1231',
                        name: '轻松跑',
                        sport: 'RUN',
                        min: 25,
                        matched: false,
                      },
                    ],
                  },
                  { date: '2027-01-01', state: 'FUTURE_OPEN' },
                  {
                    date: '2027-01-02',
                    state: 'FUTURE_PLANNED',
                    planned: [
                      {
                        workoutId: 'w-0102',
                        name: '轻松跑',
                        sport: 'RUN',
                        min: 30,
                        matched: false,
                      },
                    ],
                  },
                  { date: '2027-01-03', state: 'FUTURE_OPEN' },
                ],
              },
            },
          },
        },
      },
    });

    const seed = buildTodaySuggestionSeedContext(projection, 'DAY_ROLLOVER');
    expect(seed.triggerEvent).toMatchObject({
      reason: 'DAY_ROLLOVER',
      todayScheduleState: 'UNSCHEDULED',
      recentSchedule: {
        latestActivityDate: '2026-12-27',
        daysSinceLatestActivity: 3,
        yesterday: {
          date: '2026-12-29',
          dayOfWeek: 'Tuesday',
          dayOffset: -1,
          relativeDay: 'yesterday',
          actualActivityCount: 0,
          workouts: [
            {
              name: '轻松跑',
              sportType: 'RUN',
              plannedDurationMinutes: 25,
              executionState: 'MISSED_OR_UNLINKED',
              completed: false,
            },
          ],
        },
        upcomingWorkouts: [
          {
            date: '2026-12-31',
            dayOfWeek: 'Thursday',
            dayOffset: 1,
            relativeDay: 'tomorrow',
            name: '轻松跑',
            sportType: 'RUN',
            plannedDurationMinutes: 25,
          },
          {
            date: '2027-01-02',
            dayOfWeek: 'Saturday',
            dayOffset: 3,
            relativeDay: 'in_3_days',
            name: '轻松跑',
            sportType: 'RUN',
            plannedDurationMinutes: 30,
          },
        ],
      },
    });

    // Ensure internal REST_MARKER tokens still never leak into seed JSON.
    expect(JSON.stringify(seed)).not.toContain('REST_MARKER');

    const runBackgroundCoachTask = jest.fn(async (input) => ({
      result: input.validateResult({
        headline: '昨天未记录，周四再跑',
        summary:
          '昨天那节25分钟轻松跑还没看到记录，是跳过还是还没同步？今天日历空着，明天（周四）和周六各有一节轻松跑。',
        proactiveSignal: { kind: 'DAILY_BRIEF' },
        recommendation: { kind: 'CHECK_IN' },
        confidence: 'HIGH',
        evidenceCodes: [],
        preferredIntent: 'ASK_COACH',
      }),
      provider: 'test',
      model: 'test-model',
      runId: 'run-i25',
      operationId: 'op-i25',
      replayed: false,
    }));
    const service = new TodaySuggestionAgentService({
      runBackgroundCoachTask,
    } as never);
    await service.run({ projection, triggerReason: 'DAY_ROLLOVER' });

    const { instructions } = runBackgroundCoachTask.mock.calls[0][0];
    expect(instructions).toContain('MISSED_OR_UNLINKED');
    expect(instructions).toContain('dayOffset >= 3');
  });

  it('passes through objective intensityFacts in compactActivity (ACTIVITY_SYNCED & DAY_ROLLOVER) and adds intensity grounding rules', async () => {
    const intensityFacts = {
      avgPacePerKm: '5:00/km',
      maxHr: 167,
      lthr: 166,
      intensityFactor: 0.95,
      trainingEffect: 3.2,
      recoveryHours: 49,
      zoneMinutes: { hrZ4Plus: 21, hrZ4PlusPct: 33 },
      peaks: {
        hr10m: { value: 164, windowMin: '54-64m' },
        pace5km: { pacePerKm: '4:28/km', windowMin: '42-64m' },
      },
    };
    const projection = makeBaseProjection({
      locale: 'zh',
      date: '2026-12-31',
      timezone: 'Asia/Shanghai',
      lightContext: {
        activityCoverage: { readyCount: 10, daysSinceLatestReady: 1 },
        recentActivities: [
          {
            hashId: 'act-prog',
            title: '13km Run',
            sportType: 'RUN',
            startTime: '2026-12-30T01:00:00.000Z',
            timezone: 'Asia/Shanghai',
            durationMinutes: 65,
            distanceKm: 13.01,
            avgHeartRate: 146,
            actualLoad: 69,
            intensityFacts,
          },
          {
            hashId: 'act-older',
            title: 'Easy Run',
            sportType: 'RUN',
            startTime: '2026-12-28T01:00:00.000Z',
            timezone: 'Asia/Shanghai',
            durationMinutes: 40,
            distanceKm: 7,
            avgHeartRate: 135,
          },
        ],
      },
    });

    const syncedSeed = buildTodaySuggestionSeedContext(
      projection,
      'ACTIVITY_SYNCED',
    );
    const syncedLatest = syncedSeed.triggerEvent.latestActivities as Array<
      Record<string, unknown>
    >;
    expect(syncedLatest[0]).toMatchObject({
      hashId: 'act-prog',
      avgHeartRate: 146,
      actualLoad: 69,
      intensityFacts,
    });
    expect(syncedLatest[0]?.intensityFacts).not.toHaveProperty('pattern');
    expect(syncedLatest[1]).not.toHaveProperty('intensityFacts');

    const rolloverSeed = buildTodaySuggestionSeedContext(
      projection,
      'DAY_ROLLOVER',
    );
    const rolloverLatest = rolloverSeed.triggerEvent.latestActivities as Array<
      Record<string, unknown>
    >;
    expect(rolloverLatest).toHaveLength(2);
    expect(rolloverLatest[0]?.intensityFacts).toEqual(intensityFacts);

    const runBackgroundCoachTask = jest.fn(async (_input) => ({
      result: {},
      provider: 'test',
      model: 'test-model',
      runId: 'run-i29',
      operationId: 'op-i29',
      replayed: false,
    }));
    const service = new TodaySuggestionAgentService({
      runBackgroundCoachTask,
    } as never);
    await service.run({ projection, triggerReason: 'ACTIVITY_SYNCED' });

    const { instructions } = runBackgroundCoachTask.mock.calls[0][0];
    const [rules] = instructions.split('TODAY_SUGGESTION_SEED_CONTEXT_BEGIN');
    expect(rules).toContain('intensityFacts');
    expect(rules).toContain('zoneMinutes');
    expect(rules).toContain('peaks.*.windowMin');
    expect(rules).toContain('recoveryHours');
    expect(rules).not.toMatch(
      /\p{Script=Han}|\p{Script=Hangul}|\p{Script=Hiragana}|\p{Script=Katakana}/u,
    );
  });

  it('passes structured recentTurns into baseContext.recentChatDigest with bounded length guards and forbids re-asking already explained missed workouts without obsolete skipped wording', async () => {
    const longText = 'x'.repeat(250);
    const projection = makeBaseProjection({
      locale: 'zh',
      date: '2026-12-31',
      whitelistTriggerHash: 'whitelist-stable-1',
      recentChatDigest: [
        {
          title: '周三关于周二漏训的对话',
          updatedAt: '2026-12-30T10:00:00.000Z',
          recentTurns: [
            {
              role: 'USER',
              text: '我昨天（周二）忘了跑，今天补上行吗？',
              createdAt: '2026-12-30T09:57:00.000Z',
            },
            {
              role: 'ASSISTANT',
              text: '周二没跑没关系，不用硬补，明天周四按原计划轻松跑即可。',
              createdAt: '2026-12-30T09:58:00.000Z',
            },
            {
              role: 'USER',
              text: '好，那周二不补了，周四照常跑。',
              createdAt: '2026-12-30T09:59:00.000Z',
            },
            {
              role: 'ASSISTANT',
              text: longText,
              createdAt: '2026-12-30T10:00:00.000Z',
            },
            {
              role: 'USER',
              text: '收到，谢谢教练',
              createdAt: '2026-12-30T10:01:00.000Z',
            },
          ],
        },
        {
          title: 'Earlier session',
          updatedAt: '2026-12-29T10:00:00.000Z',
          recentTurns: [
            {
              role: 'USER',
              text: 'y'.repeat(250),
              createdAt: '2026-12-29T09:57:00.000Z',
            },
            {
              role: 'ASSISTANT',
              text: 'y'.repeat(250),
              createdAt: '2026-12-29T09:58:00.000Z',
            },
            {
              role: 'USER',
              text: 'y'.repeat(250),
              createdAt: '2026-12-29T09:59:00.000Z',
            },
            {
              role: 'ASSISTANT',
              text: 'y'.repeat(250),
              createdAt: '2026-12-29T10:00:00.000Z',
            },
          ],
        },
      ],
    });

    const seed = buildTodaySuggestionSeedContext(projection, 'DAY_ROLLOVER');
    const digest = seed.baseContext.recentChatDigest;
    expect(digest).toHaveLength(2);
    // Newest session keeps at most 4 tail turns in chronological order
    expect(digest?.[0]?.recentTurns).toHaveLength(4);
    expect(digest?.[0]?.recentTurns?.[0]).toEqual({
      role: 'ASSISTANT',
      text: '周二没跑没关系，不用硬补，明天周四按原计划轻松跑即可。',
      createdAt: '2026-12-30T09:58:00.000Z',
    });
    expect(digest?.[0]?.recentTurns?.[3]).toEqual({
      role: 'USER',
      text: '收到，谢谢教练',
      createdAt: '2026-12-30T10:01:00.000Z',
    });

    const allTurns = (digest ?? []).flatMap((item) => item.recentTurns ?? []);
    const totalChars = allTurns.reduce(
      (sum, turn) => sum + turn.text.length,
      0,
    );
    expect(totalChars).toBeLessThanOrEqual(800);
    for (const turn of allTurns) {
      expect(turn.text.length).toBeLessThanOrEqual(180);
    }
    // Session #2 retains a complete USER + ASSISTANT pair under balanced budget + rollover
    expect(digest?.[1]?.recentTurns?.length).toBeGreaterThanOrEqual(2);
    expect(digest?.[1]?.recentTurns?.slice(-2).map((t) => t.role)).toEqual([
      'USER',
      'ASSISTANT',
    ]);

    // Dedicated balanced 4x180 vs 4x180 verification in agent seed context
    const balancedSeed = buildTodaySuggestionSeedContext(
      makeBaseProjection({
        recentChatDigest: [
          {
            title: 'Session 1',
            updatedAt: '2026-12-30T10:00:00.000Z',
            recentTurns: [1, 2, 3, 4].map((seq) => ({
              role: seq % 2 === 1 ? 'USER' : 'ASSISTANT',
              text: `S1-${seq}: ` + 'x'.repeat(220),
              createdAt: `2026-12-30T10:0${seq}:00.000Z`,
            })),
          },
          {
            title: 'Session 2',
            updatedAt: '2026-12-29T10:00:00.000Z',
            recentTurns: [1, 2, 3, 4].map((seq) => ({
              role: seq % 2 === 1 ? 'USER' : 'ASSISTANT',
              text: `S2-${seq}: ` + 'y'.repeat(220),
              createdAt: `2026-12-29T10:0${seq}:00.000Z`,
            })),
          },
        ],
      }),
      'DAY_ROLLOVER',
    );
    const balancedDigest = balancedSeed.baseContext.recentChatDigest;
    expect(balancedDigest).toHaveLength(2);
    const balancedS1Chars = (balancedDigest?.[0]?.recentTurns ?? []).reduce(
      (sum, turn) => sum + turn.text.length,
      0,
    );
    const balancedS2Chars = (balancedDigest?.[1]?.recentTurns ?? []).reduce(
      (sum, turn) => sum + turn.text.length,
      0,
    );
    expect(balancedS1Chars).toBeLessThanOrEqual(400);
    expect(balancedS2Chars).toBeLessThanOrEqual(400);
    expect(balancedS1Chars + balancedS2Chars).toBeLessThanOrEqual(800);
    expect(balancedDigest?.[1]?.recentTurns?.map((t) => t.role)).toEqual([
      'USER',
      'ASSISTANT',
    ]);

    const runBackgroundCoachTask = jest.fn(async (_input) => ({
      result: {},
      provider: 'test',
      model: 'test-model',
      runId: 'run-chat-memory',
      operationId: 'op-chat-memory',
      replayed: false,
    }));
    const service = new TodaySuggestionAgentService({
      runBackgroundCoachTask,
    } as never);
    await service.run({ projection, triggerReason: 'DAY_ROLLOVER' });

    const { instructions, dedupeKey } = runBackgroundCoachTask.mock.calls[0][0];
    const [rules] = instructions.split('TODAY_SUGGESTION_SEED_CONTEXT_BEGIN');
    expect(rules).toContain('baseContext.recentChatDigest');
    expect(rules).toContain('recentTurns');
    expect(rules).toContain('baseContext.athleteMemory');
    expect(rules).toContain('NEVER ask again');
    expect(rules).not.toContain('whether they skipped');
    expect(rules).not.toMatch(
      /\p{Script=Han}|\p{Script=Hangul}|\p{Script=Hiragana}|\p{Script=Katakana}/u,
    );
    expect(dedupeKey).toBe(
      'today-suggestion:user-1:zh:2026-12-31:whitelist-stable-1',
    );
  });

  it('registers every allowlisted tool in COACH_TOOL_DEFINITIONS and enforces athleteMemory negative constraints (D-P1-1, D-P1-5 / I-33)', async () => {
    const registeredNames = new Set(COACH_TOOL_DEFINITIONS.map((t) => t.name));
    for (const toolName of TODAY_SUGGESTION_ALLOWED_TOOLS) {
      expect(registeredNames.has(toolName)).toBe(true);
    }
    for (const toolName of ATHLETE_STATE_FACT_TOOLS) {
      expect(registeredNames.has(toolName)).toBe(true);
    }
    expect(ATHLETE_STATE_FACT_TOOLS.has('activity.recent')).toBe(false);

    const runBackgroundCoachTask = jest.fn(async (input) => ({
      result: input.validateResult({
        headline: 'Keep it flat and easy today',
        summary:
          'Skipping Uetliberg so heart rate stays controlled, and keeping your legs fresh before tomorrow’s heavy strength session.',
        proactiveSignal: { kind: 'DAILY_BRIEF' },
        recommendation: {
          kind: 'TRAIN',
          durationMinutes: 35,
          intensity: 'EASY',
        },
        confidence: 'HIGH',
        evidenceCodes: ['MEMORY_CONSTRAINT_HONORED'],
        preferredIntent: 'ASK_COACH',
      }),
      provider: 'test',
      model: 'test-model',
      runId: 'run-uetliberg',
      operationId: 'op-uetliberg',
      replayed: false,
    }));
    const service = new TodaySuggestionAgentService({
      runBackgroundCoachTask,
    } as never);
    const memoryMarkdown = [
      '# Athlete memory',
      '',
      '## Preferences and regular constraints',
      '- Avoid running up Uetliberg for easy HR-capped sessions because the steep climb makes heart rate impossible to control.',
      '- Do not schedule hard lower-body running workouts the day before heavy leg strength sessions.',
    ].join('\n');

    await service.run({
      projection: makeBaseProjection({
        locale: 'en',
        lightContext: {
          sharedFacts: {
            memory: { markdown: memoryMarkdown },
          },
        },
      }),
      triggerReason: 'DAY_ROLLOVER',
    });

    const { instructions } = runBackgroundCoachTask.mock.calls[0][0];
    const [rules, rawSeed] = instructions.split(
      'TODAY_SUGGESTION_SEED_CONTEXT_BEGIN\n',
    );
    expect(rules).toContain(
      'Strictly obey every injury redline, route/intensity restriction, and standing schedule negative constraint in `baseContext.athleteMemory`',
    );
    expect(rules).toContain(
      'Never recommend a concrete workout, route, or action that violates a documented athlete memory constraint.',
    );
    expect(rules).toContain('activity.search');
    expect(rules).not.toContain('activity.recent');
    expect(rawSeed).toContain('Uetliberg');
  });
});
