import { makeBaseProjection } from './today-suggestion-projection.test-util';
import { TodaySuggestionWorkoutGeneratorService } from './today-suggestion-workout-generator.service';
import type {
  TodaySuggestionConstraintProjection,
  TodaySuggestionDraft,
} from './today-suggestion.types';

describe('TodaySuggestionWorkoutGeneratorService', () => {
  it('uses the dedicated generator skill and returns the validated standard Workout', async () => {
    const runBackgroundCoachTask = jest.fn(async (input) => ({
      result: input.validateResult({
        name: 'Gentle aerobic restart',
        sportType: 'RUN',
        sportDefinitionCode: 'ROAD_RUNNING',
        structureKind: 'ENDURANCE',
        dslVersion: 1,
        text: 'warmup 3m\nwork 12m\ncooldown 5m',
        notes:
          'Warm up easily for 3 minutes, run conversationally for 12 minutes, then walk for 5 minutes.',
      }),
      provider: 'test',
      model: 'test-model',
      runId: 'workout-run-1',
      operationId: 'operation-1',
      replayed: false,
    }));
    const definitions = {
      resolve: jest.fn(() => ({
        kind: 'ENDURANCE',
        version: 1,
        text: 'warmup 3m\nwork 12m\ncooldown 5m',
        structure: { kind: 'ENDURANCE', version: 1, blocks: [] },
        summary: {
          kind: 'ENDURANCE',
          durationSeconds: 1_200,
          stepCount: 3,
          hardSession: false,
        },
        warnings: [],
      })),
    };
    const service = new TodaySuggestionWorkoutGeneratorService(
      { runBackgroundCoachTask } as never,
      definitions as never,
    );
    const projection = makeBaseProjection({
      userId: 'user-1',
      locale: 'en',
      date: '2026-10-29',
      factHash: 'fact',
      constraintHash: 'constraint',
      lightContext: { load: { ctl: 0, atl: 0 } },
    });
    const draft = {
      headline: 'Restart gently today',
      summary: 'Use one short easy session to restore rhythm.',
      recommendation: {
        kind: 'TRAIN',
        durationMinutes: 20,
        intensity: 'VERY_EASY',
      },
      confidence: 'MEDIUM',
      evidenceCodes: ['LOAD_ZERO_28D'],
      preferredIntent: 'CREATE_TODAY_WORKOUT',
      secondaryIntents: ['ASK_COACH'],
      tags: ['Easy'],
    } as TodaySuggestionDraft;

    await expect(service.generate({ projection, draft })).resolves.toEqual(
      expect.objectContaining({
        runId: 'workout-run-1',
        workout: expect.objectContaining({
          name: 'Gentle aerobic restart',
          sportType: 'RUN',
          structureKind: 'ENDURANCE',
          text: 'warmup 3m\nwork 12m\ncooldown 5m',
          summary: expect.objectContaining({ durationSeconds: 1_200 }),
        }),
      }),
    );
    expect(runBackgroundCoachTask).toHaveBeenCalledWith(
      expect.objectContaining({
        taskType: 'TODAY_SUGGESTION_WORKOUT',
        activeSkillName: 'workout-generator',
        funding: 'PLATFORM',
        allowedToolNames: [
          'workout.intensity_strategy',
          'coach_task_submit_result',
        ],
      }),
    );
    expect(definitions.resolve).toHaveBeenCalledWith({
      kind: 'ENDURANCE',
      version: 1,
      source: 'TEXT',
      text: 'warmup 3m\nwork 12m\ncooldown 5m',
    });
  });

  it('rejects a generated Workout whose parsed duration changes the settled decision', async () => {
    const runBackgroundCoachTask = jest.fn(async (input) => ({
      result: input.validateResult({
        name: 'Too long',
        sportType: 'RUN',
        structureKind: 'ENDURANCE',
        dslVersion: 1,
        text: 'work 60m',
        notes: 'Run for sixty minutes.',
      }),
    }));
    const service = new TodaySuggestionWorkoutGeneratorService(
      { runBackgroundCoachTask } as never,
      {
        resolve: () => ({
          kind: 'ENDURANCE',
          version: 1,
          text: 'work 60m',
          structure: { kind: 'ENDURANCE', version: 1, blocks: [] },
          summary: {
            kind: 'ENDURANCE',
            durationSeconds: 3_600,
            stepCount: 1,
            hardSession: false,
          },
          warnings: [],
        }),
      } as never,
    );

    await expect(
      service.generate({
        projection: {
          userId: 'user-1',
          locale: 'en',
          date: '2026-10-29',
          factHash: 'fact',
          constraintHash: 'constraint',
          lightContext: {},
        } as TodaySuggestionConstraintProjection,
        draft: {
          recommendation: { kind: 'TRAIN', durationMinutes: 20 },
          preferredIntent: 'CREATE_TODAY_WORKOUT',
          secondaryIntents: [],
          summary: 'Run briefly.',
          evidenceCodes: [],
        } as unknown as TodaySuggestionDraft,
      }),
    ).rejects.toThrow('TODAY_WORKOUT_DURATION_MISMATCH');
  });

  it('allows STRETCHING with structureKind ENDURANCE and still blocks non-endurance sports (D-P1-2)', async () => {
    const resolve = jest.fn(() => ({
      kind: 'ENDURANCE',
      version: 1,
      text: 'warmup 3m\nwork 10m\ncooldown 2m',
      structure: { kind: 'ENDURANCE', version: 1, blocks: [] },
      summary: {
        kind: 'ENDURANCE',
        durationSeconds: 900,
        stepCount: 3,
        hardSession: false,
      },
      warnings: [],
    }));
    const makeRun = (payload: Record<string, unknown>) =>
      jest.fn(async (input) => ({
        result: input.validateResult(payload),
        provider: 'test',
        model: 'test-model',
        runId: 'stretch-run-1',
        operationId: 'op-1',
        replayed: false,
      }));
    const baseProjection = makeBaseProjection({
      userId: 'user-1',
      locale: 'en',
      date: '2026-10-29',
      factHash: 'fact',
      constraintHash: 'constraint',
      lightContext: {},
    });
    const baseDraft = {
      recommendation: { kind: 'RECOVER', durationMinutes: 15 },
      preferredIntent: 'CREATE_TODAY_WORKOUT',
      secondaryIntents: [],
      summary: 'Light mobility and stretching.',
      evidenceCodes: [],
    } as unknown as TodaySuggestionDraft;

    const stretchService = new TodaySuggestionWorkoutGeneratorService(
      {
        runBackgroundCoachTask: makeRun({
          name: 'Mobility and calf stretching',
          sportType: 'STRETCHING',
          sportDefinitionCode: 'STRETCHING',
          structureKind: 'ENDURANCE',
          dslVersion: 1,
          text: 'warmup 3m\nwork 10m\ncooldown 2m',
          notes:
            '3 min gentle hip circles, 10 min calf/hamstring/hip flexor mobility, 2 min easy breathing.',
        }),
      } as never,
      { resolve } as never,
    );

    const stretchResult = await stretchService.generate({
      projection: baseProjection,
      draft: baseDraft,
    });
    expect(stretchResult.workout).toMatchObject({
      sportType: 'STRETCHING',
      structureKind: 'ENDURANCE',
      name: 'Mobility and calf stretching',
    });

    for (const invalidSport of ['STRENGTH', 'UNKNOWN']) {
      const invalidService = new TodaySuggestionWorkoutGeneratorService(
        {
          runBackgroundCoachTask: makeRun({
            name: 'Invalid endurance sport',
            sportType: invalidSport,
            structureKind: 'ENDURANCE',
            dslVersion: 1,
            text: 'work 15m',
            notes: 'Should fail endurance sport validation.',
          }),
        } as never,
        { resolve } as never,
      );
      await expect(
        invalidService.generate({
          projection: baseProjection,
          draft: baseDraft,
        }),
      ).rejects.toThrow('TODAY_WORKOUT_ENDURANCE_SPORT_MISMATCH');
    }
  });

  it('aligns name (<=160) and notes (<=800) limits with WORKOUT_DSL_CONTRACT (D-P1-2)', async () => {
    const resolve = () => ({
      kind: 'ENDURANCE',
      version: 1,
      text: 'work 20m',
      structure: { kind: 'ENDURANCE', version: 1, blocks: [] },
      summary: {
        kind: 'ENDURANCE',
        durationSeconds: 1_200,
        stepCount: 1,
        hardSession: false,
      },
      warnings: [],
    });
    const projection = makeBaseProjection({
      userId: 'user-1',
      locale: 'en',
      date: '2026-10-29',
      factHash: 'fact',
      constraintHash: 'constraint',
      lightContext: {},
    });
    const draft = {
      recommendation: { kind: 'TRAIN', durationMinutes: 20 },
      preferredIntent: 'CREATE_TODAY_WORKOUT',
      secondaryIntents: [],
      summary: 'Easy 20 min run.',
      evidenceCodes: [],
    } as unknown as TodaySuggestionDraft;

    const runWith = (name: string, notes: string) =>
      new TodaySuggestionWorkoutGeneratorService(
        {
          runBackgroundCoachTask: jest.fn(async (input) => ({
            result: input.validateResult({
              name,
              sportType: 'RUN',
              structureKind: 'ENDURANCE',
              dslVersion: 1,
              text: 'work 20m',
              notes,
            }),
            provider: 'test',
            model: 'test-model',
            runId: 'run-len',
            operationId: 'op-len',
            replayed: false,
          })),
        } as never,
        { resolve } as never,
      ).generate({ projection, draft });

    // Exact boundaries (160 name, 800 notes) pass
    await expect(
      runWith('A'.repeat(160), 'B'.repeat(800)),
    ).resolves.toMatchObject({
      workout: { name: 'A'.repeat(160), notes: 'B'.repeat(800) },
    });

    // Over-limit name (161) rejected
    await expect(runWith('A'.repeat(161), 'Easy run notes.')).rejects.toThrow(
      'TODAY_WORKOUT_NAME_TOO_LONG',
    );

    // Over-limit notes (801) rejected
    await expect(runWith('Easy run', 'B'.repeat(801))).rejects.toThrow(
      'TODAY_WORKOUT_NOTES_TOO_LONG',
    );
  });
});
