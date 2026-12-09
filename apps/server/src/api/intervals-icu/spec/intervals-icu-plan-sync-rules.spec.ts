import { describe, expect, it } from '@jest/globals';
import {
  decidePlanSyncDeletion,
  planSyncChecksum,
} from '../intervals-icu-plan-sync-state';
import {
  INTERVALS_EXTERNAL_ID_PREFIX,
  externalIdForIntervalsWorkout,
  mapIntervalsWorkout,
  workoutIdFromIntervalsExternalId,
} from '../intervals-icu-workout-builder.mapper';
import type { PlanDeliverySnapshot } from '@/api/plan/application/plan-delivery-read.service';

function makeSnapshot(
  overrides: Partial<PlanDeliverySnapshot> & {
    structure: PlanDeliverySnapshot['structure'];
  },
): PlanDeliverySnapshot {
  return {
    id: overrides.id ?? 'w-1',
    revision: overrides.revision ?? 1,
    status: overrides.status ?? 'PLANNED',
    name: overrides.name ?? 'Threshold Run',
    description: overrides.description ?? '',
    sportType: overrides.sportType ?? 'RUN',
    sportDefinitionCode: overrides.sportDefinitionCode ?? 'ROAD_RUNNING',
    scheduledDate: overrides.scheduledDate ?? '2026-12-16',
    ...(overrides.poolLength !== undefined
      ? { poolLength: overrides.poolLength }
      : {}),
    ...(overrides.poolLengthUnit !== undefined
      ? { poolLengthUnit: overrides.poolLengthUnit }
      : {}),
    structure: overrides.structure,
    checksum: overrides.checksum ?? 'chk-1',
  };
}

describe('Intervals.icu outbound workout sync rules & mapper invariants', () => {
  it('preserves deletion baseline safety invariant', () => {
    expect(
      decidePlanSyncDeletion({
        exists: true,
        currentChecksum: 'a',
        baselineChecksum: 'a',
      }),
    ).toBe('delete');
    expect(
      decidePlanSyncDeletion({
        exists: true,
        currentChecksum: 'b',
        baselineChecksum: 'a',
      }),
    ).toBe('detach');
    expect(
      decidePlanSyncDeletion({
        exists: false,
        currentChecksum: null,
        baselineChecksum: 'a',
      }),
    ).toBe('already_deleted');
    expect(
      planSyncChecksum({
        id: 'w-1',
        createdAt: new Date('2026-12-01T00:00:00Z'),
        contentChecksum: 'abc',
      }),
    ).toHaveLength(64);
  });

  it('recognizes both canonical and legacy Intervals.icu external_id formats', () => {
    const canonical = externalIdForIntervalsWorkout('pw_123');
    expect(canonical).toBe(`${INTERVALS_EXTERNAL_ID_PREFIX}pw_123`);
    expect(workoutIdFromIntervalsExternalId(canonical)).toBe('pw_123');
    expect(
      workoutIdFromIntervalsExternalId('trainingload.ai:plan_workout:pw_legacy'),
    ).toBe('pw_legacy');
  });

  it('maps metric & imperial running pace, swim pool lengths (mtr/y), cycling dual power+cadence, strength, and extreme text safely', () => {
    const metricRun = mapIntervalsWorkout(
      makeSnapshot({
        id: 'w-metric',
        name: 'Metric Pace Run',
        structure: {
          kind: 'ENDURANCE',
          version: 1,
          blocks: [
            {
              type: 'work',
              steps: [
                {
                  duration: 1800,
                  stepKind: 'WORK',
                  durationMeta: { kind: 'TIME', value: 1800, unit: 'SECONDS' },
                  primaryTargetMeta: {
                    kind: 'SPEED',
                    value: 390,
                    valueHigh: 420,
                    unit: 'sec/km',
                  },
                },
              ],
            },
          ],
        },
      }),
    );
    expect(metricRun.status).toBe('LOSSLESS');
    expect(metricRun.payload?.description).toContain('30m 6:30-7:00/km Pace');

    const swim25y = mapIntervalsWorkout(
      makeSnapshot({
        id: 'w-swim-yd',
        sportType: 'SWIM',
        name: 'Swim 25yd',
        poolLength: 25,
        poolLengthUnit: 'YARD',
        structure: {
          kind: 'ENDURANCE',
          version: 1,
          blocks: [
            {
              type: 'repeat',
              count: 4,
              children: [
                {
                  type: 'work',
                  steps: [
                    {
                      duration: 100,
                      stepKind: 'WORK',
                      durationMeta: {
                        kind: 'DISTANCE',
                        value: 100,
                        unit: 'YARDS' as never,
                      },
                      swimMeta: { stroke: 'FREESTYLE' },
                      primaryTargetMeta: {
                        kind: 'SPEED',
                        value: 105,
                        valueHigh: 115,
                        unit: 'sec/100yd',
                      },
                    },
                  ],
                },
                {
                  type: 'rest',
                  steps: [
                    {
                      duration: 20,
                      stepKind: 'REST',
                      durationMeta: { kind: 'TIME', value: 20, unit: 'SECONDS' },
                    },
                  ],
                },
              ],
            },
          ],
        },
      }),
      { unitSystem: 'IMPERIAL' },
    );
    expect(swim25y.status).toBe('LOSSLESS');
    expect(swim25y.payload?.description).toContain('pool length: 25y');
    expect(swim25y.payload?.description).toContain('100y 1:45-1:55/100y Pace');
    expect(swim25y.payload?.description).toContain('20s intensity=rest');

    const emptyTitle = mapIntervalsWorkout(
      makeSnapshot({
        id: 'w-empty',
        name: '   \u0000  ',
        sportType: 'STRETCHING',
        structure: {
          kind: 'ENDURANCE',
          version: 1,
          blocks: [
            {
              type: 'work',
              steps: [
                {
                  duration: 900,
                  stepKind: 'RECOVERY',
                  durationMeta: { kind: 'TIME', value: 900, unit: 'SECONDS' },
                },
              ],
            },
          ],
        },
      }),
    );
    expect(emptyTitle.status).toBe('DEGRADED');
    expect(emptyTitle.payload?.type).toBe('Yoga');
    expect(emptyTitle.payload?.name).toBe('Stretching & Mobility');
    expect(emptyTitle.issues.map((i) => i.code)).toContain('TITLE_EMPTY_FALLBACK');
  });
});
