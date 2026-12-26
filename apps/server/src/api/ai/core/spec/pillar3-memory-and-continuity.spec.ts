import { describe, expect, it } from '@jest/globals';
import {
  ACWR_MIN_RELIABLE_CTL,
  classifyPmcDataMaturity,
  computeReliableAcRatio,
} from '@shared/fitness-thresholds';
import {
  buildProjectedScheduleSummary,
  computeScheduleAdherenceSummary,
} from '../calendar-facts.util';
import { projectTrainingReadinessCard } from '../coach-metric-card-projector';
import { buildHistoryMessages } from '../coach-history-messages';
import { buildCoachSystemPrompt } from '../coach.prompt';
import { athleteStateSkill } from '../skills/athleteState.skill';
import { readinessCheckSkill } from '../skills/readinessCheck.skill';
import { validateMemoryDocumentUpdate } from '@/athlete-memory/domain/memory-document';
import { MemoryValidationError } from '@/athlete-memory/domain/memory-time';
import {
  formatAskUserQuestionSummaryForMemory,
  formatCoachQuestionReplyForMemory,
} from '../../memory/ai-coach-memory-extraction.worker';
import { buildTodaySuggestionSeedContext } from '../../today-suggestion/today-suggestion-agent.service';
import type { TodaySuggestionConstraintProjection } from '../../today-suggestion/today-suggestion.types';
import { TrainingInsightQueryService } from '@/training-insights/training-insight-query.service';

describe('Pillar 3 Batch A: Cold-start ACWR suppression & baseline guards', () => {
  it('suppresses ACWR on first light session (CTL=0.4, ATL=2.0 -> would be 5.66) and keeps ESTABLISHED accurate', () => {
    expect(classifyPmcDataMaturity({ ctl: 0, scoredDays: 0 })).toBe('ZERO');
    expect(classifyPmcDataMaturity({ ctl: 0.4, scoredDays: 1 })).toBe('SPARSE');
    expect(
      classifyPmcDataMaturity({ ctl: ACWR_MIN_RELIABLE_CTL, scoredDays: 2 }),
    ).toBe('ESTABLISHED');

    const coldStart = computeReliableAcRatio({
      atl: 2.0,
      ctl: 0.4,
      scoredDays: 1,
    });
    expect(coldStart).toEqual({
      acRatio: null,
      suppressedReason: 'COLD_START_LOW_CTL',
      dataMaturity: 'SPARSE',
    });

    const lowDenominatorEvenWith10Days = computeReliableAcRatio({
      atl: 8,
      ctl: 4,
      scoredDays: 10,
    });
    expect(lowDenominatorEvenWith10Days.acRatio).toBeNull();
    expect(lowDenominatorEvenWith10Days.suppressedReason).toBe(
      'COLD_START_LOW_CTL',
    );

    const established = computeReliableAcRatio({
      atl: 65,
      ctl: 50,
      scoredDays: 30,
    });
    expect(established).toEqual({
      acRatio: 1.3,
      suppressedReason: null,
      dataMaturity: 'ESTABLISHED',
    });
  });

  it('returns ratioBand=UNKNOWN and suppresses AC_ratio in TrainingInsightQueryService for cold-start swimmer', async () => {
    const service = new TrainingInsightQueryService(
      {
        listRange: async () => [
          {
            date: new Date('2026-12-24T00:00:00.000Z'),
            dailyValue: 15,
            runningValue: 0,
            cyclingValue: 0,
            swimmingValue: 15,
            ATL: 2.0,
            CTL: 0.4,
            TSB: -1.6,
          },
        ],
      } as never,
      { getRecentActivitiesForAi: async () => [] } as never,
      { listWorkoutsForMcp: async () => [] } as never,
      {
        bodyMetrics: () => ({
          findFirst: async () => ({ value: 'Asia/Shanghai' }),
        }),
        getPreferredCalendarWeekStart: async () => 'monday',
      } as never,
    );

    const readiness = await service.getReadiness({
      userId: 'u_381b16a29e53',
      asOf: '2026-12-24',
    });
    expect(readiness.dataMaturity).toBe('SPARSE');
    expect(readiness.acRatioSuppressedReason).toBe('COLD_START_LOW_CTL');
    expect(readiness.signals.acuteChronicRatio).toBeNull();
    expect(readiness.signals.ratioBand).toBe('UNKNOWN');
  });

  it('projects cold-start readiness card neutrally as Building baseline instead of danger (>1.5)', () => {
    const card = projectTrainingReadinessCard({
      output: {
        asOf: '2026-12-24',
        latestAvailableDate: '2026-12-24',
        dataMaturity: 'SPARSE',
        acRatioSuppressedReason: 'COLD_START_LOW_CTL',
        current: { ATL: 2.0, CTL: 0.4, TSB: -1.6, AC_ratio: 5.66 },
        windows: {
          last7: { totalLoad: 15, activeDays: 1 },
          last28: { totalLoad: 15, activeDays: 1 },
        },
      },
      lang: 'zh',
      observedAt: '2026-12-24T09:00:00.000Z',
    });

    expect(card.subtitle).toContain('基线建立中');
    expect(card.body).toHaveProperty('snapshotVariant', 'readiness_strip');
    expect(card.body).not.toHaveProperty('gauge');
  });

  it('includes cold-start guard in athleteStateSkill and coach voice prompt', () => {
    expect(athleteStateSkill.prompt).toContain(
      'Cold-start / sparse baseline guard',
    );
    expect(athleteStateSkill.prompt).toContain(
      'NEVER classify the athlete as `STRAINED`',
    );
    expect(buildCoachSystemPrompt('zh', null)).toContain(
      'never treat a first light session or cold-start PMC jump as overload',
    );
  });
});

