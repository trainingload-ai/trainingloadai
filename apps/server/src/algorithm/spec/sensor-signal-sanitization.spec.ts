import { describe, expect, it } from '@jest/globals';
import {
  normalizeRecordedCadenceSample,
  normalizeSummaryCadence,
  sanitizeActivityRecordDistances,
  sanitizeActivityRecordPowers,
  sanitizeCanonicalActivityRecords,
  sanitizeHeartRateSeries,
} from '../sensor-signal-sanitization';

const BASE_MS = Date.parse('2026-10-01T08:00:00.000Z');

function atSecond(sec: number) {
  return {
    tMs: BASE_MS + sec * 1_000,
    time: new Date(BASE_MS + sec * 1_000).toISOString(),
  };
}

describe('sanitizeHeartRateSeries', () => {
  it('blanks FIT sentinel 255 bpm and out-of-range readings (< 30 or > 240)', () => {
    const records = [
      { ...atSecond(0), heartRate: 140 },
      { ...atSecond(1), heartRate: 255 },
      { ...atSecond(2), heartRate: 241 },
      { ...atSecond(3), heartRate: 29 },
      { ...atSecond(4), heartRate: 0 },
      { ...atSecond(5), heartRate: 142 },
    ];

    const cleaned = sanitizeHeartRateSeries(records);
    expect(cleaned.map((r) => r.heartRate)).toEqual([
      140,
      undefined,
      undefined,
      undefined,
      undefined,
      142,
    ]);
    expect(sanitizeHeartRateSeries(cleaned)).toEqual(cleaned);
  });

  it('suppresses isolated 1s and 2s optical spikes and cliff drops while preserving neighbors', () => {
    const oneSecSpike = [
      { ...atSecond(0), heartRate: 145 },
      { ...atSecond(1), heartRate: 145 },
      { ...atSecond(2), heartRate: 232 },
      { ...atSecond(3), heartRate: 146 },
      { ...atSecond(4), heartRate: 146 },
    ];
    const cleanedOne = sanitizeHeartRateSeries(oneSecSpike);
    expect(cleanedOne.map((r) => r.heartRate)).toEqual([
      145,
      145,
      undefined,
      146,
      146,
    ]);
    expect(sanitizeHeartRateSeries(cleanedOne)).toEqual(cleanedOne);

    const twoSecSpike = [
      { ...atSecond(0), heartRate: 145 },
      { ...atSecond(1), heartRate: 146 },
      { ...atSecond(2), heartRate: 228 },
      { ...atSecond(3), heartRate: 232 },
      { ...atSecond(4), heartRate: 147 },
      { ...atSecond(5), heartRate: 146 },
    ];
    const cleanedTwo = sanitizeHeartRateSeries(twoSecSpike);
    expect(cleanedTwo.map((r) => r.heartRate)).toEqual([
      145,
      146,
      undefined,
      undefined,
      147,
      146,
    ]);
    expect(sanitizeHeartRateSeries(cleanedTwo)).toEqual(cleanedTwo);

    const cliffDrop = [
      { ...atSecond(0), heartRate: 165 },
      { ...atSecond(1), heartRate: 166 },
      { ...atSecond(2), heartRate: 72 },
      { ...atSecond(3), heartRate: 166 },
      { ...atSecond(4), heartRate: 165 },
    ];
    const cleanedDrop = sanitizeHeartRateSeries(cliffDrop);
    expect(cleanedDrop.map((r) => r.heartRate)).toEqual([
      165,
      166,
      undefined,
      166,
      165,
    ]);
    expect(sanitizeHeartRateSeries(cleanedDrop)).toEqual(cleanedDrop);
  });

  it('suppresses boundary 1s optical spikes at start or end of recording', () => {
    const startSpike = [
      { ...atSecond(0), heartRate: 232 },
      { ...atSecond(1), heartRate: 128 },
      { ...atSecond(2), heartRate: 129 },
      { ...atSecond(3), heartRate: 130 },
    ];
    expect(sanitizeHeartRateSeries(startSpike).map((r) => r.heartRate)).toEqual(
      [undefined, 128, 129, 130],
    );

    const endSpike = [
      { ...atSecond(0), heartRate: 150 },
      { ...atSecond(1), heartRate: 151 },
      { ...atSecond(2), heartRate: 150 },
      { ...atSecond(3), heartRate: 235 },
    ];
    expect(sanitizeHeartRateSeries(endSpike).map((r) => r.heartRate)).toEqual([
      150,
      151,
      150,
      undefined,
    ]);
  });

  it('preserves real sustained >= 5s max-HR peaks and interval ramps without false positives', () => {
    const rampAndPeak = [
      138, 143, 150, 158, 166, 174, 181, 187, 192, 195, 197, 198, 198, 197, 195,
      191, 185, 178, 170, 162, 155,
    ].map((heartRate, idx) => ({ ...atSecond(idx), heartRate }));

    const cleaned = sanitizeHeartRateSeries(rampAndPeak);
    expect(cleaned.map((r) => r.heartRate)).toEqual(
      rampAndPeak.map((r) => r.heartRate),
    );
    expect(sanitizeHeartRateSeries(cleaned)).toEqual(cleaned);
  });

  it('preserves legitimate jumps in sparse recordings (sampling interval > 6s)', () => {
    const sparse = [
      { ...atSecond(0), heartRate: 120 },
      { ...atSecond(15), heartRate: 185 },
      { ...atSecond(30), heartRate: 130 },
    ];
    const cleaned = sanitizeHeartRateSeries(sparse);
    expect(cleaned.map((r) => r.heartRate)).toEqual([120, 185, 130]);
    expect(sanitizeHeartRateSeries(cleaned)).toEqual(cleaned);
  });

  it('converges in a single call when a boundary glitch is adjacent to an interior spike (leading and trailing)', () => {
    const leading = [230, 140, 195, 140, 140, 140].map((heartRate, idx) => ({
      ...atSecond(idx),
      heartRate,
    }));
    const cleanedLeading = sanitizeHeartRateSeries(leading);
    expect(cleanedLeading.map((r) => r.heartRate)).toEqual([
      undefined,
      140,
      undefined,
      140,
      140,
      140,
    ]);
    expect(sanitizeHeartRateSeries(cleanedLeading)).toEqual(cleanedLeading);

    const trailing = [140, 140, 140, 195, 140, 230].map((heartRate, idx) => ({
      ...atSecond(idx),
      heartRate,
    }));
    const cleanedTrailing = sanitizeHeartRateSeries(trailing);
    expect(cleanedTrailing.map((r) => r.heartRate)).toEqual([
      140,
      140,
      140,
      undefined,
      140,
      undefined,
    ]);
    expect(sanitizeHeartRateSeries(cleanedTrailing)).toEqual(cleanedTrailing);
  });
});

