import { describe, expect, it } from '@jest/globals';
import {
  computeCriticalSpeed,
  estimateCriticalSpeedFromPeaks,
  type CriticalSpeedPeakRow,
} from '../cs';

function paceSecPerKm(speedMps: number): number {
  return 1000 / speedMps;
}

function withSlowSupportingRuns(
  peaks: Array<Omit<CriticalSpeedPeakRow, 'activityId'>>,
  supportSpeedMps = 2.6,
  supportCount = 2,
): CriticalSpeedPeakRow[] {
  const rows: CriticalSpeedPeakRow[] = peaks.map((p) => ({
    activityId: 101,
    ...p,
  }));
  for (let i = 0; i < supportCount; i++) {
    rows.push({
      activityId: 200 + i,
      scaleType: 'TIME',
      scaleValue: 600,
      speedMps: supportSpeedMps,
    });
  }
  return rows;
}

describe('computeCriticalSpeed (legacy WLS export)', () => {
  it('computes exact CS and D-prime on an ideal linear distance-time series', () => {
    const result = computeCriticalSpeed([
      { distance_m: 1000, time_s: 225 },
      { distance_m: 2000, time_s: 475 },
      { distance_m: 3000, time_s: 725 },
    ]);
    expect(result.cs).toBeCloseTo(4, 6);
    expect(result.dPrimeM).toBeCloseTo(100, 6);
    expect(result.r2).toBeCloseTo(1, 6);
    expect(result.sampleCount).toBe(3);
  });
});

