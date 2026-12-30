import {
  formatZoneIntensity,
  intensityThresholds,
  summarizeZoneIntensity,
} from '@shared/zone-intensity';

describe('personal time in intensity bands', () => {
  it('uses individual boundaries and per-activity averages for crossing bins, independent of names and order', () => {
    const rows = [
      { order: 4, min: 120, max: 155, avg: 145, duration: 10 },
      { order: 1, min: 155, max: 165, duration: 20 },
      { order: 1, min: 165, max: 190, avg: 170, duration: 30 },
    ];
    const basis = intensityThresholds('HEART_RATE', 'RUN', {
      AET_HR: 150,
      LTHR: 170,
    });
    expect(summarizeZoneIntensity(rows, () => basis)).toEqual({
      low: 10,
      mid: 20,
      high: 30,
      basis: {
        metric: 'HEART_RATE',
        sport: 'RUN',
        method: 'AeT / LTHR',
        lower: 150,
        upper: 170,
      },
    });
    expect(
      summarizeZoneIntensity(rows, () =>
        intensityThresholds('HEART_RATE', 'CYCLING', {
          AET_HR: 140,
          LTHR: 165,
        }),
      ),
    ).toMatchObject({ low: 0, mid: 30, high: 30 });
  });
});

describe('metric-specific cutoffs', () => {
  it('uses sport-specific power proxies without treating run and bike watts as interchangeable', () => {
    const ftp = { FTP: 250, CP: 285 };
    const row = [{ avg: 208, duration: 300 }];
    expect(
      summarizeZoneIntensity(row, () =>
        intensityThresholds('POWER', 'CYCLING', ftp),
      ),
    ).toMatchObject({
      mid: 300,
      basis: { method: 'FTP', lower: 190, upper: 250 },
    });
    expect(
      summarizeZoneIntensity(row, () =>
        intensityThresholds('POWER', 'RUN', ftp),
      ),
    ).toMatchObject({ low: 300 });
    expect(intensityThresholds('POWER', 'CYCLING', { CP: 200 })).toMatchObject({
      method: 'CP',
      lower: 152,
    });
    expect(intensityThresholds('POWER', 'SWIM', ftp)).toBeNull();
  });

  it('compares running pace and swimming CSS in speed space, including exact thresholds', () => {
    const thresholds = intensityThresholds('PACE', 'RUN', {
      AET_PACE: 320,
      TP: 4,
    });
    expect(
      summarizeZoneIntensity(
        [
          { min: 0.32, max: 0.4, avg: 0.35, duration: 90 },
          { avg: 0.32, duration: 30 },
          { min: 0.2, max: 0.25, duration: 60 },
        ],
        () => thresholds,
      ),
    ).toMatchObject({ low: 90, mid: 30, high: 60 });
    expect(
      intensityThresholds('PACE', 'SWIM', { CS: 1.25, TP: 1.4, AET_PACE: 320 }),
    ).toMatchObject({ method: 'CSS', upper: 1.25 });
    expect(intensityThresholds('PACE', 'CYCLING', { TP: 4 })).toBeNull();
  });

  it('uses HR proxies only if needed and fails closed on invalid, partial or contradictory data', () => {
    expect(
      intensityThresholds('HEART_RATE', 'RUN', { MAX_HR: 190 }),
    ).toMatchObject({ method: 'MHR', lower: 133, upper: 152 });
    expect(
      intensityThresholds('HEART_RATE', 'RUN', { AET_HR: 175, LTHR: 170 }),
    ).toBeNull();
    expect(intensityThresholds('HEART_RATE', 'RUN', {})).toBeNull();
    const basis = intensityThresholds('HEART_RATE', 'RUN', { LTHR: 170 });
    for (const invalid of [
      { min: 130, max: 190, duration: 30 },
      { duration: NaN },
      { duration: -1 },
      { avg: 0, duration: 10 },
    ]) {
      expect(
        summarizeZoneIntensity(
          [{ avg: 130, duration: 20 }, invalid],
          () => basis,
        ),
      ).toBeUndefined();
    }
  });
});

it('keeps displayed shares at 100% and rejects a partial or invalid breakdown', () => {
  const report = { low: 1, mid: 1, high: 1, basis: null };
  const view = formatZoneIntensity(report, 3);
  expect(view?.bands.map((band) => band.percent)).toEqual([34, 33, 33]);
  expect(view?.bands[0].width).toBeCloseTo(100 / 3);
  expect(formatZoneIntensity(report, 5)).toBeNull();
  expect(formatZoneIntensity(undefined, 3)).toBeNull();
  expect(formatZoneIntensity({ ...report, high: -1 }, 1)).toBeNull();
  expect(
    formatZoneIntensity(
      { ...report, basis: intensityThresholds('PACE', 'SWIM', { CS: 1.25 }) },
      3,
    )?.basis,
  ).toBe('CSS · 1:32 / 1:20 /100m');
});

it('uses HR reserve when available, independent of the presentation zone scheme', () => {
  expect(
    intensityThresholds('HEART_RATE', 'RUN', { MAX_HR: 190, RESTING_HR: 60 }),
  ).toMatchObject({ method: 'HRR', lower: 151, upper: 164 });
});

it('handles coasting at zero watts and a pace exactly at the upper threshold', () => {
  const power = intensityThresholds('POWER', 'CYCLING', { FTP: 250 });
  const pace = intensityThresholds('PACE', 'RUN', { TP: 1000 / 270 });
  expect(
    summarizeZoneIntensity(
      [{ min: 0, max: 210, avg: 0, duration: 10 }],
      () => power,
    ),
  ).toMatchObject({ low: 10 });
  expect(
    summarizeZoneIntensity(
      [{ min: 0.25, max: 0.3, avg: 0.27, duration: 10 }],
      () => pace,
    ),
  ).toMatchObject({ high: 10 });
});