describe('sanitizeActivityRecordPowers', () => {
  it('blanks 1s 4500W spike, preserves 0W coasting, preserves real 1000W sprint, and is idempotent', () => {
    const records = [
      { ...atSecond(0), power: 220 },
      { ...atSecond(1), power: 0 },
      { ...atSecond(2), power: 4500 },
      { ...atSecond(3), power: 210 },
      { ...atSecond(4), power: 950 },
      { ...atSecond(5), power: 1000 },
      { ...atSecond(6), power: 980 },
      { ...atSecond(7), power: 220 },
    ];

    const cleaned = sanitizeActivityRecordPowers(records);
    expect(cleaned.map((r) => r.power)).toEqual([
      220,
      0,
      undefined,
      210,
      950,
      1000,
      980,
      220,
    ]);
    expect(sanitizeActivityRecordPowers(cleaned)).toEqual(cleaned);
  });

  it('remains strictly idempotent when a 2500W spike sits adjacent to a 4500W bad sample', () => {
    const records = [
      { ...atSecond(0), power: 200 },
      { ...atSecond(1), power: 2500 },
      { ...atSecond(2), power: 4500 },
      { ...atSecond(3), power: 200 },
    ];

    const pass1 = sanitizeActivityRecordPowers(records);
    const pass2 = sanitizeActivityRecordPowers(pass1);
    expect(pass1.map((r) => r.power)).toEqual([200, 200, undefined, 200]);
    expect(pass2).toEqual(pass1);
  });
});