describe('estimateCriticalSpeedFromPeaks (Plan 3 constrained upper envelope)', () => {
  describe('single strong workout dominating winning buckets (acts90d >= 3)', () => {
    it('estimates ~04:35/km for a half-marathon runner whose single 5K sweeps 1K-5K buckets', () => {
      const peaks: CriticalSpeedPeakRow[] = [
        // Fast interval run wins 400m and 800m
        {
          activityId: 11,
          scaleType: 'DISTANCE',
          scaleValue: 400,
          speedMps: 3.9031,
        },
        {
          activityId: 11,
          scaleType: 'DISTANCE',
          scaleValue: 800,
          speedMps: 3.8101,
        },
        // Single strong 5K tempo run wins 1000m, 1500m, 1609m, 3000m, 5000m
        {
          activityId: 12,
          scaleType: 'DISTANCE',
          scaleValue: 1000,
          speedMps: 3.6871,
        },
        {
          activityId: 12,
          scaleType: 'DISTANCE',
          scaleValue: 1500,
          speedMps: 3.6793,
        },
        {
          activityId: 12,
          scaleType: 'DISTANCE',
          scaleValue: 1609,
          speedMps: 3.6824,
        },
        {
          activityId: 12,
          scaleType: 'DISTANCE',
          scaleValue: 3000,
          speedMps: 3.6776,
        },
        {
          activityId: 12,
          scaleType: 'DISTANCE',
          scaleValue: 5000,
          speedMps: 3.6666,
        },
        // Supporting easy run in the 90d window (wins 0 buckets)
        {
          activityId: 13,
          scaleType: 'TIME',
          scaleValue: 1200,
          speedMps: 3.1,
        },
      ];

      const res = estimateCriticalSpeedFromPeaks({ sport: 'RUN', peaks });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.acts90d).toBe(3);
      // ~04:35/km => 275 s/km => ~3.64 m/s
      expect(paceSecPerKm(res.cs)).toBeGreaterThan(272);
      expect(paceSecPerKm(res.cs)).toBeLessThan(278);
      expect(res.dPrimeM).toBeGreaterThanOrEqual(10);
      expect(res.dPrimeM).toBeLessThanOrEqual(450);
      expect(res.relRmse).toBeLessThan(0.02);
      // 1500m (407.7s) and 1609m (436.9s) are within 8% and deduplicated
      expect(res.pointsUsed).toBe(5);
    });

    it('estimates ~02:51/km for an elite marathon curve with only 2 winning activities', () => {
      const peaks: CriticalSpeedPeakRow[] = [
        {
          activityId: 21,
          scaleType: 'DISTANCE',
          scaleValue: 800,
          speedMps: 800 / 133,
        },
        {
          activityId: 21,
          scaleType: 'DISTANCE',
          scaleValue: 1000,
          speedMps: 1000 / 167,
        },
        {
          activityId: 22,
          scaleType: 'DISTANCE',
          scaleValue: 1500,
          speedMps: 1500 / 252,
        },
        {
          activityId: 22,
          scaleType: 'DISTANCE',
          scaleValue: 3000,
          speedMps: 3000 / 508,
        },
        {
          activityId: 22,
          scaleType: 'DISTANCE',
          scaleValue: 5000,
          speedMps: 5000 / 852,
        },
        // Slower supporting easy run with a TIME bucket dominated by 5000m
        {
          activityId: 23,
          scaleType: 'TIME',
          scaleValue: 600,
          speedMps: 4.5,
        },
      ];

      const res = estimateCriticalSpeedFromPeaks({ sport: 'RUN', peaks });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.acts90d).toBe(3);
      // ~02:51/km => 171 s/km
      expect(paceSecPerKm(res.cs)).toBeGreaterThan(168);
      expect(paceSecPerKm(res.cs)).toBeLessThan(174);
    });

    it('estimates ~04:13-04:18/km for anonymized curve R06 (single run sweeps all buckets)', () => {
      const peaks = withSlowSupportingRuns([
        { scaleType: 'DISTANCE', scaleValue: 1000, speedMps: 1000 / 239.4 },
        { scaleType: 'TIME', scaleValue: 300, speedMps: 4.164 },
        { scaleType: 'TIME', scaleValue: 600, speedMps: 3.968 },
        { scaleType: 'TIME', scaleValue: 720, speedMps: 3.966 },
        { scaleType: 'DISTANCE', scaleValue: 3000, speedMps: 3000 / 754.9 },
        { scaleType: 'TIME', scaleValue: 1200, speedMps: 3.922 },
        { scaleType: 'DISTANCE', scaleValue: 5000, speedMps: 5000 / 1271.0 },
        { scaleType: 'TIME', scaleValue: 1800, speedMps: 3.918 },
      ]);

      const res = estimateCriticalSpeedFromPeaks({ sport: 'RUN', peaks });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(paceSecPerKm(res.cs)).toBeGreaterThan(252);
      expect(paceSecPerKm(res.cs)).toBeLessThan(260);
      expect(res.relRmse).toBeLessThan(0.015);
    });
  });

  describe('submaximal long-run resistance (upper envelope vs unconstrained OLS)', () => {
    it('prevents submaximal 20-30min aerobic runs from dragging down CS on anonymized curve R08 (~05:29/km)', () => {
      const peaks = withSlowSupportingRuns(
        [
          { scaleType: 'TIME', scaleValue: 300, speedMps: 3.597 },
          { scaleType: 'TIME', scaleValue: 600, speedMps: 3.4 },
          { scaleType: 'TIME', scaleValue: 720, speedMps: 3.339 },
          { scaleType: 'TIME', scaleValue: 1200, speedMps: 3.129 },
          { scaleType: 'TIME', scaleValue: 1800, speedMps: 2.979 },
        ],
        2.5,
      );

      const res = estimateCriticalSpeedFromPeaks({ sport: 'RUN', peaks });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      // Report Plan 3: ~05:29/km (329 s/km), avoiding unconstrained OLS 05:53/km (353 s/km)
      expect(paceSecPerKm(res.cs)).toBeGreaterThan(325);
      expect(paceSecPerKm(res.cs)).toBeLessThan(333);
      expect(res.dPrimeM).toBeGreaterThan(180);
      expect(res.dPrimeM).toBeLessThan(250);
    });

    it('prevents submaximal 20-30min aerobic runs from dragging down CS on anonymized curve R15 (~06:03/km)', () => {
      const peaks = withSlowSupportingRuns(
        [
          { scaleType: 'TIME', scaleValue: 300, speedMps: 3.057 },
          { scaleType: 'TIME', scaleValue: 600, speedMps: 2.984 },
          { scaleType: 'TIME', scaleValue: 720, speedMps: 2.946 },
          { scaleType: 'TIME', scaleValue: 1200, speedMps: 2.742 },
          { scaleType: 'TIME', scaleValue: 1800, speedMps: 2.671 },
        ],
        2.3,
      );

      const res = estimateCriticalSpeedFromPeaks({ sport: 'RUN', peaks });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      // Report Plan 3: ~06:03/km (363 s/km), avoiding unconstrained OLS 06:30/km (390 s/km)
      expect(paceSecPerKm(res.cs)).toBeGreaterThan(359);
      expect(paceSecPerKm(res.cs)).toBeLessThan(367);
      expect(res.relRmse).toBeLessThanOrEqual(0.055);
    });
  });

  describe('slow runners and flat aerobic curves', () => {
    it('estimates ~06:50/km for slow runner curve R11 using TIME buckets and 1800s window', () => {
      const peaks = withSlowSupportingRuns(
        [
          { scaleType: 'TIME', scaleValue: 300, speedMps: 2.722 },
          { scaleType: 'TIME', scaleValue: 600, speedMps: 2.567 },
          { scaleType: 'TIME', scaleValue: 720, speedMps: 2.567 },
          { scaleType: 'TIME', scaleValue: 1200, speedMps: 2.498 },
          { scaleType: 'TIME', scaleValue: 1800, speedMps: 2.439 },
        ],
        2.1,
      );

      const res = estimateCriticalSpeedFromPeaks({ sport: 'RUN', peaks });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      // Report Plan 3: ~06:50/km (410 s/km)
      expect(paceSecPerKm(res.cs)).toBeGreaterThan(406);
      expect(paceSecPerKm(res.cs)).toBeLessThan(414);
    });

    it('estimates beginner slow runner whose 3000m exceeds 900s (1393.5s) via 1800s window', () => {
      const peaks = withSlowSupportingRuns(
        [
          {
            activityId: 101,
            scaleType: 'DISTANCE' as const,
            scaleValue: 400,
            speedMps: 400 / 169,
          },
          {
            activityId: 101,
            scaleType: 'DISTANCE' as const,
            scaleValue: 800,
            speedMps: 800 / 354,
          },
          {
            activityId: 101,
            scaleType: 'DISTANCE' as const,
            scaleValue: 1000,
            speedMps: 1000 / 447,
          },
          {
            activityId: 101,
            scaleType: 'DISTANCE' as const,
            scaleValue: 1609,
            speedMps: 1609 / 730,
          },
          {
            activityId: 101,
            scaleType: 'DISTANCE' as const,
            scaleValue: 3000,
            speedMps: 3000 / 1393.5,
          },
        ].map(({ scaleType, scaleValue, speedMps }) => ({
          scaleType,
          scaleValue,
          speedMps,
        })),
        1.95,
      );

      const res = estimateCriticalSpeedFromPeaks({ sport: 'RUN', peaks });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.cs).toBeGreaterThan(2.05);
      expect(res.cs).toBeLessThan(2.25);
      expect(res.points.some((p) => p.timeS > 900)).toBe(true);
    });

    it('estimates flat aerobic runner curve R03 (~05:15/km) without rejecting small D-prime', () => {
      const peaks = withSlowSupportingRuns(
        [
          { scaleType: 'TIME', scaleValue: 300, speedMps: 3.231 },
          { scaleType: 'TIME', scaleValue: 600, speedMps: 3.205 },
          { scaleType: 'TIME', scaleValue: 720, speedMps: 3.198 },
          { scaleType: 'TIME', scaleValue: 1200, speedMps: 3.182 },
        ],
        2.6,
      );

      const res = estimateCriticalSpeedFromPeaks({ sport: 'RUN', peaks });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(paceSecPerKm(res.cs)).toBeGreaterThan(310);
      expect(paceSecPerKm(res.cs)).toBeLessThan(320);
      expect(res.dPrimeM).toBeGreaterThanOrEqual(10);
    });
  });

  describe('GPS spike isolation and aerobic-anchor outlier filtering', () => {
    it('isolates an entire GPS-spike activity (R02: 300s=8.865 m/s) and recovers normal CS', () => {
      const peaks: CriticalSpeedPeakRow[] = [
        // Corrupted GPS activity exceeding 8.5 m/s
        {
          activityId: 901,
          scaleType: 'TIME',
          scaleValue: 300,
          speedMps: 8.865,
        },
        {
          activityId: 901,
          scaleType: 'DISTANCE',
          scaleValue: 1000,
          speedMps: 1000 / 95.3,
        },
        // Normal runs
        ...withSlowSupportingRuns(
          [
            { scaleType: 'TIME', scaleValue: 300, speedMps: 3.38 },
            { scaleType: 'TIME', scaleValue: 600, speedMps: 3.22 },
            { scaleType: 'TIME', scaleValue: 720, speedMps: 3.19 },
            { scaleType: 'TIME', scaleValue: 1200, speedMps: 3.12 },
            { scaleType: 'TIME', scaleValue: 1800, speedMps: 3.06 },
          ],
          2.6,
        ),
      ];

      const res = estimateCriticalSpeedFromPeaks({ sport: 'RUN', peaks });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.spikeFilteredActivities).toBe(1);
      expect(res.cs).toBeGreaterThan(2.9);
      expect(res.cs).toBeLessThan(3.2);
      expect(res.dPrimeM).toBeLessThanOrEqual(450);
    });

    it('filters medium-short spike via aerobic anchor (R09: 300s=5.315 vs 600s=3.587) instead of outputting 07:33/km', () => {
      const peaks = withSlowSupportingRuns(
        [
          { scaleType: 'TIME', scaleValue: 300, speedMps: 5.315 },
          { scaleType: 'TIME', scaleValue: 600, speedMps: 3.587 },
          { scaleType: 'TIME', scaleValue: 720, speedMps: 3.53 },
          { scaleType: 'TIME', scaleValue: 1200, speedMps: 3.42 },
          { scaleType: 'TIME', scaleValue: 1800, speedMps: 3.36 },
        ],
        2.7,
      );

      const res = estimateCriticalSpeedFromPeaks({ sport: 'RUN', peaks });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.aerobicAnchorFilteredPoints).toBe(1);
      // Must NOT output bogus 07:33/km (453 s/km); recovers ~05:03-05:10/km
      expect(paceSecPerKm(res.cs)).toBeGreaterThan(295);
      expect(paceSecPerKm(res.cs)).toBeLessThan(315);
      expect(res.dPrimeM).toBeLessThanOrEqual(450);
    });

    it('isolates an extreme 16.2 m/s activity spike and recovers ~04:39/km from clean runs', () => {
      const peaks: CriticalSpeedPeakRow[] = [
        // Activity with 16.2 m/s 400m spike and inflated 1500m/1609m
        {
          activityId: 453,
          scaleType: 'DISTANCE',
          scaleValue: 400,
          speedMps: 16.2,
        },
        {
          activityId: 453,
          scaleType: 'DISTANCE',
          scaleValue: 1500,
          speedMps: 7.96,
        },
        {
          activityId: 453,
          scaleType: 'DISTANCE',
          scaleValue: 1609,
          speedMps: 6.86,
        },
        // Clean runs
        ...withSlowSupportingRuns(
          [
            { scaleType: 'DISTANCE', scaleValue: 800, speedMps: 4.1 },
            { scaleType: 'DISTANCE', scaleValue: 1500, speedMps: 3.85 },
            { scaleType: 'DISTANCE', scaleValue: 3000, speedMps: 3.69 },
            { scaleType: 'TIME', scaleValue: 1200, speedMps: 3.66 },
          ],
          3.0,
        ),
      ];

      const res = estimateCriticalSpeedFromPeaks({ sport: 'RUN', peaks });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.spikeFilteredActivities).toBe(1);
      expect(paceSecPerKm(res.cs)).toBeGreaterThan(274);
      expect(paceSecPerKm(res.cs)).toBeLessThan(284);
      expect(res.dPrimeM).toBeLessThanOrEqual(450);
    });
  });

  describe('negative boundary rejections and exact reason codes', () => {
    it('rejects WALK_ONLY activities labeled as RUN with INSUFFICIENT_ACTIVITIES', () => {
      const peaks: CriticalSpeedPeakRow[] = [
        {
          activityId: 1,
          scaleType: 'DISTANCE',
          scaleValue: 400,
          speedMps: 1.2,
        },
        {
          activityId: 2,
          scaleType: 'DISTANCE',
          scaleValue: 800,
          speedMps: 1.15,
        },
        {
          activityId: 3,
          scaleType: 'DISTANCE',
          scaleValue: 1000,
          speedMps: 1.13,
        },
      ];
      const res = estimateCriticalSpeedFromPeaks({ sport: 'RUN', peaks });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.reasonCode).toBe('INSUFFICIENT_ACTIVITIES');
      expect(res.acts90d).toBe(0);
    });

    it('rejects SINGLE_RUN (even with 2 extra mislabeled walks) with INSUFFICIENT_ACTIVITIES', () => {
      const peaks: CriticalSpeedPeakRow[] = [
        { activityId: 1, scaleType: 'TIME', scaleValue: 300, speedMps: 4.164 },
        { activityId: 1, scaleType: 'TIME', scaleValue: 600, speedMps: 3.968 },
        { activityId: 1, scaleType: 'TIME', scaleValue: 1200, speedMps: 3.922 },
        {
          activityId: 2,
          scaleType: 'DISTANCE',
          scaleValue: 1000,
          speedMps: 1.25,
        },
        {
          activityId: 3,
          scaleType: 'DISTANCE',
          scaleValue: 1000,
          speedMps: 1.18,
        },
      ];
      const res = estimateCriticalSpeedFromPeaks({ sport: 'RUN', peaks });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.reasonCode).toBe('INSUFFICIENT_ACTIVITIES');
      expect(res.acts90d).toBe(1);
    });

    it('rejects insufficient duration span (< 2.0x) with INSUFFICIENT_SPAN', () => {
      const peaks: CriticalSpeedPeakRow[] = [
        { activityId: 101, scaleType: 'TIME', scaleValue: 300, speedMps: 4.0 },
        { activityId: 101, scaleType: 'TIME', scaleValue: 400, speedMps: 3.9 },
        { activityId: 101, scaleType: 'TIME', scaleValue: 500, speedMps: 3.85 },
        { activityId: 102, scaleType: 'TIME', scaleValue: 300, speedMps: 3.2 },
        { activityId: 103, scaleType: 'TIME', scaleValue: 300, speedMps: 3.1 },
      ];
      const res = estimateCriticalSpeedFromPeaks({ sport: 'RUN', peaks });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.reasonCode).toBe('INSUFFICIENT_SPAN');
      expect(res.spanRatio).toBeLessThan(2.0);
    });

    it('rejects sparse 20%-cliff dirty data with FIT_RESIDUAL_HIGH', () => {
      const peaks = withSlowSupportingRuns([
        { scaleType: 'TIME', scaleValue: 300, speedMps: 4.0 },
        { scaleType: 'TIME', scaleValue: 600, speedMps: 3.9 },
        { scaleType: 'TIME', scaleValue: 1800, speedMps: 3.1 },
      ]);
      const res = estimateCriticalSpeedFromPeaks({ sport: 'RUN', peaks });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.reasonCode).toBe('FIT_RESIDUAL_HIGH');
      expect(res.relRmse).toBeGreaterThan(0.055);
    });

    it('returns SPIKE_FILTERED when spike isolation removes activities below the 3-activity floor', () => {
      const peaks: CriticalSpeedPeakRow[] = [
        { activityId: 1, scaleType: 'TIME', scaleValue: 300, speedMps: 9.5 },
        { activityId: 2, scaleType: 'TIME', scaleValue: 300, speedMps: 4.0 },
        { activityId: 3, scaleType: 'TIME', scaleValue: 600, speedMps: 3.8 },
      ];
      const res = estimateCriticalSpeedFromPeaks({ sport: 'RUN', peaks });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.reasonCode).toBe('SPIKE_FILTERED');
    });
  });

  describe('SWIM and CYCLING support', () => {
    it('computes valid SWIM CSS with D-prime in [0, 150]m across 60-1800s buckets', () => {
      const peaks: CriticalSpeedPeakRow[] = [
        {
          activityId: 1,
          scaleType: 'DISTANCE',
          scaleValue: 100,
          speedMps: 100 / 68,
        },
        {
          activityId: 1,
          scaleType: 'DISTANCE',
          scaleValue: 200,
          speedMps: 200 / 140,
        },
        {
          activityId: 1,
          scaleType: 'DISTANCE',
          scaleValue: 400,
          speedMps: 400 / 286,
        },
        {
          activityId: 1,
          scaleType: 'DISTANCE',
          scaleValue: 800,
          speedMps: 800 / 584,
        },
        {
          activityId: 1,
          scaleType: 'DISTANCE',
          scaleValue: 1500,
          speedMps: 1500 / 1110,
        },
        { activityId: 2, scaleType: 'TIME', scaleValue: 300, speedMps: 1.25 },
        { activityId: 3, scaleType: 'TIME', scaleValue: 300, speedMps: 1.2 },
      ];

      const res = estimateCriticalSpeedFromPeaks({ sport: 'SWIM', peaks });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.cs).toBeGreaterThan(1.25);
      expect(res.cs).toBeLessThan(1.45);
      expect(res.dPrimeM).toBeGreaterThanOrEqual(0);
      expect(res.dPrimeM).toBeLessThanOrEqual(150);
    });

    it('defuses CYCLING independentActivities trap when 1 ride sweeps all winning buckets among >=3 rides', () => {
      const peaks: CriticalSpeedPeakRow[] = [
        // Single fast ride sweeps all winning buckets
        {
          activityId: 1,
          scaleType: 'DISTANCE',
          scaleValue: 2000,
          speedMps: 42 / 3.6,
        },
        {
          activityId: 1,
          scaleType: 'DISTANCE',
          scaleValue: 3000,
          speedMps: 40 / 3.6,
        },
        {
          activityId: 1,
          scaleType: 'DISTANCE',
          scaleValue: 5000,
          speedMps: 38 / 3.6,
        },
        {
          activityId: 1,
          scaleType: 'TIME',
          scaleValue: 1200,
          speedMps: 36.5 / 3.6,
        },
        // Two slower recovery rides in the 90d window
        {
          activityId: 2,
          scaleType: 'TIME',
          scaleValue: 600,
          speedMps: 28 / 3.6,
        },
        {
          activityId: 3,
          scaleType: 'TIME',
          scaleValue: 600,
          speedMps: 27 / 3.6,
        },
      ];

      const res = estimateCriticalSpeedFromPeaks({ sport: 'CYCLING', peaks });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.acts90d).toBe(3);
      expect(res.cs).toBeGreaterThan(9.5);
      expect(res.cs).toBeLessThan(10.8);
      expect(res.dPrimeM).toBeGreaterThanOrEqual(10);
      expect(res.dPrimeM).toBeLessThanOrEqual(2000);
    });
  });

  describe('upper-envelope mathematical invariants', () => {
    it('satisfies CS + D-prime / t_i >= v_i for every frontier point and is order-independent', () => {
      const peaks = withSlowSupportingRuns(
        [
          { scaleType: 'TIME', scaleValue: 300, speedMps: 3.597 },
          { scaleType: 'TIME', scaleValue: 600, speedMps: 3.4 },
          { scaleType: 'TIME', scaleValue: 720, speedMps: 3.339 },
          { scaleType: 'TIME', scaleValue: 1200, speedMps: 3.129 },
          { scaleType: 'TIME', scaleValue: 1800, speedMps: 2.979 },
        ],
        2.5,
      );

      const forward = estimateCriticalSpeedFromPeaks({ sport: 'RUN', peaks });
      const reversed = estimateCriticalSpeedFromPeaks({
        sport: 'RUN',
        peaks: [...peaks].reverse(),
      });

      expect(forward.ok).toBe(true);
      expect(reversed.ok).toBe(true);
      if (!forward.ok || !reversed.ok) return;

      expect(forward.cs).toBeCloseTo(reversed.cs, 12);
      expect(forward.dPrimeM).toBeCloseTo(reversed.dPrimeM, 12);
      for (const p of forward.points) {
        expect(forward.cs + forward.dPrimeM / p.timeS).toBeGreaterThanOrEqual(
          p.speedMps - 1e-8,
        );
      }
    });
  });
});
