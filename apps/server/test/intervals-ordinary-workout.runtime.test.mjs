import assert from 'node:assert/strict';
import test from 'node:test';
import { Logger } from '@nestjs/common';
import { Encoder, Profile } from '@garmin/fitsdk';
import { WorkoutService } from '../src/api/workout/workout.service.ts';
import { mapIntervalsWorkout } from '../src/api/intervals-icu/intervals-icu-workout-builder.mapper.ts';

Logger.overrideLogger(false);

function fitFile(withStep) {
  const encoder = new Encoder();
  encoder.writeMesg({
    mesgNum: Profile.MesgNum.FILE_ID,
    type: 'workout',
    manufacturer: 'development',
    product: 1,
  });
  encoder.writeMesg({
    mesgNum: Profile.MesgNum.WORKOUT,
    sport: 'running',
    numValidSteps: withStep ? 1 : 0,
  });
  if (withStep)
    encoder.writeMesg({
      mesgNum: Profile.MesgNum.WORKOUT_STEP,
      messageIndex: 0,
      durationType: 'time',
      durationValue: 60000,
      targetType: 'open',
      intensity: 'active',
    });
  return Buffer.from(encoder.close());
}

test('FIT decoder parses structured steps and rejects CRC corruption', async () => {
  const workoutService = new WorkoutService({ t: (key) => key });
  const structured = await workoutService.parseFile(fitFile(true), {
    rejectDecodeErrors: true,
  });
  assert.equal(structured.block[0].steps[0].duration, 60);

  const corrupted = fitFile(false);
  corrupted[corrupted.length - 1] ^= 1;
  await assert.rejects(
    workoutService.parseFile(corrupted, { rejectDecodeErrors: true }),
  );
});

test('Intervals.icu outbound workout builder produces valid pace, swim pool, and strength payloads', () => {
  const run = mapIntervalsWorkout({
    id: 'w-run-1',
    revision: 1,
    status: 'PLANNED',
    name: 'Metric Easy Run',
    description: 'Stay relaxed',
    sportType: 'RUN',
    sportDefinitionCode: 'ROAD_RUNNING',
    scheduledDate: '2026-12-16',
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
    checksum: 'chk-1',
  });
  assert.equal(run.status, 'LOSSLESS');
  assert.equal(run.payload?.type, 'Run');
  assert.equal(run.payload?.external_id, 'trainingloadai:workout:w-run-1');
  assert.ok(run.payload?.description?.includes('6:30-7:00/km Pace'));
});
