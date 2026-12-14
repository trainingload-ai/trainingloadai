import { describe, expect, it } from '@jest/globals';
import { isCausalTimelineFitnessMetric } from '@/algorithm/causal-fitness-metric';
import {
  addCalendarDays,
  buildMonthlyBaselineNotificationCopy,
  buildMonthlyBaselineNotificationDedupeKey,
  buildMonthlyBaselineOriginId,
  computeMadFilteredMedian,
  ensureNonMidnightInstant,
  evaluateMonthlyBaselineMetric,
  isMonthlyBaselineDueForUser,
  resolveMonthlyBaselineWindow,
  type MonthlyBaselineSample,
} from '../monthly-health-baseline.algorithm';

function makeDailySamples(
  startDateKey: string,
  values: readonly number[],
): MonthlyBaselineSample[] {
  return values.map((value, index) => ({
    dateKey: addCalendarDays(startDateKey, index),
    value,
  }));
}

describe('monthly-health-baseline.algorithm', () => {
  describe('window & helpers', () => {
    it('computes the exact 30-day half-open local calendar window [localToday - 30d, localToday)', () => {
      const window = resolveMonthlyBaselineWindow('2026-05-01');
      expect(window).toEqual({
        cycleMonth: '2026-05',
        windowStartInclusive: '2026-04-01',
        windowEndInclusive: '2026-04-30',
        windowEndExclusive: '2026-05-01',
      });
    });

    it('shifts exact UTC midnight instants by 1 second so AUTO rows remain causal-timeline eligible', () => {
      const midnight = new Date('2026-05-01T00:00:00.000Z');
      const adjusted = ensureNonMidnightInstant(midnight);
      expect(adjusted.toISOString()).toBe('2026-05-01T00:00:01.000Z');
      expect(
        isCausalTimelineFitnessMetric({
          source: 'AUTO',
          recordedAt: adjusted,
        }),
      ).toBe(true);

      const nonMidnight = new Date('2026-05-01T03:15:00.000Z');
      expect(ensureNonMidnightInstant(nonMidnight)).toBe(nonMidnight);
    });
  });

  describe('MAD outlier-rejected median', () => {
    it('rejects single-night RHR spikes and converges cleanly', () => {
      const result = computeMadFilteredMedian(
        [49, 49, 50, 48, 49, 50, 49, 48, 49, 88],
        { epsilon: 1.0, multiplier: 2.5 },
      );
      expect(result).not.toBeNull();
      expect(result!.outlierCount).toBe(1);
      expect(result!.median).toBe(49);
    });

    it('rejects mis-step scale outliers while preserving normal daily weight drift', () => {
      const result = computeMadFilteredMedian(
        [67.1, 67.3, 67.2, 67.4, 98.5, 67.2],
        { epsilon: 0.2, multiplier: 2.5 },
      );
      expect(result).not.toBeNull();
      expect(result!.outlierCount).toBe(1);
      expect(result!.median).toBeCloseTo(67.2, 5);
    });

    it('protects against MAD=0 using minimum scale epsilon', () => {
      const result = computeMadFilteredMedian(
        [50, 50, 50, 50, 50, 50, 50, 51, 52, 50],
        { epsilon: 1.0, multiplier: 2.5 },
      );
      expect(result).not.toBeNull();
      expect(result!.mad).toBe(0);
      // With epsilon = 1.0, threshold = 2.5, so 51 and 52 are retained.
      expect(result!.outlierCount).toBe(0);
      expect(result!.median).toBe(50);
    });
  });

  describe('evaluateMonthlyBaselineMetric - RESTING_HR', () => {
    it('converges normally and rounds candidate to integer bpm', () => {
      const samples = makeDailySamples(
        '2026-04-05',
        [49, 50, 49, 48, 49, 50, 49, 49, 48, 49, 49, 50],
      );
      const result = evaluateMonthlyBaselineMetric({
        metric: 'RESTING_HR',
        localToday: '2026-05-01',
        samples,
        currentValue: 52,
        referenceMetrics: { maxHr: 188, lthr: 168 },
      });
      expect(result).toMatchObject({
        status: 'UPDATE',
        metric: 'RESTING_HR',
        cycleMonth: '2026-05',
        previousValue: 52,
        candidateValue: 49,
        sampleCount: 12,
        illnessExcludedCount: 0,
      });
    });

    it('ignores samples outside [localToday - 30d, localToday) and skips when < 10 valid days', () => {
      const samples: MonthlyBaselineSample[] = [
        { dateKey: '2026-03-31', value: 48 }, // 31 days before -> excluded
        ...makeDailySamples('2026-04-01', [48, 49, 48, 49, 48, 49, 48, 49, 48]), // 9 days
        { dateKey: '2026-05-01', value: 48 }, // localToday -> excluded
      ];
      const result = evaluateMonthlyBaselineMetric({
        metric: 'RESTING_HR',
        localToday: '2026-05-01',
        samples,
        currentValue: 52,
      });
      expect(result).toMatchObject({
        status: 'SKIPPED',
        reason: 'INSUFFICIENT_SAMPLES',
        sampleCount: 9,
      });
    });

    it('excludes SICK calendar days from RESTING_HR before MAD aggregation', () => {
      const samples = makeDailySamples('2026-04-01', [
        49,
        49,
        48,
        49,
        49,
        48,
        49,
        49,
        48,
        49, // 10 healthy days -> 49
        74,
        76,
        78, // 3 sick days
      ]);
      const sickDateKeys = new Set(['2026-04-11', '2026-04-12', '2026-04-13']);
      const result = evaluateMonthlyBaselineMetric({
        metric: 'RESTING_HR',
        localToday: '2026-05-01',
        samples,
        sickDateKeys,
        currentValue: 52,
      });
      expect(result).toMatchObject({
        status: 'UPDATE',
        candidateValue: 49,
        sampleCount: 10,
        illnessExcludedCount: 3,
      });
    });

    it('skips RESTING_HR with INSUFFICIENT_SAMPLES if sick-day removal drops count below 10', () => {
      const samples = makeDailySamples(
        '2026-04-01',
        [49, 49, 48, 49, 49, 48, 49, 49, 48, 72, 74],
      );
      const sickDateKeys = new Set(['2026-04-10', '2026-04-11']);
      const result = evaluateMonthlyBaselineMetric({
        metric: 'RESTING_HR',
        localToday: '2026-05-01',
        samples,
        sickDateKeys,
        currentValue: 52,
      });
      expect(result).toMatchObject({
        status: 'SKIPPED',
        reason: 'INSUFFICIENT_SAMPLES',
        sampleCount: 9,
        illnessExcludedCount: 2,
      });
    });

    it('enforces deadband: 1 bpm skips, 2 bpm updates', () => {
      const samples51 = makeDailySamples('2026-04-01', Array(12).fill(51));
      expect(
        evaluateMonthlyBaselineMetric({
          metric: 'RESTING_HR',
          localToday: '2026-05-01',
          samples: samples51,
          currentValue: 52,
        }),
      ).toMatchObject({
        status: 'SKIPPED',
        reason: 'WITHIN_DEADBAND',
        candidateValue: 51,
      });

      const samples50 = makeDailySamples('2026-04-01', Array(12).fill(50));
      expect(
        evaluateMonthlyBaselineMetric({
          metric: 'RESTING_HR',
          localToday: '2026-05-01',
          samples: samples50,
          currentValue: 52,
        }),
      ).toMatchObject({
        status: 'UPDATE',
        candidateValue: 50,
      });
    });

    it('enforces physiological bounds [30, 100] bpm', () => {
      expect(
        evaluateMonthlyBaselineMetric({
          metric: 'RESTING_HR',
          localToday: '2026-05-01',
          samples: makeDailySamples('2026-04-01', Array(10).fill(29)),
          currentValue: 45,
        }),
      ).toMatchObject({
        status: 'SKIPPED',
        reason: 'OUTSIDE_PHYSIOLOGICAL_RANGE',
      });

      expect(
        evaluateMonthlyBaselineMetric({
          metric: 'RESTING_HR',
          localToday: '2026-05-01',
          samples: makeDailySamples('2026-04-01', Array(10).fill(101)),
          currentValue: 55,
        }),
      ).toMatchObject({
        status: 'SKIPPED',
        reason: 'OUTSIDE_PHYSIOLOGICAL_RANGE',
      });
    });

    it('enforces MAX_HR gap and existing fitness-metric-validator rules', () => {
      // candidate 95 vs maxHr 120 -> violates candidate <= maxHr - 30 (and maxHr - 40)
      expect(
        evaluateMonthlyBaselineMetric({
          metric: 'RESTING_HR',
          localToday: '2026-05-01',
          samples: makeDailySamples('2026-04-01', Array(10).fill(95)),
          currentValue: 55,
          referenceMetrics: { maxHr: 120 },
        }),
      ).toMatchObject({
        status: 'SKIPPED',
        reason: 'CONFLICTS_WITH_REFERENCE_METRIC',
      });

      // candidate 85 vs maxHr 120 -> satisfies -30, but rejected by fitness-metric-validator (-40)
      expect(
        evaluateMonthlyBaselineMetric({
          metric: 'RESTING_HR',
          localToday: '2026-05-01',
          samples: makeDailySamples('2026-04-01', Array(10).fill(85)),
          currentValue: 55,
          referenceMetrics: { maxHr: 120 },
        }),
      ).toMatchObject({
        status: 'SKIPPED',
        reason: 'CONFLICTS_WITH_REFERENCE_METRIC',
        validationReason: 'resting_hr_too_close_to_max_hr',
      });
    });
  });

  describe('evaluateMonthlyBaselineMetric - WEIGHT', () => {
    it('requires at least 4 valid calendar days, ignores sick markers, and rounds to 1 decimal', () => {
      expect(
        evaluateMonthlyBaselineMetric({
          metric: 'WEIGHT',
          localToday: '2026-05-01',
          samples: makeDailySamples('2026-04-10', [67.2, 67.3, 67.1]),
          currentValue: 68.5,
        }),
      ).toMatchObject({
        status: 'SKIPPED',
        reason: 'INSUFFICIENT_SAMPLES',
        sampleCount: 3,
      });

      const result = evaluateMonthlyBaselineMetric({
        metric: 'WEIGHT',
        localToday: '2026-05-01',
        samples: makeDailySamples('2026-04-10', [67.24, 67.26, 67.18, 67.22]),
        sickDateKeys: new Set(['2026-04-10', '2026-04-11']),
        currentValue: 68.5,
      });
      expect(result).toMatchObject({
        status: 'UPDATE',
        metric: 'WEIGHT',
        candidateValue: 67.2,
        sampleCount: 4,
        illnessExcludedCount: 0,
      });
    });

    it('enforces deadband: 0.3 kg skips, 0.5 kg updates', () => {
      expect(
        evaluateMonthlyBaselineMetric({
          metric: 'WEIGHT',
          localToday: '2026-05-01',
          samples: makeDailySamples('2026-04-10', [68.2, 68.2, 68.2, 68.2]),
          currentValue: 68.5,
        }),
      ).toMatchObject({
        status: 'SKIPPED',
        reason: 'WITHIN_DEADBAND',
        candidateValue: 68.2,
      });

      expect(
        evaluateMonthlyBaselineMetric({
          metric: 'WEIGHT',
          localToday: '2026-05-01',
          samples: makeDailySamples('2026-04-10', [68.0, 68.0, 68.0, 68.0]),
          currentValue: 68.5,
        }),
      ).toMatchObject({
        status: 'UPDATE',
        candidateValue: 68.0,
      });
    });

    it('blocks anomalous single-month deltas > 10% (e.g. lb/kg confusion or scale contamination)', () => {
      const result = evaluateMonthlyBaselineMetric({
        metric: 'WEIGHT',
        localToday: '2026-05-01',
        samples: makeDailySamples('2026-04-10', [150.2, 150.4, 150.0, 150.1]),
        currentValue: 68.0,
      });
      expect(result).toMatchObject({
        status: 'SKIPPED',
        reason: 'ANOMALOUS_DELTA',
      });
    });

    it('enforces physiological bounds [30, 250] kg', () => {
      expect(
        evaluateMonthlyBaselineMetric({
          metric: 'WEIGHT',
          localToday: '2026-05-01',
          samples: makeDailySamples('2026-04-10', [29.5, 29.5, 29.5, 29.5]),
          currentValue: null,
        }),
      ).toMatchObject({
        status: 'SKIPPED',
        reason: 'OUTSIDE_PHYSIOLOGICAL_RANGE',
      });

      expect(
        evaluateMonthlyBaselineMetric({
          metric: 'WEIGHT',
          localToday: '2026-05-01',
          samples: makeDailySamples('2026-04-10', [250.5, 250.5, 250.5, 250.5]),
          currentValue: null,
        }),
      ).toMatchObject({
        status: 'SKIPPED',
        reason: 'OUTSIDE_PHYSIOLOGICAL_RANGE',
      });
    });
  });

  describe('cooldown & monthly idempotency', () => {
    const validWeightSamples = makeDailySamples(
      '2026-04-10',
      [67.0, 67.1, 67.0, 67.2],
    );

    it('skips with MANUAL_COOLDOWN when latest USER_MANUAL record is < 30 days old', () => {
      expect(
        evaluateMonthlyBaselineMetric({
          metric: 'WEIGHT',
          localToday: '2026-05-01',
          samples: validWeightSamples,
          currentValue: 68.5,
          lastManualDates: ['2026-04-02'], // 29 days ago
        }),
      ).toMatchObject({
        status: 'SKIPPED',
        reason: 'MANUAL_COOLDOWN',
      });

      // Exactly 30 days ago is allowed.
      expect(
        evaluateMonthlyBaselineMetric({
          metric: 'WEIGHT',
          localToday: '2026-05-01',
          samples: validWeightSamples,
          currentValue: 68.5,
          lastManualDates: ['2026-04-01'],
        }),
      ).toMatchObject({
        status: 'UPDATE',
        candidateValue: 67.1,
      });
    });

    it('skips with RECENTLY_CALIBRATED when calibrated in same cycle or < 30 days ago', () => {
      expect(
        evaluateMonthlyBaselineMetric({
          metric: 'WEIGHT',
          localToday: '2026-05-01',
          samples: validWeightSamples,
          currentValue: 68.5,
          lastAutoCalibration: {
            localDate: '2026-05-01',
            originExternalId: buildMonthlyBaselineOriginId('2026-05', 'WEIGHT'),
          },
        }),
      ).toMatchObject({
        status: 'SKIPPED',
        reason: 'RECENTLY_CALIBRATED',
      });

      // Feb 1 -> Mar 1 is only 28 days (< 30) -> skip until Mar 3.
      expect(
        evaluateMonthlyBaselineMetric({
          metric: 'WEIGHT',
          localToday: '2026-03-01',
          samples: makeDailySamples('2026-02-10', [67.0, 67.1, 67.0, 67.2]),
          currentValue: 68.5,
          lastAutoCalibration: {
            localDate: '2026-02-01',
            originExternalId: buildMonthlyBaselineOriginId('2026-02', 'WEIGHT'),
          },
        }),
      ).toMatchObject({
        status: 'SKIPPED',
        reason: 'RECENTLY_CALIBRATED',
      });

      // Feb 1 -> Mar 3 is exactly 30 days in a new month -> allowed.
      expect(
        evaluateMonthlyBaselineMetric({
          metric: 'WEIGHT',
          localToday: '2026-03-03',
          samples: makeDailySamples('2026-02-10', [67.0, 67.1, 67.0, 67.2]),
          currentValue: 68.5,
          lastAutoCalibration: {
            localDate: '2026-02-01',
            originExternalId: buildMonthlyBaselineOriginId('2026-02', 'WEIGHT'),
          },
        }),
      ).toMatchObject({
        status: 'UPDATE',
        candidateValue: 67.1,
      });
    });
  });

  describe('scheduler due gate & localized notification copy', () => {
    it('evaluates scheduler due eligibility cleanly', () => {
      expect(
        isMonthlyBaselineDueForUser({
          localDate: '2026-05-01',
          localHour: 2,
          targetLocalHour: 3,
        }),
      ).toBe(false);

      expect(
        isMonthlyBaselineDueForUser({
          localDate: '2026-05-01',
          localHour: 3,
          targetLocalHour: 3,
        }),
      ).toBe(true);

      expect(
        isMonthlyBaselineDueForUser({
          localDate: '2026-05-15',
          localHour: 3,
          targetLocalHour: 3,
          lastCalibratedLocalDates: [],
        }),
      ).toBe(false);

      expect(
        isMonthlyBaselineDueForUser({
          localDate: '2026-03-03',
          localHour: 3,
          targetLocalHour: 3,
          lastCalibratedLocalDates: ['2026-02-01'],
        }),
      ).toBe(true);
    });

    it('formats merged and single-metric notifications across locales and unit systems', () => {
      const zhMerged = buildMonthlyBaselineNotificationCopy({
        locale: 'zh',
        unitSystem: 'METRIC',
        changes: [
          { metric: 'RESTING_HR', previousValue: 52, nextValue: 49 },
          { metric: 'WEIGHT', previousValue: 68.5, nextValue: 67.2 },
        ],
      });
      expect(zhMerged.title).toBe('月度基准已自动更新');
      expect(zhMerged.bodyMarkdown).toContain('静息心率 52 → 49 bpm');
      expect(zhMerged.bodyMarkdown).toContain('体重 68.5 → 67.2 kg');

      const enImperial = buildMonthlyBaselineNotificationCopy({
        locale: 'en',
        unitSystem: 'IMPERIAL',
        changes: [{ metric: 'WEIGHT', previousValue: 70, nextValue: 68 }],
      });
      expect(enImperial.title).toBe('Monthly baseline updated');
      expect(enImperial.bodyMarkdown).toContain('154.3 → 149.9 lb');
      expect(enImperial.bodyMarkdown).not.toContain('Resting HR');

      for (const locale of [
        'en',
        'zh',
        'zh-hant',
        'ja',
        'ko',
        'es',
        'fr',
        'de',
        'pt-BR',
        'it',
      ]) {
        const copy = buildMonthlyBaselineNotificationCopy({
          locale,
          changes: [
            { metric: 'RESTING_HR', previousValue: null, nextValue: 48 },
          ],
        });
        expect(copy.title.trim().length).toBeGreaterThan(0);
        expect(copy.bodyMarkdown).toContain('48 bpm');
        expect(copy.bodyMarkdown).not.toContain('{');
      }

      expect(
        buildMonthlyBaselineNotificationDedupeKey('2026-05', [
          'WEIGHT',
          'RESTING_HR',
        ]),
      ).toBe('monthly-health-baseline:2026-05:RESTING_HR+WEIGHT');
    });
  });
});