describe('Pillar 3 Batch B: Rolling 7d/14d stale zombie schedule adherence', () => {
  it('flags LIKELY_STALE across month/week boundaries when past workouts are unlinked and future workouts exist', () => {
    const adherence = computeScheduleAdherenceSummary({
      asOfYmd: '2026-12-02', // Early in month (cross-month lookback into Nov)
      workouts: [
        {
          scheduledDate: '2026-11-26',
          status: 'PLANNED',
          linkedActivityCount: 0,
        },
        {
          scheduledDate: '2026-11-28',
          status: 'PLANNED',
          linkedActivityCount: 0,
        },
        {
          scheduledDate: '2026-11-30',
          status: 'PLANNED',
          linkedActivityCount: 0,
        },
        {
          scheduledDate: '2026-12-01',
          status: 'PLANNED',
          linkedActivityCount: 0,
        },
        {
          scheduledDate: '2026-12-02',
          status: 'PLANNED',
          linkedActivityCount: 0,
        },
        {
          scheduledDate: '2026-12-04',
          status: 'PLANNED',
          linkedActivityCount: 0,
        },
      ],
      dayMarkers: [],
      activities: [],
    });

    expect(adherence.last7d).toEqual({
      scheduledPastCount: 4,
      completedCount: 0,
      missedOrUnlinkedCount: 4,
      skippedCount: 0,
      unlinkedActivityCount: 0,
    });
    expect(adherence.consecutiveMissedScheduledDays).toBe(4);
    expect(adherence.upcomingScheduledNext14dCount).toBe(2);
    expect(adherence.staleScheduleSignal).toBe('LIKELY_STALE');
  });

  it('excludes SICK/REST day markers and SKIPPED/MOVED workouts, and distinguishes UNLINKED_ACTIVITY_PRESENT', () => {
    const sickExcluded = computeScheduleAdherenceSummary({
      asOfYmd: '2026-12-24',
      workouts: [
        {
          scheduledDate: '2026-12-18',
          status: 'PLANNED',
          linkedActivityCount: 0,
        },
        {
          scheduledDate: '2026-12-20',
          status: 'SKIPPED',
          linkedActivityCount: 0,
        },
        {
          scheduledDate: '2026-12-21',
          status: 'MOVED',
          linkedActivityCount: 0,
        },
        {
          scheduledDate: '2026-12-22',
          status: 'PLANNED',
          linkedActivityCount: 0,
        },
        {
          scheduledDate: '2026-12-25',
          status: 'PLANNED',
          linkedActivityCount: 0,
        },
      ],
      dayMarkers: [
        { date: '2026-12-18', type: 'SICK' },
        { date: '2026-12-22', type: 'REST' },
      ],
    });
    expect(sickExcluded.last7d.missedOrUnlinkedCount).toBe(0);
    expect(sickExcluded.last7d.skippedCount).toBe(1);
    expect(sickExcluded.staleScheduleSignal).toBe('NONE');

    const unlinkedActive = computeScheduleAdherenceSummary({
      asOfYmd: '2026-12-24',
      workouts: [
        {
          scheduledDate: '2026-12-18',
          status: 'PLANNED',
          linkedActivityCount: 0,
        },
        {
          scheduledDate: '2026-12-20',
          status: 'PLANNED',
          linkedActivityCount: 0,
        },
        {
          scheduledDate: '2026-12-22',
          status: 'PLANNED',
          linkedActivityCount: 0,
        },
        {
          scheduledDate: '2026-12-25',
          status: 'PLANNED',
          linkedActivityCount: 0,
        },
      ],
      activities: [{ localDate: '2026-12-21', linked: false }],
    });
    expect(unlinkedActive.staleScheduleSignal).toBe(
      'UNLINKED_ACTIVITY_PRESENT',
    );
  });

  it('tracks completedPastSessions and missedOrUnlinkedPastSessions in buildProjectedScheduleSummary', () => {
    const summary = buildProjectedScheduleSummary(
      [
        {
          date: '2026-12-21',
          state: 'PUBLISHED',
          status: 'DONE',
          linkedActivityCount: 1,
          sportType: 'RUN',
          name: 'Done Run',
        },
        {
          date: '2026-12-22',
          state: 'PUBLISHED',
          status: 'PLANNED',
          linkedActivityCount: 0,
          sportType: 'RUN',
          name: 'Missed Run',
        },
        {
          date: '2026-12-25',
          state: 'PUBLISHED',
          status: 'PLANNED',
          linkedActivityCount: 0,
          sportType: 'RUN',
          name: 'Future Run',
        },
      ],
      '2026-12-21',
      '2026-12-27',
      'monday',
      42,
      '2026-12-24',
    );
    expect(summary.weeks[0].completedPastSessions).toBe(1);
    expect(summary.weeks[0].missedOrUnlinkedPastSessions).toBe(1);
  });

  it('injects scheduleAdherence into TodaySuggestionSeedContext only when past scheduled workouts exist', () => {
    const baseProjection = {
      userId: 'u1',
      locale: 'zh',
      date: '2026-12-24',
      timezone: 'Asia/Shanghai',
      edition: 'self-host',
      allowAi: true,
      featureAllowed: true,
      accessState: 'ENABLED',
      factHash: 'h',
      whitelistTriggerHash: 'h',
      activityTriggerHash: 'h',
      planTriggerHash: 'h',
      isSyncing: false,
      constraintHash: 'h',
      continuityHash: 'h',
      validUntil: new Date('2026-12-25T00:00:00Z'),
      localTime: '09:00',
      minutesUntilDayEnd: 900,
      constraints: [],
      requiredToolNames: [],
      lightContext: {},
      activePlan: null,
      todayWorkouts: [],
      tomorrowWorkouts: [],
      latestActivityId: null,
      latestActivityAt: null,
      activityEvidence: {
        activities: { readyCount: 0, latestReadyAt: null, processing: [] },
      },
      coachState: { decisions: [] },
      pendingInquiry: null,
      activeDecisionId: null,
      highConcern: false,
      weatherImpact: { status: 'unavailable' },
      weatherAttribution: null,
    } as unknown as TodaySuggestionConstraintProjection;

    const emptySeed = buildTodaySuggestionSeedContext(
      {
        ...baseProjection,
        scheduleAdherence: computeScheduleAdherenceSummary({
          asOfYmd: '2026-12-24',
          workouts: [],
        }),
      },
      'DAY_ROLLOVER',
    );
    expect(emptySeed.baseContext).not.toHaveProperty('scheduleAdherence');

    const staleSeed = buildTodaySuggestionSeedContext(
      {
        ...baseProjection,
        scheduleAdherence: computeScheduleAdherenceSummary({
          asOfYmd: '2026-12-24',
          workouts: [
            {
              scheduledDate: '2026-12-18',
              status: 'PLANNED',
              linkedActivityCount: 0,
            },
            {
              scheduledDate: '2026-12-20',
              status: 'PLANNED',
              linkedActivityCount: 0,
            },
            {
              scheduledDate: '2026-12-22',
              status: 'PLANNED',
              linkedActivityCount: 0,
            },
            {
              scheduledDate: '2026-12-25',
              status: 'PLANNED',
              linkedActivityCount: 0,
            },
          ],
        }),
      },
      'DAY_ROLLOVER',
    );
    expect(staleSeed.baseContext.scheduleAdherence?.staleScheduleSignal).toBe(
      'LIKELY_STALE',
    );
    expect(readinessCheckSkill.prompt).toContain('LIKELY_STALE');
  });
});