describe('sanitizeActivityRecordDistances', () => {
  it('clamps 1s 800m running GPS teleport and preserves subsequent normal mileage monotonically', () => {
    const records = [
      { ...atSecond(0), distance: 100, speed: 3 },
      { ...atSecond(1), distance: 103, speed: 3 },
      { ...atSecond(2), distance: 906, speed: 3 }, // +803m GPS teleport in 1s
      { ...atSecond(3), distance: 909, speed: 3 },
      { ...atSecond(4), distance: 912, speed: 3 },
    ];

    const cleaned = sanitizeActivityRecordDistances(records, 'RUN');
    expect(cleaned.map((r) => r.distance)).toEqual([100, 103, 106, 109, 112]);
    expect(sanitizeActivityRecordDistances(cleaned, 'RUN')).toEqual(cleaned);
  });

  it('clamps cycling GPS teleports above 35 m/s while preserving 25 m/s descents', () => {
    const descent = [
      { ...atSecond(0), distance: 0, speed: 25 },
      { ...atSecond(1), distance: 25, speed: 25 },
      { ...atSecond(2), distance: 50, speed: 25 },
    ];
    expect(
      sanitizeActivityRecordDistances(descent, 'CYCLING').map(
        (r) => r.distance,
      ),
    ).toEqual([0, 25, 50]);

    const teleport = [
      { ...atSecond(0), distance: 1000, speed: 10 },
      { ...atSecond(1), distance: 1010, speed: 10 },
      { ...atSecond(2), distance: 1820, speed: 10 }, // +810m in 1s
      { ...atSecond(3), distance: 1830, speed: 10 },
    ];
    const cleaned = sanitizeActivityRecordDistances(teleport, 'CYCLING');
    expect(cleaned.map((r) => r.distance)).toEqual([1000, 1010, 1020, 1030]);
    expect(sanitizeActivityRecordDistances(cleaned, 'CYCLING')).toEqual(
      cleaned,
    );
  });

  it('handles transient bounce-back teleports and negative dips without freezing subsequent distance', () => {
    const bounceBack = [
      { ...atSecond(0), distance: 100, speed: 3 },
      { ...atSecond(1), distance: 103, speed: 3 },
      { ...atSecond(2), distance: 906, speed: 3 },
      { ...atSecond(3), distance: 109, speed: 3 },
      { ...atSecond(4), distance: 112, speed: 3 },
    ];
    const cleanedBounce = sanitizeActivityRecordDistances(bounceBack, 'RUN');
    expect(cleanedBounce[2].distance).toBe(106);
    expect(cleanedBounce[3].distance).toBeGreaterThanOrEqual(106);
    expect(cleanedBounce[4].distance).toBeGreaterThan(
      cleanedBounce[3].distance!,
    );
    expect(sanitizeActivityRecordDistances(cleanedBounce, 'RUN')).toEqual(
      cleanedBounce,
    );

    const negativeDip = [
      { ...atSecond(0), distance: 1000, speed: 3 },
      { ...atSecond(1), distance: 980, speed: 3 },
      { ...atSecond(2), distance: 1005, speed: 3 },
      { ...atSecond(3), distance: 1008, speed: 3 },
    ];
    const cleanedDip = sanitizeActivityRecordDistances(negativeDip, 'RUN');
    expect(cleanedDip.map((r) => r.distance)).toEqual([1000, 1000, 1005, 1008]);
    expect(sanitizeActivityRecordDistances(cleanedDip, 'RUN')).toEqual(
      cleanedDip,
    );
  });

  it('preserves long pause recovery (large dt, plausible delta / dt), pool swims, and timestamp-less indoor records', () => {
    // 10-minute pause during which athlete walked 250m (0.42 m/s <= 12 m/s)
    const paused = [
      { ...atSecond(0), distance: 1000, speed: 3 },
      { ...atSecond(600), distance: 1250, speed: 3 },
      { ...atSecond(601), distance: 1253, speed: 3 },
    ];
    expect(
      sanitizeActivityRecordDistances(paused, 'RUN').map((r) => r.distance),
    ).toEqual([1000, 1250, 1253]);

    // Pool swim jumping 25m / 50m in a single tick at wall push-off
    const poolSwim = [
      { ...atSecond(0), distance: 0 },
      { ...atSecond(1), distance: 50 },
      { ...atSecond(2), distance: 100 },
    ];
    expect(
      sanitizeActivityRecordDistances(poolSwim, 'SWIM').map((r) => r.distance),
    ).toEqual([0, 50, 100]);

    // Indoor records without timestamps must not be falsely clamped
    const noTimestamp = [{ distance: 0 }, { distance: 50 }, { distance: 100 }];
    expect(
      sanitizeActivityRecordDistances(noTimestamp, 'RUN').map(
        (r) => r.distance,
      ),
    ).toEqual([0, 50, 100]);
  });

  it('does not overestimate distance when a GPS teleport occurs across a long pause (dt=600s) while preserving normal pause movement', () => {
    // 600s pause with a 10,000m GPS teleport (> 12 * 600 = 7,200m): must NOT
    // synthesize 3 m/s * 600s = 1,800m of phantom mileage across the pause.
    const pauseTeleport = [
      { ...atSecond(0), distance: 1000, speed: 3 },
      { ...atSecond(1), distance: 1003, speed: 3 },
      { ...atSecond(601), distance: 11003, speed: 3 },
      { ...atSecond(602), distance: 11006, speed: 3 },
    ];
    const cleanedTeleport = sanitizeActivityRecordDistances(
      pauseTeleport,
      'RUN',
    );
    expect(cleanedTeleport.map((r) => r.distance)).toEqual([
      1000, 1003, 1003, 1006,
    ]);
    expect(sanitizeActivityRecordDistances(cleanedTeleport, 'RUN')).toEqual(
      cleanedTeleport,
    );

    // Normal 600s pause where athlete walked 250m (<= 7,200m): untouched.
    const normalPause = [
      { ...atSecond(0), distance: 1000, speed: 3 },
      { ...atSecond(1), distance: 1003, speed: 3 },
      { ...atSecond(601), distance: 1253, speed: 3 },
      { ...atSecond(602), distance: 1256, speed: 3 },
    ];
    const cleanedNormal = sanitizeActivityRecordDistances(normalPause, 'RUN');
    expect(cleanedNormal.map((r) => r.distance)).toEqual([
      1000, 1003, 1253, 1256,
    ]);
    expect(sanitizeActivityRecordDistances(cleanedNormal, 'RUN')).toEqual(
      cleanedNormal,
    );
  });
});

