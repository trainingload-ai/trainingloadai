import { describe, expect, it } from '@jest/globals';

import { selectEffectiveFitnessMetric } from '../fitness-metric-selection';

type MetricFixture = {
  recordedAt: Date;
  source: string;
  sport: string;
  type: string;
  value: number;
};

const metric = (overrides: Partial<MetricFixture> = {}) => ({
  recordedAt: new Date('2026-01-01T00:00:00.000Z'),
  source: 'AUTO',
  sport: 'RUN',
  type: 'CS',
  value: 3,
  ...overrides,
});

describe('selectEffectiveFitnessMetric', () => {
  it('selects the newest value regardless of manual or auto source', () => {
    const selected = selectEffectiveFitnessMetric(
      [
        metric({
          recordedAt: new Date('2026-01-02T00:00:00.000Z'),
          source: 'MANUAL',
          value: 1.866,
        }),
        metric({
          recordedAt: new Date('2026-01-01T00:00:00.000Z'),
          source: 'AUTO',
          value: 3,
        }),
      ],
      'CS',
      'RUN',
    );

    expect(selected?.source).toBe('MANUAL');
    expect(selected?.value).toBe(1.866);
  });

  it('allows a newer automatic estimate to supersede an older manual value', () => {
    const selected = selectEffectiveFitnessMetric(
      [
        metric({ source: 'MANUAL' }),
        metric({
          recordedAt: new Date('2026-01-03T00:00:00.000Z'),
          source: 'AUTO',
        }),
      ],
      'CS',
      'RUN',
    );

    expect(selected?.source).toBe('AUTO');
  });

  it('prefers manual input only when timestamps are identical', () => {
    const selected = selectEffectiveFitnessMetric(
      [metric({ source: 'AUTO' }), metric({ source: 'MANUAL' })],
      'CS',
      'RUN',
    );

    expect(selected?.source).toBe('MANUAL');
  });

  it('keeps sport-specific metrics ahead of legacy UNKNOWN values', () => {
    const selected = selectEffectiveFitnessMetric(
      [
        metric({ source: 'MANUAL', sport: 'RUN' }),
        metric({
          recordedAt: new Date('2026-02-01T00:00:00.000Z'),
          source: 'AUTO',
          sport: 'UNKNOWN',
        }),
      ],
      'CS',
      'RUN',
    );

    expect(selected?.sport).toBe('RUN');
  });

  it('ignores an invalid walking-speed AUTO CS for RUN', () => {
    const selected = selectEffectiveFitnessMetric(
      [
        metric({
          recordedAt: new Date('2026-08-12T00:00:00.000Z'),
          source: 'AUTO',
          value: 1,
        }),
        metric({
          recordedAt: new Date('2026-08-01T00:00:00.000Z'),
          source: 'MANUAL',
          value: 3.2,
        }),
      ],
      'CS',
      'RUN',
    );

    expect(selected?.source).toBe('MANUAL');
    expect(selected?.value).toBe(3.2);
  });

  it('keeps a deliberately entered slow manual RUN CS', () => {
    const selected = selectEffectiveFitnessMetric(
      [metric({ source: 'MANUAL', value: 1.5 })],
      'CS',
      'RUN',
    );

    expect(selected?.value).toBe(1.5);
  });

  it('prevents legacy RUN VO2_MAX rows from shadowing UNKNOWN manual VO2_MAX records', () => {
    const selected = selectEffectiveFitnessMetric(
      [
        metric({
          type: 'VO2_MAX',
          sport: 'RUN',
          source: 'AUTO',
          recordedAt: new Date('2025-12-01T00:00:00.000Z'),
          value: 21.85,
        }),
        metric({
          type: 'VO2_MAX',
          sport: 'UNKNOWN',
          source: 'MANUAL',
          recordedAt: new Date('2026-12-18T00:00:00.000Z'),
          value: 36,
        }),
      ],
      'VO2_MAX',
      'RUN',
    );

    expect(selected?.sport).toBe('UNKNOWN');
    expect(selected?.source).toBe('MANUAL');
    expect(selected?.value).toBe(36);
  });

  it('prevents pre-authored historical AUTO rows from overwriting a 1970-01-01 MANUAL baseline', () => {
    const selected = selectEffectiveFitnessMetric(
      [
        {
          type: 'MAX_HR',
          sport: 'UNKNOWN',
          source: 'MANUAL',
          recordedAt: new Date('1970-01-01T00:00:00.000Z'),
          createdAt: new Date('2026-12-23T20:11:11.000Z'),
          value: 175,
        },
        {
          type: 'MAX_HR',
          sport: 'UNKNOWN',
          source: 'AUTO',
          recordedAt: new Date('2014-03-01T08:00:00.000Z'),
          value: 195,
        },
      ],
      'MAX_HR',
      'RUN',
    );

    expect(selected?.source).toBe('MANUAL');
    expect(selected?.value).toBe(175);
  });

  it('still allows a newer AUTO observation recorded AFTER a 1970-01-01 MANUAL baseline was authored', () => {
    const selected = selectEffectiveFitnessMetric(
      [
        {
          type: 'MAX_HR',
          sport: 'UNKNOWN',
          source: 'MANUAL',
          recordedAt: new Date('1970-01-01T00:00:00.000Z'),
          createdAt: new Date('2026-12-23T20:11:11.000Z'),
          value: 175,
        },
        {
          type: 'MAX_HR',
          sport: 'UNKNOWN',
          source: 'AUTO',
          recordedAt: new Date('2026-12-28T08:00:00.000Z'),
          value: 182,
        },
      ],
      'MAX_HR',
      'RUN',
    );

    expect(selected?.source).toBe('AUTO');
    expect(selected?.value).toBe(182);
  });

  it('keeps an exact-timestamp same-day MANUAL entry ahead of an earlier same-day AUTO entry and aligns with post-manual AUTO breakthroughs (CI-23-2)', () => {
    const manualWins = selectEffectiveFitnessMetric(
      [
        {
          type: 'FTP',
          sport: 'CYCLING',
          source: 'AUTO',
          recordedAt: new Date('2026-12-27T10:15:30.000Z'),
          value: 269,
        },
        {
          type: 'FTP',
          sport: 'CYCLING',
          source: 'MANUAL',
          recordedAt: new Date('2026-12-27T10:15:30.500Z'),
          value: 282,
        },
      ],
      'FTP',
      'CYCLING',
    );
    expect(manualWins?.source).toBe('MANUAL');
    expect(manualWins?.value).toBe(282);

    const legacySameDayMidnightManualWins = selectEffectiveFitnessMetric(
      [
        {
          type: 'FTP',
          sport: 'CYCLING',
          source: 'AUTO',
          recordedAt: new Date('2026-12-27T08:00:00.000Z'),
          value: 269,
        },
        {
          type: 'FTP',
          sport: 'CYCLING',
          source: 'MANUAL',
          recordedAt: new Date('2026-12-27T00:00:00.000Z'),
          createdAt: new Date('2026-12-27T10:15:30.000Z'),
          value: 282,
        },
      ],
      'FTP',
      'CYCLING',
    );
    expect(legacySameDayMidnightManualWins?.source).toBe('MANUAL');
    expect(legacySameDayMidnightManualWins?.value).toBe(282);
  });
});