describe('Pillar 3 Batch C: Memory section-timing invariant & clarification card notes', () => {
  it('rejects validUntil on new lines under Preferences or Training background, while allowing Recent context', () => {
    const previous = {
      markdown: [
        '# Athlete memory',
        '',
        '## Training background',
        '',
        '## Preferences and regular constraints',
        '',
        '## Current goals',
        '',
        '## Recent context',
      ].join('\n'),
      timing: [],
    };

    const badHabitLine =
      '- Goes to the gym 3 times per week and can run after gym sessions (expires 2026-12-24)';
    const badMarkdown = [
      '# Athlete memory',
      '',
      '## Training background',
      '',
      '## Preferences and regular constraints',
      badHabitLine,
      '',
      '## Current goals',
      '',
      '## Recent context',
    ].join('\n');

    let caught: unknown;
    try {
      validateMemoryDocumentUpdate(
        {
          markdown: badMarkdown,
          timing: [
            {
              text: badHabitLine,
              validUntil: '2026-12-24T23:59:59+08:00',
            },
          ],
          lineage: [
            {
              text: badHabitLine,
              previousLines: [],
              usesSourceMessage: true,
            },
          ],
        },
        previous,
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(MemoryValidationError);
    expect((caught as MemoryValidationError).code).toBe(
      'INVALID_SECTION_TIMING',
    );
    expect((caught as MemoryValidationError).validationFeedback).toContain(
      'Preferences and regular constraints'.toLowerCase(),
    );

    // Recent context temporary constraint with validUntil succeeds
    const tempLine = '- Traveling for work Dec 25-27, 2026 (until 2026-12-27)';
    const validRecent = validateMemoryDocumentUpdate(
      {
        markdown: [
          '# Athlete memory',
          '',
          '## Training background',
          '',
          '## Preferences and regular constraints',
          '- Goes to the gym 3 times per week and can run after gym sessions',
          '',
          '## Current goals',
          '',
          '## Recent context',
          tempLine,
        ].join('\n'),
        timing: [
          {
            text: tempLine,
            validUntil: '2026-12-27T23:59:59+08:00',
          },
        ],
        lineage: [
          {
            text: '- Goes to the gym 3 times per week and can run after gym sessions',
            previousLines: [],
            usesSourceMessage: true,
          },
          {
            text: tempLine,
            previousLines: [],
            usesSourceMessage: true,
          },
        ],
      },
      previous,
    );
    expect(validRecent.timing).toHaveLength(1);
    expect(validRecent.timing[0].text).toBe(tempLine);
  });

  it('preserves user note alongside selected option in formatCoachQuestionReplyForMemory and AskUserQuestion summary', () => {
    const assistantMsg = {
      id: 'msg_assistant_q1',
      role: 'ASSISTANT',
      content: '',
      message: {
        kind: 'ui_message',
        version: 1,
        role: 'assistant',
        parts: [],
        legacyMessage: {
          content: [
            {
              type: 'tool_use',
              id: 'call_ask_1',
              name: 'AskUserQuestion',
              input: {
                questions: [
                  {
                    id: 'weekly_days',
                    header: '每周训练天数',
                    question: '你平时一周大概能训练几天？',
                    options: [
                      { value: '1_2', label: '1–2 天' },
                      { value: '3_4', label: '3–4 天' },
                    ],
                  },
                ],
              },
            },
          ],
        },
      },
    };
    const userReplyMsg = {
      id: 'msg_user_r1',
      role: 'USER',
      content: '已回答\n- 每周训练天数: 3–4 天',
      message: {
        kind: 'ui_message',
        version: 1,
        role: 'user',
        parts: [],
        legacyMessage: {
          content: [
            { type: 'text', text: '已回答\n- 每周训练天数: 3–4 天' },
            {
              type: 'tool_result',
              tool_use_id: 'msg_assistant_q1',
              content: {
                kind: 'coach_question_reply',
                repliesToAssistantMessageId: 'msg_assistant_q1',
                questionToolUseId: 'call_ask_1',
                answers: { weekly_days: '3_4' },
                notes: { weekly_days: '实际 5 天' },
              },
            },
          ],
        },
      },
    };

    const askSummary = formatAskUserQuestionSummaryForMemory(assistantMsg);
    expect(askSummary).toContain('你平时一周大概能训练几天？');
    expect(askSummary).toContain('3–4 天');

    const formattedReply = formatCoachQuestionReplyForMemory(userReplyMsg, [
      assistantMsg,
    ]);
    expect(formattedReply).toContain('Selected option: 3–4 天');
    expect(formattedReply).toContain(
      'User note (authoritative if differing from option): 实际 5 天',
    );
  });

  it('retains note-only clarification replies in settledQuestionAnswers for main chat replay', () => {
    const messages = buildHistoryMessages({
      provider: 'deepseek',
      thinking: false,
      rows: [
        {
          role: 'ASSISTANT',
          content: '请问一周能练几天？',
          message: {
            kind: 'ui_message',
            version: 1,
            role: 'assistant',
            parts: [],
            legacyMessage: {
              content: [
                {
                  type: 'tool_use',
                  id: 'call_note_only',
                  name: 'AskUserQuestion',
                  input: {
                    questions: [
                      {
                        id: 'days',
                        header: '天数',
                        question: '一周能练几天？',
                        options: [{ value: '3_4', label: '3–4 天' }],
                      },
                    ],
                  },
                },
              ],
            },
          },
        },
      ],
      currentUserMessage: {
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'call_note_only',
            content: {
              kind: 'coach_question_reply',
              repliesToAssistantMessageId: 'msg_a1',
              questionToolUseId: 'call_note_only',
              answers: {},
              notes: { days: '实际 5 天' },
            },
          },
        ],
      },
    });

    const joined = JSON.stringify(messages);
    expect(joined).toContain('实际 5 天');
  });
});
