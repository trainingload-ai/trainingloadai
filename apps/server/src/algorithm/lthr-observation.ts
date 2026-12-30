export type LthrObservationForAggregation = {
  id: string;
  activityId: number;
  candidateBpm: number;
  observedAt: Date;
  protocol: 'OBSERVED' | 'TEST';
  qualityWeight?: number;
};

export type LthrEstimate = {
  value: number;
  tier: 'SINGLE_HIGH_QUALITY' | 'CORROBORATED' | 'VERIFIED_TEST';
  supportCount: number;
  observationIds: string[];
  rangeMin: number;
  rangeMax: number;
  autoEligible: boolean;
};

const DAY_MS = 86_400_000;

export function selectLthrEstimate(
  observations: LthrObservationForAggregation[],
  at: Date,
): LthrEstimate | null {
  const atMs = at.getTime();
  const windowStart = atMs - 90 * DAY_MS;
  const eligible = observations.filter(
    (row) =>
      Number.isFinite(row.candidateBpm) &&
      row.candidateBpm > 0 &&
      row.observedAt.getTime() >= windowStart &&
      row.observedAt.getTime() <= atMs,
  );
  if (!eligible.length) return null;

  let verified: LthrObservationForAggregation | null = null;
  for (const row of eligible) {
    if (row.protocol !== 'TEST') continue;
    if (!verified || row.observedAt.getTime() > verified.observedAt.getTime()) {
      verified = row;
    }
  }
  if (verified) {
    return {
      value: Math.round(verified.candidateBpm),
      tier: 'VERIFIED_TEST',
      supportCount: 1,
      observationIds: [verified.id],
      rangeMin: verified.candidateBpm,
      rangeMax: verified.candidateBpm,
      autoEligible: true,
    };
  }

  const supportStart = atMs - 42 * DAY_MS;
  // Sort by candidateBpm ascending so every +/- 3 bpm cluster is a contiguous
  // sliding window [left, right]. Prefix sums + binary search compute exact
  // weighted medians in O(L log L) total instead of O(L^2 log L).
  const sorted = eligible
    .map((row, origIndex) => {
      const obsMs = row.observedAt.getTime();
      const ageDays = Math.max(0, (atMs - obsMs) / DAY_MS);
      const safeQuality =
        typeof row.qualityWeight === 'number' &&
        Number.isFinite(row.qualityWeight)
          ? row.qualityWeight
          : 1;
      const weight =
        Math.max(0.1, Math.min(1, safeQuality)) * Math.pow(0.5, ageDays / 28);
      return {
        row,
        origIndex,
        bpm: row.candidateBpm,
        isRecent: obsMs >= supportStart ? 1 : 0,
        weight,
      };
    })
    .sort((a, b) => a.bpm - b.bpm || a.origIndex - b.origIndex);

  const n = sorted.length;
  const prefixRecent = new Int32Array(n + 1);
  const prefixWeight = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    prefixRecent[i + 1] = prefixRecent[i] + sorted[i].isRecent;
    prefixWeight[i + 1] = prefixWeight[i] + sorted[i].weight;
  }

  let best: {
    left: number;
    right: number;
    value: number;
    recentSupport: number;
    totalWeight: number;
    centerOrigIndex: number;
  } | null = null;

  let left = 0;
  let right = 0;
  for (let center = 0; center < n; center++) {
    const centerBpm = sorted[center].bpm;
    while (left < n && centerBpm - sorted[left].bpm > 3) {
      left++;
    }
    while (right + 1 < n && sorted[right + 1].bpm - centerBpm <= 3) {
      right++;
    }

    const recentSupport = prefixRecent[right + 1] - prefixRecent[left];
    if (recentSupport < 2) continue;

    const baseWeight = prefixWeight[left];
    const totalWeight = prefixWeight[right + 1] - baseWeight;
    const halfTarget = baseWeight + totalWeight / 2;

    // Binary search for the first index m in [left, right] with
    // prefixWeight[m + 1] >= halfTarget (exact match for weightedMedian).
    let lo = left;
    let hi = right;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (prefixWeight[mid + 1] >= halfTarget) {
        hi = mid;
      } else {
        lo = mid + 1;
      }
    }
    // Calibrate exact 50/50 floating-point ties against local summation over
    // [left, right] so prefix-sum subtraction rounding never flips a tie.
    const nearTieTolerance = Math.max(1e-12, totalWeight * 1e-12);
    const prevCumApprox = prefixWeight[lo] - baseWeight;
    const currCumApprox = prefixWeight[lo + 1] - baseWeight;
    if (
      Math.abs(prevCumApprox - totalWeight / 2) <= nearTieTolerance ||
      Math.abs(currCumApprox - totalWeight / 2) <= nearTieTolerance
    ) {
      let exactTotal = 0;
      for (let i = left; i <= right; i++) exactTotal += sorted[i].weight;
      const exactHalf = exactTotal / 2;
      let exactCum = 0;
      lo = right;
      for (let i = left; i <= right; i++) {
        exactCum += sorted[i].weight;
        if (exactCum >= exactHalf) {
          lo = i;
          break;
        }
      }
    }
    const value = Math.round(sorted[lo].bpm);
    const centerOrigIndex = sorted[center].origIndex;

    const isBetter =
      !best ||
      value > best.value ||
      (value === best.value &&
        (recentSupport > best.recentSupport ||
          (recentSupport === best.recentSupport &&
            (totalWeight > best.totalWeight ||
              (totalWeight === best.totalWeight &&
                centerOrigIndex < best.centerOrigIndex)))));
    if (isBetter) {
      best = {
        left,
        right,
        value,
        recentSupport,
        totalWeight,
        centerOrigIndex,
      };
    }
  }

  if (best) {
    const clusterRows = sorted
      .slice(best.left, best.right + 1)
      .sort((a, b) => a.origIndex - b.origIndex);
    return {
      value: best.value,
      tier: 'CORROBORATED',
      supportCount: best.recentSupport,
      observationIds: clusterRows.map((entry) => entry.row.id),
      rangeMin: sorted[best.left].bpm,
      rangeMax: sorted[best.right].bpm,
      autoEligible: true,
    };
  }

  let strongest = eligible[0];
  for (let i = 1; i < eligible.length; i++) {
    const candidate = eligible[i];
    if (
      candidate.candidateBpm > strongest.candidateBpm ||
      (candidate.candidateBpm === strongest.candidateBpm &&
        candidate.observedAt.getTime() > strongest.observedAt.getTime())
    ) {
      strongest = candidate;
    }
  }
  return {
    value: Math.round(strongest.candidateBpm),
    tier: 'SINGLE_HIGH_QUALITY',
    supportCount: 1,
    observationIds: [strongest.id],
    rangeMin: strongest.candidateBpm,
    rangeMax: strongest.candidateBpm,
    autoEligible: false,
  };
}

export function shouldApplyLthrAutoUpdate(
  currentAutoValue: number | null | undefined,
  estimate: LthrEstimate,
): boolean {
  if (estimate.tier === 'VERIFIED_TEST') {
    return (
      currentAutoValue == null ||
      Math.abs(estimate.value - currentAutoValue) > 1
    );
  }
  if (!estimate.autoEligible) return false;
  if (currentAutoValue == null) return estimate.supportCount >= 2;
  const delta = estimate.value - currentAutoValue;
  if (delta <= 1) return false;
  if (delta <= 5) return estimate.supportCount >= 2;
  return estimate.supportCount >= 3;
}
