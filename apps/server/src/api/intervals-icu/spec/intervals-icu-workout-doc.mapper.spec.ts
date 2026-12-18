import { describe, expect, it } from '@jest/globals';
import {
  mapIntervalsIcuWorkoutDocToPlanBlocks,
  mapIntervalsSport,
  parseIntervalsIcuCalendarEvent,
} from '../intervals-icu-workout-doc.mapper';
import {
  contentChecksum,
  syncChecksum,
} from '../intervals-icu-workout-checksum.util';

const VO2_FIXTURE = {
  steps: [
    {
      text: 'Warm up',
      power: { start: 50, end: 55, units: '%ftp' },
      duration: 300,
    },
    {
      reps: 6,
      text: '6x',
      steps: [
        {
          text: 'Hard',
          power: { value: 120, units: '%ftp' },
          duration: 120,
        },
        {
          text: 'Harder',
          power: { value: 130, units: '%ftp' },
          duration: 60,
        },
        {
          text: 'Easy',
          power: { value: 55, units: '%ftp' },
          duration: 180,
        },
      ],
    },
    {
      text: 'Cool Down',
      power: { units: '%ftp', value: 55 },
      duration: 300,
    },
  ],
  duration: 5400,
};

describe('intervals-icu-workout-doc.mapper', () => {
  it('maps warmup, repeat, and cooldown blocks', () => {
    const blocks = mapIntervalsIcuWorkoutDocToPlanBlocks(VO2_FIXTURE);
    expect(blocks).toHaveLength(3);
    expect(blocks[0]).toMatchObject({
      type: 'work',
      steps: [
        expect.objectContaining({
          stepKind: 'WARMUP',
          duration: 300,
          primaryTargetMeta: expect.objectContaining({
            value: 50,
            valueHigh: 55,
            unit: '%',
          }),
        }),
      ],
    });
    expect(blocks[1]).toMatchObject({
      type: 'repeat',
      count: 6,
      children: expect.arrayContaining([
        expect.objectContaining({ type: 'work' }),
        expect.objectContaining({ type: 'rest' }),
      ]),
    });
    expect(blocks[2]).toMatchObject({
      type: 'work',
      steps: [
        expect.objectContaining({
          stepKind: 'COOLDOWN',
          duration: 300,
        }),
      ],
    });
  });

  it('parses calendar event metadata', () => {
    const parsed = parseIntervalsIcuCalendarEvent({
      id: 97443804,
      start_date_local: '2026-07-07T17:00:00',
      type: 'Ride',
      name: 'VO2 Session',
      description: 'Stay smooth',
      workout_doc: VO2_FIXTURE,
    } as never);

    expect(parsed).toMatchObject({
      scheduledDate: '2026-07-07',
      sportType: 'CYCLING',
      name: 'VO2 Session',
      notes: 'Stay smooth',
    });
    expect(parsed?.blocks.length).toBe(3);
  });

  it('keeps contentChecksum stable for the same blocks', () => {
    const blocks = mapIntervalsIcuWorkoutDocToPlanBlocks(VO2_FIXTURE);
    const first = contentChecksum({ sportType: 'CYCLING', blocks });
    const second = contentChecksum({ sportType: 'CYCLING', blocks });
    expect(first).toBe(second);
  });

  it('changes checksums when only the exact sport subtype changes', () => {
    const blocks = mapIntervalsIcuWorkoutDocToPlanBlocks(VO2_FIXTURE);
    expect(
      contentChecksum({
        sportType: 'CYCLING',
        subSportType: 'ROAD_CYCLING',
        blocks,
      }),
    ).not.toBe(
      contentChecksum({
        sportType: 'CYCLING',
        subSportType: 'MOUNTAIN_BIKING',
        blocks,
      }),
    );
  });

  it('changes syncChecksum when name changes but contentChecksum stays same', () => {
    const blocks = mapIntervalsIcuWorkoutDocToPlanBlocks(VO2_FIXTURE);
    const content = contentChecksum({ sportType: 'CYCLING', blocks });
    const syncA = syncChecksum({
      scheduledDate: '2026-07-07',
      sportType: 'CYCLING',
      name: 'A',
      notes: null,
      blocks,
    });
    const syncB = syncChecksum({
      scheduledDate: '2026-07-07',
      sportType: 'CYCLING',
      name: 'B',
      notes: null,
      blocks,
    });
    expect(content).toBe(contentChecksum({ sportType: 'CYCLING', blocks }));
    expect(syncA).not.toBe(syncB);
  });

  it('maps distance steps, HR targets, pace targets, power watts/zones, cadence, and ramps', () => {
    const parsed = parseIntervalsIcuCalendarEvent({
      id: 1001,
      category: 'WORKOUT',
      start_date_local: '2026-12-20T07:00:00',
      type: 'TrailRun',
      name: 'Track & Threshold',
      description: 'Original DSL description',
      moving_time: 3600,
      icu_training_load: 72,
      workout_doc: {
        steps: [
          {
            text: 'Warm up',
            duration: 600,
            hr: { start: 65, end: 75, units: '%lthr' },
            ramp: true,
          },
          {
            reps: 4,
            steps: [
              {
                text: '1000m @ Z4',
                distance: 1000,
                pace: { value: 4, units: 'pace_zone' },
                cadence: { start: 175, end: 185, units: 'spm' },
              },
              {
                text: 'Easy jog',
                duration: 180,
                hr: { start: 130, end: 140, units: 'bpm' },
              },
            ],
          },
          {
            text: 'Cooldown',
            duration: 600,
            pace: { start: 95, end: 100, units: '%pace' },
          },
        ],
      },
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.structureKind).toBe('ENDURANCE');
    expect(parsed?.sportType).toBe('RUN');
    expect(parsed?.sportDefinitionCode).toBe('TRAIL_RUNNING');
    expect(parsed?.notes).toBe('Original DSL description');
    expect(parsed?.icuTrainingLoad).toBe(72);
    expect(parsed?.blocks).toHaveLength(3);
    expect(parsed?.blocks[0]).toMatchObject({
      type: 'work',
      steps: [
        expect.objectContaining({
          stepKind: 'WARMUP',
          duration: 600,
          primaryTargetMeta: expect.objectContaining({
            kind: 'HEART_RATE_ZONE',
            value: 65,
            valueHigh: 75,
            unit: '%',
          }),
        }),
      ],
    });
    expect(parsed?.blocks[1]).toMatchObject({
      type: 'repeat',
      count: 4,
      children: [
        {
          type: 'work',
          steps: [
            expect.objectContaining({
              duration: 0,
              durationMeta: { kind: 'DISTANCE', value: 1000, unit: 'METERS' },
              primaryTargetMeta: expect.objectContaining({
                kind: 'SPEED',
                zoneIndex: 4,
                zoneLabel: 'Z4',
              }),
              cadence: 180,
              secondaryTarget: expect.objectContaining({
                kind: 'CADENCE',
                value: 175,
                valueHigh: 185,
                unit: 'spm',
              }),
            }),
          ],
        },
        {
          type: 'rest',
          steps: [
            expect.objectContaining({
              duration: 180,
              heartRateBpm: 135,
              primaryTargetMeta: expect.objectContaining({
                kind: 'HEART_RATE_CUSTOM',
                value: 130,
                valueHigh: 140,
                unit: 'bpm',
              }),
            }),
          ],
        },
      ],
    });
  });

  it('maps watts, power zones, and m/s swim pace targets', () => {
    const ride = parseIntervalsIcuCalendarEvent({
      id: 1002,
      category: 'WORKOUT',
      start_date_local: '2026-12-21T00:00:00',
      type: 'VirtualRide',
      name: 'Wattage Intervals',
      workout_doc: {
        steps: [
          { text: 'Main', duration: 900, power: { start: 250, end: 270, units: 'w' } },
          { text: 'Zone', duration: 600, power: { value: 2, units: 'power_zone' } },
        ],
      },
    });
    expect(ride?.sportType).toBe('CYCLING');
    expect(ride?.sportDefinitionCode).toBe('INDOOR_CYCLING');
    expect(ride?.structureKind).toBe('ENDURANCE');
    expect(ride?.blocks[0]).toMatchObject({
      steps: [
        expect.objectContaining({
          powerWatts: 260,
          primaryTargetMeta: expect.objectContaining({
            kind: 'POWER_CUSTOM',
            value: 250,
            valueHigh: 270,
            unit: 'W',
          }),
        }),
      ],
    });
    expect(ride?.blocks[1]).toMatchObject({
      steps: [
        expect.objectContaining({
          primaryTargetMeta: expect.objectContaining({
            kind: 'POWER_ZONE',
            zoneIndex: 2,
            zoneLabel: 'Z2',
          }),
        }),
      ],
    });

    const swim = parseIntervalsIcuCalendarEvent({
      id: 1003,
      category: 'WORKOUT',
      start_date_local: '2026-12-21T00:00:00',
      type: 'OpenWaterSwim',
      name: 'OWS Cruise',
      workout_doc: {
        steps: [
          { text: 'Main', distance: 400, pace: { value: 1.25, units: 'm/s' } },
        ],
      },
    });
    expect(swim?.sportType).toBe('SWIM');
    expect(swim?.sportDefinitionCode).toBe('OPEN_WATER_SWIMMING');
    expect(swim?.blocks[0]).toMatchObject({
      steps: [
        expect.objectContaining({
          durationMeta: { kind: 'DISTANCE', value: 400, unit: 'METERS' },
          primaryTargetMeta: expect.objectContaining({
            kind: 'SPEED',
            value: 80,
            valueHigh: 80,
            unit: 'sec/100m',
          }),
        }),
      ],
    });
  });

  it('falls back to FREEFORM without dropping workouts when workout_doc is missing, unmappable, or non-endurance', () => {
    const noDoc = parseIntervalsIcuCalendarEvent({
      id: 2001,
      category: 'WORKOUT',
      start_date_local: '2026-12-22T00:00:00',
      type: 'Run',
      name: 'Easy Aerobic Run',
      description: '45 min easy conversational pace',
      moving_time: 2700,
    });
    expect(noDoc).toMatchObject({
      structureKind: 'FREEFORM',
      sportType: 'RUN',
      sportDefinitionCode: 'ROAD_RUNNING',
      name: 'Easy Aerobic Run',
      notes: '45 min easy conversational pace',
      text: '45 min easy conversational pace',
      plannedDurationSeconds: 2700,
      blocks: [],
    });

    const strength = parseIntervalsIcuCalendarEvent({
      id: 2002,
      category: 'WORKOUT',
      start_date_local: '2026-12-22T00:00:00',
      type: 'WeightTraining',
      name: 'Core & Legs',
      description: 'Squats 4x6, RDL 3x8',
      moving_time: 3000,
      workout_doc: { steps: [{ text: 'Circuit', duration: 1800 }] },
    });
    expect(strength).toMatchObject({
      structureKind: 'FREEFORM',
      sportType: 'STRENGTH',
      sportDefinitionCode: 'STRENGTH_TRAINING',
      blocks: [],
    });

    const noteEvent = parseIntervalsIcuCalendarEvent({
      id: 2003,
      category: 'NOTE',
      start_date_local: '2026-12-22T00:00:00',
      name: 'Travel day',
    });
    expect(noteEvent).toBeNull();
  });

  it('maps extended Intervals.icu sport types accurately', () => {
    expect(mapIntervalsSport('MountainBikeRide')).toEqual({
      sportType: 'CYCLING',
      sportDefinitionCode: 'MOUNTAIN_BIKING',
    });
    expect(mapIntervalsSport('GravelRide')).toEqual({
      sportType: 'CYCLING',
      sportDefinitionCode: 'GRAVEL_CYCLING',
    });
    expect(mapIntervalsSport('VirtualRun')).toEqual({
      sportType: 'RUN',
      sportDefinitionCode: 'TREADMILL_RUNNING',
    });
    expect(mapIntervalsSport('Treadmill')).toEqual({
      sportType: 'RUN',
      sportDefinitionCode: 'TREADMILL_RUNNING',
    });
    expect(mapIntervalsSport('Walk')).toEqual({
      sportType: 'RUN',
      sportDefinitionCode: 'WALKING',
    });
    expect(mapIntervalsSport('Hike')).toEqual({
      sportType: 'RUN',
      sportDefinitionCode: 'HIKING',
    });
    expect(mapIntervalsSport('Rowing')).toEqual({
      sportType: 'UNKNOWN',
      sportDefinitionCode: 'ROWING',
    });
    expect(mapIntervalsSport('Workout')).toEqual({
      sportType: 'UNKNOWN',
      sportDefinitionCode: 'OTHER',
    });
  });

  it('degrades to FREEFORM when repeat reps or flattened nested repeat children exceed the cap of 50 while keeping bounded repeats structured', () => {
    // 1. Single repeat block with reps > 50 -> degrades to FREEFORM
    const hugeReps = parseIntervalsIcuCalendarEvent({
      id: 3001,
      category: 'WORKOUT',
      start_date_local: '2026-12-22T00:00:00',
      type: 'Run',
      name: 'Excessive Reps',
      description: '100x 10s strides',
      moving_time: 2000,
      workout_doc: {
        steps: [
          {
            reps: 100,
            steps: [
              { text: 'Hard', duration: 10, pace: { value: 5, units: 'pace_zone' } },
              { text: 'Rest', duration: 10 },
            ],
          },
        ],
      },
    });
    expect(hugeReps?.structureKind).toBe('FREEFORM');
    expect(hugeReps?.blocks).toEqual([]);

    // 2. Nested repeat whose flattened children exceed 50 -> degrades to FREEFORM
    const hugeNested = parseIntervalsIcuCalendarEvent({
      id: 3002,
      category: 'WORKOUT',
      start_date_local: '2026-12-22T00:00:00',
      type: 'Ride',
      name: 'Explosive Nested Repeat',
      description: 'Nested micro-intervals',
      moving_time: 3600,
      workout_doc: {
        steps: [
          {
            reps: 3,
            steps: [
              {
                reps: 30,
                steps: [
                  { text: 'On', duration: 15, power: { value: 120, units: '%ftp' } },
                  { text: 'Off', duration: 15, power: { value: 50, units: '%ftp' } },
                ],
              },
            ],
          },
        ],
      },
    });
    expect(hugeNested?.structureKind).toBe('FREEFORM');
    expect(hugeNested?.blocks).toEqual([]);

    // 3. Nested repeat within limit (inner 2x2 = 4 <= 50) -> remains ENDURANCE
    const boundedNested = parseIntervalsIcuCalendarEvent({
      id: 3003,
      category: 'WORKOUT',
      start_date_local: '2026-12-22T00:00:00',
      type: 'Ride',
      name: 'Bounded Nested Repeat',
      description: '3 sets of 2x(30s/30s)',
      moving_time: 1800,
      workout_doc: {
        steps: [
          {
            reps: 3,
            steps: [
              {
                reps: 2,
                steps: [
                  { text: 'On', duration: 30, power: { value: 120, units: '%ftp' } },
                  { text: 'Rest', duration: 30, power: { value: 50, units: '%ftp' } },
                ],
              },
            ],
          },
        ],
      },
    });
    expect(boundedNested?.structureKind).toBe('ENDURANCE');
    expect(boundedNested?.blocks).toHaveLength(1);
    expect(boundedNested?.blocks[0]).toMatchObject({
      type: 'repeat',
      count: 3,
    });
    if (boundedNested?.blocks[0]?.type === 'repeat') {
      expect(boundedNested.blocks[0].children).toHaveLength(4);
    }
  });
});