describe('cadence normalization and unified sanitizer', () => {
  it('normalizes single-foot running cadence without doubling already-spm values, avoids 126..129 overflow, excludes WALKING/HIKING, and is strictly idempotent over 0..300', () => {
    expect(normalizeRecordedCadenceSample(84, 'RUN')).toBe(168);
    expect(normalizeRecordedCadenceSample(172, 'RUN')).toBe(172);
    expect(normalizeRecordedCadenceSample(0, 'RUN')).toBe(0);
    expect(normalizeRecordedCadenceSample(255, 'RUN')).toBeNull();
    expect(normalizeRecordedCadenceSample(88, 'CYCLING')).toBe(88);
    expect(normalizeRecordedCadenceSample(255, 'CYCLING')).toBeNull();

    // 125..129 boundary must never overflow > 250 or become null
    for (const boundary of [125, 126, 127, 128, 129]) {
      expect(normalizeRecordedCadenceSample(boundary, 'RUN')).toBe(boundary);
      expect(normalizeSummaryCadence(boundary, 'RUN')).toBe(boundary);
    }

    // Walking / hiking 100..129 spm must never be doubled
    for (const code of ['WALKING', 'HIKING'] as const) {
      for (const spm of [100, 112, 124, 128]) {
        expect(normalizeRecordedCadenceSample(spm, 'RUN', code)).toBe(spm);
        expect(normalizeSummaryCadence(spm, 'RUN', code)).toBe(spm);
      }
    }

    // Exhaustive 0..300 strict idempotency across all sport modes and [0, 250] output bound
    for (let v = 0; v <= 300; v += 1) {
      for (const [sport, code] of [
        ['RUN', 'ROAD_RUNNING'],
        ['RUN', 'WALKING'],
        ['RUN', 'HIKING'],
        ['CYCLING', 'ROAD_CYCLING'],
      ] as const) {
        const onceRec = normalizeRecordedCadenceSample(v, sport, code);
        const twiceRec = normalizeRecordedCadenceSample(onceRec, sport, code);
        expect(twiceRec).toBe(onceRec);
        if (onceRec != null) {
          expect(onceRec).toBeGreaterThanOrEqual(0);
          expect(onceRec).toBeLessThanOrEqual(250);
        }

        const onceSum = normalizeSummaryCadence(v, sport, code);
        const twiceSum = normalizeSummaryCadence(onceSum, sport, code);
        expect(twiceSum).toBe(onceSum);
        if (onceSum != null) {
          expect(onceSum).toBeGreaterThan(0);
          expect(onceSum).toBeLessThanOrEqual(250);
        }
      }
    }

    expect(normalizeSummaryCadence(82, 'RUN')).toBe(164);
    expect(normalizeSummaryCadence(178, 'RUN')).toBe(178);
    expect(normalizeSummaryCadence(0, 'RUN')).toBeNull();
    expect(normalizeSummaryCadence(255, 'CYCLING')).toBeNull();
  });

  it('sanitizeCanonicalActivityRecords is strictly idempotent across HR, power, and distance', () => {
    const dirty = [
      { ...atSecond(0), distance: 0, speed: 3, heartRate: 145, power: 220 },
      { ...atSecond(1), distance: 3, speed: 3, heartRate: 255, power: 220 },
      { ...atSecond(2), distance: 806, speed: 3, heartRate: 232, power: 4500 },
      { ...atSecond(3), distance: 809, speed: 3, heartRate: 146, power: 225 },
      { ...atSecond(4), distance: 812, speed: 3, heartRate: 146, power: 225 },
    ];
    const once = sanitizeCanonicalActivityRecords(dirty, 'RUN');
    const twice = sanitizeCanonicalActivityRecords(once, 'RUN');
    expect(once.map((r) => r.distance)).toEqual([0, 3, 6, 9, 12]);
    expect(once.map((r) => r.heartRate)).toEqual([
      145,
      undefined,
      undefined,
      146,
      146,
    ]);
    expect(once.map((r) => r.power)).toEqual([220, 220, undefined, 225, 225]);
    expect(twice).toEqual(once);
  });
});
