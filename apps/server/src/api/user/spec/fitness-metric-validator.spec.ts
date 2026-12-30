import { describe, expect, it } from '@jest/globals';
import { MetricSource, SportType, UserFitnessMetricType } from '@prisma/client';
import { validateFitnessMetricCandidate } from '../fitness-metric-validator';

describe('validateFitnessMetricCandidate', () => {
  it('rejects impossible CP before it can become an effective threshold', () => {
    expect(
      validateFitnessMetricCandidate({
        type: UserFitnessMetricType.CP,
        value: 9,
        sport: SportType.CYCLING,
      }),
    ).toEqual({
      valid: false,
      reason: 'outside_intrinsic_range:30-2000',
    });
  });

  it('rejects a walking average mislabeled as LTHR', () => {
    expect(
      validateFitnessMetricCandidate(
        {
          type: UserFitnessMetricType.LTHR,
          value: 114,
          sport: SportType.RUN,
        },
        {
          [UserFitnessMetricType.MAX_HR]: 202,
          [UserFitnessMetricType.RESTING_HR]: 60,
        },
      ),
    ).toEqual({
      valid: false,
      reason: 'lthr_not_consistent_with_max_hr',
    });
  });

  it('accepts a physiologically consistent heart-rate threshold', () => {
    expect(
      validateFitnessMetricCandidate(
        {
          type: UserFitnessMetricType.LTHR,
          value: 174,
          sport: SportType.RUN,
        },
        {
          [UserFitnessMetricType.MAX_HR]: 202,
          [UserFitnessMetricType.RESTING_HR]: 60,
        },
      ),
    ).toEqual({ valid: true });
  });

  it('requires a MaxHR reference for automatic LTHR estimation', () => {
    expect(
      validateFitnessMetricCandidate(
        {
          type: UserFitnessMetricType.LTHR,
          value: 170,
          sport: SportType.RUN,
        },
        { [UserFitnessMetricType.RESTING_HR]: 50 },
        { requireReferenceMetrics: true },
      ),
    ).toEqual({ valid: false, reason: 'max_hr_required_for_lthr' });
  });

  it('keeps FTP and CP mutually consistent', () => {
    expect(
      validateFitnessMetricCandidate(
        {
          type: UserFitnessMetricType.FTP,
          value: 80,
          sport: SportType.CYCLING,
        },
        { [UserFitnessMetricType.CP]: 250 },
      ),
    ).toEqual({
      valid: false,
      reason: 'ftp_not_consistent_with_cp',
    });
  });

  it('accepts a deliberately entered slow manual RUN CS', () => {
    expect(
      validateFitnessMetricCandidate({
        type: UserFitnessMetricType.CS,
        value: 1.5,
        sport: SportType.RUN,
        source: 'MANUAL',
      }),
    ).toEqual({ valid: true });
  });

  it('rejects the same slow RUN CS when it comes from AUTO estimation', () => {
    expect(
      validateFitnessMetricCandidate({
        type: UserFitnessMetricType.CS,
        value: 1.5,
        sport: SportType.RUN,
        source: 'AUTO',
      }),
    ).toEqual({
      valid: false,
      reason: 'auto_running_cs_below_minimum:1.8',
    });
  });

  it('rejects optical-ceiling AUTO/ESTIMATED MAX_HR above 210 while preserving explicit MANUAL up to 240', () => {
    expect(
      validateFitnessMetricCandidate({
        type: UserFitnessMetricType.MAX_HR,
        value: 211,
        sport: SportType.UNKNOWN,
        source: MetricSource.AUTO,
      }),
    ).toEqual({
      valid: false,
      reason: 'auto_max_hr_above_maximum:210',
    });
    expect(
      validateFitnessMetricCandidate({
        type: UserFitnessMetricType.MAX_HR,
        value: 240,
        sport: SportType.UNKNOWN,
        source: MetricSource.ESTIMATED,
      }),
    ).toEqual({
      valid: false,
      reason: 'auto_max_hr_above_maximum:210',
    });
    expect(
      validateFitnessMetricCandidate({
        type: UserFitnessMetricType.MAX_HR,
        value: 240,
        sport: SportType.UNKNOWN,
        source: MetricSource.MANUAL,
      }),
    ).toEqual({ valid: true });
  });

  describe.each([
    MetricSource.MANUAL,
    MetricSource.AUTO,
    MetricSource.ESTIMATED,
  ])('%s pace metrics', (source) => {
    it.each([
      {
        type: UserFitnessMetricType.TP,
        value: 3.3,
        reference: UserFitnessMetricType.CS,
        referenceValue: 3,
      },
      {
        type: UserFitnessMetricType.TP,
        value: 2,
        reference: UserFitnessMetricType.CS,
        referenceValue: 3.5,
      },
      {
        type: UserFitnessMetricType.CS,
        value: 3,
        reference: UserFitnessMetricType.TP,
        referenceValue: 3.3,
      },
      {
        type: UserFitnessMetricType.CS,
        value: 4,
        reference: UserFitnessMetricType.TP,
        referenceValue: 2,
      },
    ])(
      'accepts $type=$value independently of $reference=$referenceValue',
      ({ type, value, reference, referenceValue }) => {
        expect(
          validateFitnessMetricCandidate(
            { type, value, sport: SportType.RUN, source },
            { [reference]: referenceValue },
            { requireReferenceMetrics: true },
          ),
        ).toEqual({ valid: true });
      },
    );
  });

  it.each([UserFitnessMetricType.TP, UserFitnessMetricType.CS])(
    'still rejects a non-finite %s',
    (type) => {
      expect(
        validateFitnessMetricCandidate({
          type,
          value: Number.NaN,
          sport: SportType.RUN,
        }),
      ).toEqual({
        valid: false,
        reason: 'value_not_finite',
      });
    },
  );

  it.each([UserFitnessMetricType.TP, UserFitnessMetricType.CS])(
    'still rejects an out-of-range %s',
    (type) => {
      expect(
        validateFitnessMetricCandidate({
          type,
          value: 13,
          sport: SportType.RUN,
        }),
      ).toEqual({
        valid: false,
        reason: 'outside_intrinsic_range:0.3-12',
      });
    },
  );

  describe('sport-specific CS D-prime (value2) bounds', () => {
    it('enforces RUN D-prime in [10, 450]m', () => {
      expect(
        validateFitnessMetricCandidate({
          type: UserFitnessMetricType.CS,
          value: 3.8,
          value2: 10,
          sport: SportType.RUN,
        }),
      ).toEqual({ valid: true });
      expect(
        validateFitnessMetricCandidate({
          type: UserFitnessMetricType.CS,
          value: 3.8,
          value2: 450,
          sport: SportType.RUN,
        }),
      ).toEqual({ valid: true });
      expect(
        validateFitnessMetricCandidate({
          type: UserFitnessMetricType.CS,
          value: 3.8,
          value2: 9,
          sport: SportType.RUN,
        }),
      ).toEqual({
        valid: false,
        reason: 'value2_outside_intrinsic_range:10-450',
      });
      expect(
        validateFitnessMetricCandidate({
          type: UserFitnessMetricType.CS,
          value: 3.8,
          value2: 909,
          sport: SportType.RUN,
        }),
      ).toEqual({
        valid: false,
        reason: 'value2_outside_intrinsic_range:10-450',
      });
    });

    it('enforces SWIM D-prime in [0, 150]m', () => {
      expect(
        validateFitnessMetricCandidate({
          type: UserFitnessMetricType.CS,
          value: 1.35,
          value2: 0,
          sport: SportType.SWIM,
        }),
      ).toEqual({ valid: true });
      expect(
        validateFitnessMetricCandidate({
          type: UserFitnessMetricType.CS,
          value: 1.35,
          value2: 22,
          sport: SportType.SWIM,
        }),
      ).toEqual({ valid: true });
      expect(
        validateFitnessMetricCandidate({
          type: UserFitnessMetricType.CS,
          value: 1.35,
          value2: 150,
          sport: SportType.SWIM,
        }),
      ).toEqual({ valid: true });
      expect(
        validateFitnessMetricCandidate({
          type: UserFitnessMetricType.CS,
          value: 1.35,
          value2: 151,
          sport: SportType.SWIM,
        }),
      ).toEqual({
        valid: false,
        reason: 'value2_outside_intrinsic_range:0-150',
      });
    });

    it('keeps CYCLING D-prime in [10, 2000]m', () => {
      expect(
        validateFitnessMetricCandidate({
          type: UserFitnessMetricType.CS,
          value: 10.2,
          value2: 1200,
          sport: SportType.CYCLING,
        }),
      ).toEqual({ valid: true });
      expect(
        validateFitnessMetricCandidate({
          type: UserFitnessMetricType.CS,
          value: 10.2,
          value2: 2001,
          sport: SportType.CYCLING,
        }),
      ).toEqual({
        valid: false,
        reason: 'value2_outside_intrinsic_range:10-2000',
      });
    });
  });
});
