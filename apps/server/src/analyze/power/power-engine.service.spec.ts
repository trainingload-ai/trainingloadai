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
});
