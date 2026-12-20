import { describe, expect, it } from '@jest/globals';
import { PowerEngineService } from './power-engine.service';

describe('PowerEngineService.computePowerSeriesAggregates (BUG-FIT-012)', () => {
  const service = new PowerEngineService();

  it('computes time-weighted average power on dense 1s-5s recordings', () => {
    const start = Date.parse('2026-12-15T08:00:00.000Z');
    const records = [0, 5, 10, 15, 20].map((s, idx) => ({
      tMs: start + s * 1000,
      power: idx % 2 === 0 ? 200 : 250,
      heartRate: 150,
      speed: 8.5,
    }));

    const agg = service.computePowerSeriesAggregates(records as never);
    expect(agg).toBeDefined();
    expect(agg!.avgPower).toBeGreaterThan(210);
    expect(agg!.avgPower).toBeLessThan(240);
  });

  it('falls back to sample mean instead of 0 W on sparse (>10s) battery-saver recordings', () => {
    const start = Date.parse('2026-12-15T08:00:00.000Z');
    const records = [0, 15, 30, 45, 60].map((s) => ({
      tMs: start + s * 1000,
      power: 225,
      heartRate: 152,
      speed: 8.3,
    }));

    const agg = service.computePowerSeriesAggregates(records as never);
    expect(agg).toBeDefined();
    expect(agg!.avgPower).toBeCloseTo(225, 1);
  });

  it('preserves primary sparse battery-saver power/HR/speed even when tail has brief <=10s coasting samples', () => {
    const start = Date.parse('2026-12-15T08:00:00.000Z');
    // 60 minutes (240 x 15s) riding at 225W / 155bpm / 9.0 m/s
    const sparseBody = Array.from({ length: 241 }, (_, idx) => ({
      tMs: start + idx * 15_000,
      power: 225,
      heartRate: 155,
      speed: 9.0,
    }));
    // Brief 3-second dense 1s coasting tail at 25W / 110bpm / 3.0 m/s
    const denseTail = [1, 2, 3].map((sec) => ({
      tMs: start + 3600_000 + sec * 1_000,
      power: 25,
      heartRate: 110,
      speed: 3.0,
    }));

    const agg = service.computePowerSeriesAggregates([
      ...sparseBody,
      ...denseTail,
    ] as never);
    expect(agg).toBeDefined();
    expect(agg!.avgPower).toBeGreaterThan(220);
    expect(agg!.avgPower).toBeLessThanOrEqual(225);
    expect(agg!.avgHeartRate).toBeGreaterThan(150);
    expect(agg!.avgSpeedMps).toBeGreaterThan(8.5);
  });
});
