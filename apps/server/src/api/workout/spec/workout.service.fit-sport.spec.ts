import { WorkoutService } from '../workout.service';

const fitMessages: Record<string, unknown>[] = [];

jest.mock('@garmin/fitsdk', () => ({
  Encoder: jest.fn().mockImplementation(() => ({
    writeMesg: jest.fn((message: Record<string, unknown>) => {
      fitMessages.push(message);
    }),
    close: jest.fn(() => new Uint8Array([14, 16, 0, 0, 0, 0, 0, 0, 46, 70, 73, 84])),
    finish: jest.fn(() => ({
      bytes: new Uint8Array([14, 16, 0, 0, 0, 0, 0, 0, 46, 70, 73, 84]),
    })),
  })),
  Profile: {
    MesgNum: { FILE_ID: 0, WORKOUT: 26, WORKOUT_STEP: 27 },
    types: {
      sport: {
        0: 'generic',
        1: 'running',
        2: 'cycling',
        5: 'swimming',
        10: 'training',
        11: 'walking',
        17: 'hiking',
      },
      subSport: {
        0: 'generic',
        1: 'treadmill',
        3: 'trail',
        6: 'indoorCycling',
        7: 'road',
        17: 'lapSwimming',
        18: 'openWater',
        20: 'strengthTraining',
      },
    },
  },
}));

describe('WorkoutService.buildFITFromPlan sport normalization (BUG-WORKOUT-015)', () => {
  const service = new WorkoutService({ t: (k: string) => k } as never);
  const blocks = service.parsePlanText('warmup 10m\nwork 20m\ncooldown 5m');

  beforeEach(() => {
    fitMessages.length = 0;
  });

  it.each([
    ['RUN', 'running'],
    ['RUNNING', 'running'],
    ['CYCLING', 'cycling'],
    ['INDOOR_CYCLING', 'cycling'],
    ['ROAD_CYCLING', 'cycling'],
    ['indoorCycling', 'cycling'],
    ['roadCycling', 'cycling'],
    ['SWIM', 'swimming'],
    ['STRENGTH', 'training'],
    ['STRETCHING', 'training'],
    ['UNKNOWN', 'generic'],
    ['INVALID_SPORT', 'generic'],
  ])('normalizes sport=%s to valid FIT enum %s', async (input, expected) => {
    await service.buildFITFromPlan(blocks, { sport: input, name: `Test ${input}` });
    const workoutMsg = fitMessages.find((m) => m.mesgNum === 26);
    expect(workoutMsg?.sport).toBe(expected);
  });

  it('normalizes valid subSport variants and omits invalid subSport values', async () => {
    await service.buildFITFromPlan(blocks, {
      sport: 'CYCLING',
      subSport: 'indoor_cycling',
      name: 'Indoor Bike',
    });
    expect(fitMessages.find((m) => m.mesgNum === 26)?.subSport).toBe(
      'indoorCycling',
    );

    fitMessages.length = 0;
    await service.buildFITFromPlan(blocks, {
      sport: 'RUN',
      subSport: 'NOT_A_REAL_SUB_SPORT',
      name: 'Invalid SubSport',
    });
    expect(fitMessages.find((m) => m.mesgNum === 26)?.subSport).toBeUndefined();
  });
});
