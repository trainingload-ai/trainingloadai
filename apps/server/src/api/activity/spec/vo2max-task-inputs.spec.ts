import { describe, expect, it, jest } from '@jest/globals';
import { PeakType, ScaleType, SportType } from '@prisma/client';
jest.mock('@/api/user/user.service', () => ({ UserService: class {} }));
import { Vo2MaxTask } from '../metrics/tasks/vo2max.task';
import type { MetricsContext } from '../metrics/context';
import { Vo2MaxEngineService } from '@/analyze/vo2max/vo2max-engine.service';
import { estimateVo2maxRunByHeartRate } from '@/algorithm/vo2max';

describe('VO2Max calculation input stability and quality gates', () => {
  it('uses this run averages instead of the previous persisted activity summary', async () => {
    const engine = {
      calculateRunActivityVo2Max: jest.fn(() => ({ vo2maxVdotByHr: 40 })),
    };
    const task = new Vo2MaxTask(
      {} as never,
      {} as never,
      engine as never,
      {} as never,
    );
    await task.exec({
      inputs: {
        sportType: SportType.RUN,
        activity: {
          id: 42,
          sportType: SportType.RUN,
          avgSpeed: 2.5,
          avgHeartRate: 140,
          elapsedTime: 3600,
          distance: 10_000,
        } as never,
      },
      cache: { hrThreshold: { maxHeartRate: 190 } },
      outputs: {
        paceBase: { avgSpeed: 2.7 } as never,
        heartRateBase: { avg: 143.24 } as never,
      },
      errors: {},
    } as MetricsContext);
    expect(engine.calculateRunActivityVo2Max).toHaveBeenCalledWith(
      10_000,
      3600,
      2.7,
      143.24,
      [],
      expect.objectContaining({ MHR: 190 }),
    );
  });

  it('does not fall back to single-activity 1s peak HR when user MAX_HR is not configured', async () => {
    const engine = new Vo2MaxEngineService();
    const task = new Vo2MaxTask(
      {} as never,
      {} as never,
      engine,
      {} as never,
    );
    const out = await task.exec({
      inputs: {
        sportType: SportType.RUN,
        activity: {
          id: 43,
          sportType: SportType.RUN,
          avgSpeed: 2.0,
          avgHeartRate: 145,
          elapsedTime: 2400,
          distance: 4800,
        } as never,
      },
      cache: {
        hrThreshold: null,
        profile: {},
        peakMetrics: {
          [`${PeakType.hr}:${ScaleType.TIME}:1`]: 160,
        },
      },
      outputs: {
        paceBase: { avgSpeed: 2.0 } as never,
        heartRateBase: { avg: 145 } as never,
      },
      errors: {},
    } as MetricsContext);

    expect(out.outputs.vo2max?.vo2maxVdotByHr).toBe(0);
    expect(out.outputs.vo2max?.vo2maxVdotByFactor).toBe(0);
  });

  it('rejects short runs, walking/very slow speeds, and out-of-band HR ratios', () => {
    const engine = new Vo2MaxEngineService();

    // < 10 min (599s)
    expect(
      engine.calculateRunActivityVo2Max(1500, 599, 2.5, 150, [], { MHR: 190 })
        .vo2maxVdotByHr,
    ).toBe(0);

    // slow walking speed (< 1.67 m/s)
    expect(
      engine.calculateRunActivityVo2Max(3000, 2000, 1.5, 140, [], { MHR: 190 })
        .vo2maxVdotByHr,
    ).toBe(0);

    // HR ratio below 0.65 (115 / 190 = 0.605)
    expect(
      engine.calculateRunActivityVo2Max(5000, 1800, 2.78, 115, [], { MHR: 190 })
        .vo2maxVdotByHr,
    ).toBe(0);

    // HR ratio above 0.95 (185 / 190 = 0.974)
    expect(
      engine.calculateRunActivityVo2Max(5000, 1800, 2.78, 185, [], { MHR: 190 })
        .vo2maxVdotByHr,
    ).toBe(0);

    // Valid steady run passes all gates
    const valid = engine.calculateRunActivityVo2Max(
      6000,
      2000,
      3.0,
      152,
      [],
      { MHR: 190, vo2maxCorrectionFactor: 1 },
    );
    expect(valid.vo2maxVdotByHr).toBeGreaterThanOrEqual(20);
    expect(valid.vo2maxVdotByFactor).toBe(valid.vo2maxVdotByHr);
  });

  it('clamps HR-based VO2max lower bound to VDOT_MIN (20)', () => {
    const estimate = estimateVo2maxRunByHeartRate({
      speedMmin: 100.2,
      maxHrPercent: 0.95,
    });
    expect(estimate).toBe(20);
  });
});
