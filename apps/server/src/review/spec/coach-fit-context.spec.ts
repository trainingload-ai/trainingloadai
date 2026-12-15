import { describe, expect, it, jest } from '@jest/globals';
import { SportType } from '@prisma/client';
import { CoachReviewContextService } from '../coach-review-context.service';
import { buildUnifiedActivityAnalysisInput } from '@/api/ai/activity-coach-unified-input';
import { activityByHashIdTool } from '@/api/ai/core/tools/activityByHashId.tool';

describe('AI Coach FIT context injection', () => {
  it('injects non-empty fitContext fields into CoachReviewContextService and omits fitContext when absent', async () => {
    const service = new CoachReviewContextService(
      { findReviewWindowWorkouts: jest.fn(async () => []) } as never,
      {
        findMany: jest.fn(async () => [
          {
            id: 1,
            hashId: 'act-with-fit',
            activityName: 'Hot tempo run',
            sportType: 'RUN',
            startTime: new Date('2026-08-25T10:00:00.000Z'),
            timezone: 'Asia/Shanghai',
            timerTime: 2400,
            elapsedTime: 2450,
            distance: 8000,
            sessionRpe: 7,
            avgHeartRate: 162,
            avgPower: null,
            planWorkoutLinks: [],
            activitySources: [
              {
                isPrimary: true,
                metadata: {
                  fitContext: {
                    workoutFeel: 'weak',
                    avgTemperatureC: 31,
                    maxTemperatureC: 34,
                    recoveryHrBpm: 125,
                    recoveryHrDropBpm: 37,
                    hrSourceKind: 'chest_strap',
                    aerobicTrainingEffect: 3.9,
                    anaerobicTrainingEffect: 1.2,
                    deviceName: 'garmin fr965',
                    hasPowerMeter: false,
                  },
                },
              },
            ],
          },
          {
            id: 2,
            hashId: 'act-no-fit',
            activityName: 'Easy shakeout',
            sportType: 'RUN',
            startTime: new Date('2026-08-25T13:00:00.000Z'),
            timezone: 'Asia/Shanghai',
            timerTime: 1200,
            elapsedTime: 1200,
            distance: 3500,
            sessionRpe: null,
            avgHeartRate: 132,
            avgPower: null,
            planWorkoutLinks: [],
            activitySources: [{ isPrimary: true, metadata: {} }],
          },
        ]),
      } as never,
      {
        batchGetActualLoad: jest.fn(
          async () =>
            new Map([
              [1, { actualLoad: 65 }],
              [2, { actualLoad: 22 }],
            ]),
        ),
      } as never,
      {
        getStoredSliceAsOf: jest.fn(async () => ({ latest: null, daily: [] })),
      } as never,
      { getComposedUserProfile: jest.fn(async () => null) } as never,
      { get: jest.fn() } as never,
    );

    const result = await service.build({
      userId: 'user-1',
      lang: 'zh',
      scale: 'daily',
      periodStart: new Date('2026-08-25T00:00:00.000Z'),
      periodEnd: new Date('2026-08-26T00:00:00.000Z'),
      context: {
        anchor: { anchorDate: '2026-08-25', timezone: 'Asia/Shanghai' },
        plan: { id: 'plan-1', title: '10K', goal: '10K', status: 'ACTIVE' },
        tomorrow: { plannedWorkouts: [] },
        nextWorkouts: [],
        recentLoad: {},
        competitionContext: { status: 'UNAVAILABLE' },
        recentEvents: [],
      } as never,
    });

    const dayActivities = result.recent7Days.at(-1)?.activities ?? [];
    expect(dayActivities).toHaveLength(2);
    expect(dayActivities[0].fitContext).toEqual({
      workoutFeel: 'weak',
      avgTemperatureC: 31,
      maxTemperatureC: 34,
      recoveryHrBpm: 125,
      recoveryHrDropBpm: 37,
      hrSourceKind: 'chest_strap',
      aerobicTrainingEffect: 3.9,
      anaerobicTrainingEffect: 1.2,
    });
    expect(dayActivities[1]).not.toHaveProperty('fitContext');
  });

  it('injects non-empty fit_context into UnifiedActivityAnalysisInput and activity.byHashId summarizeForModel without polluting empty activities', async () => {
    const withFit = await buildUnifiedActivityAnalysisInput(
      {
        id: 10,
        sportType: SportType.RUN,
        startTime: new Date('2026-08-25T10:00:00.000Z'),
        timezone: 'UTC',
        timerTime: 1800,
        distance: 6000,
        sessionRpe: 6,
        avgHeartRate: 155,
        maxHeartRate: 172,
        activitySources: [
          {
            isPrimary: true,
            metadata: {
              fitContext: {
                workoutFeel: 'normal',
                avgTemperatureC: 27,
                hrSourceKind: 'optical',
                aerobicTrainingEffect: 3.1,
              },
            },
          },
        ],
      } as never,
      'user-1',
    );

    expect(withFit.fit_context).toEqual({
      workoutFeel: 'normal',
      avgTemperatureC: 27,
      hrSourceKind: 'optical',
      aerobicTrainingEffect: 3.1,
    });

    const summaryWithFit = activityByHashIdTool.summarizeForModel!({
      input: { hashId: 'act-10' },
      output: withFit,
    } as never) as Record<string, unknown>;
    expect(summaryWithFit.fit_context).toEqual({
      workoutFeel: 'normal',
      avgTemperatureC: 27,
      hrSourceKind: 'optical',
      aerobicTrainingEffect: 3.1,
    });

    const strengthWithRpeAndFit = await buildUnifiedActivityAnalysisInput(
      {
        id: 12,
        sportType: SportType.STRENGTH,
        startTime: new Date('2026-08-25T10:00:00.000Z'),
        timezone: 'UTC',
        timerTime: 2400,
        sessionRpe: 7,
        activitySources: [
          {
            isPrimary: true,
            metadata: {
              fitContext: {
                workoutFeel: 'strong',
                hrSourceKind: 'chest_strap',
              },
            },
          },
        ],
      } as never,
      'user-1',
    );
    const summaryStrength = activityByHashIdTool.summarizeForModel!({
      input: { hashId: 'act-12' },
      output: strengthWithRpeAndFit,
    } as never) as Record<string, unknown>;
    expect(summaryStrength.session_rpe).toBe(7);
    expect(summaryStrength.fit_context).toEqual({
      workoutFeel: 'strong',
      hrSourceKind: 'chest_strap',
    });

    const withoutFit = await buildUnifiedActivityAnalysisInput(
      {
        id: 11,
        sportType: SportType.RUN,
        startTime: new Date('2026-08-25T10:00:00.000Z'),
        timezone: 'UTC',
        timerTime: 1800,
        distance: 6000,
        activitySources: [{ isPrimary: true, metadata: {} }],
      } as never,
      'user-1',
    );
    expect(withoutFit).not.toHaveProperty('fit_context');

    const summaryWithoutFit = activityByHashIdTool.summarizeForModel!({
      input: { hashId: 'act-11' },
      output: withoutFit,
    } as never) as Record<string, unknown>;
    expect(summaryWithoutFit).not.toHaveProperty('fit_context');
    expect(summaryWithoutFit).not.toHaveProperty('session_rpe');
  });
});
