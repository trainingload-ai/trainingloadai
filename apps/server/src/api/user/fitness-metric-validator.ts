import { MetricSource, SportType, UserFitnessMetricType } from '@prisma/client';

export type FitnessMetricValidationContext = Partial<
  Record<UserFitnessMetricType, number | null | undefined>
> & {
  /** Optional effective source per reference metric (MANUAL vs AUTO/ESTIMATED). */
  sources?: Partial<Record<UserFitnessMetricType, string | null | undefined>>;
};

export type FitnessMetricCandidate = {
  type: UserFitnessMetricType;
  value: number;
  value2?: number | null;
  sport?: SportType | null;
  source?: string | null;
};

export type FitnessMetricValidationResult =
  | { valid: true }
  | { valid: false; reason: string };

export const AUTO_MAX_HR_CEILING = 210;

export type FitnessMetricValidationOptions = {
  /** 自动推算需要必要参照；手动/外部实测允许独立建档。 */
  requireReferenceMetrics?: boolean;
};

/**
 * 体能阈值写入前的统一保护。
 *
 * 绝对上下限故意保持宽松，只负责排除不可能/明显错误的数据；真正的
 * 保护来自同一生理系统内的相对关系校验。
 */
export function validateFitnessMetricCandidate(
  candidate: FitnessMetricCandidate,
  context: FitnessMetricValidationContext = {},
  options: FitnessMetricValidationOptions = {},
): FitnessMetricValidationResult {
  const { type, value } = candidate;
  if (!Number.isFinite(value)) return invalid('value_not_finite');
  const bounds = intrinsicBounds(type, candidate.sport);
  if (bounds && (value < bounds.min || value > bounds.max)) {
    return invalid(`outside_intrinsic_range:${bounds.min}-${bounds.max}`);
  }
  if (candidate.value2 !== undefined && candidate.value2 !== null) {
    if (!Number.isFinite(candidate.value2)) {
      return invalid('value2_not_finite');
    }
    const secondary = intrinsicSecondaryBounds(type, candidate.sport);
    if (
      secondary &&
      (candidate.value2 < secondary.min || candidate.value2 > secondary.max)
    ) {
      return invalid(
        `value2_outside_intrinsic_range:${secondary.min}-${secondary.max}`,
      );
    }
  }
  if (
    type === UserFitnessMetricType.CS &&
    candidate.sport === SportType.RUN &&
    candidate.source === MetricSource.AUTO &&
    value < 1.8
  ) {
    return invalid('auto_running_cs_below_minimum:1.8');
  }
  if (
    type === UserFitnessMetricType.MAX_HR &&
    (candidate.source === MetricSource.AUTO ||
      candidate.source === MetricSource.ESTIMATED) &&
    value > AUTO_MAX_HR_CEILING
  ) {
    return invalid(`auto_max_hr_above_maximum:${AUTO_MAX_HR_CEILING}`);
  }

  const candidateIsManual = candidate.source === MetricSource.MANUAL;
  const resolveReference = (refType: UserFitnessMetricType): number | null => {
    const val = positive(context[refType]);
    if (val === null) return null;
    if (
      candidateIsManual &&
      isAutoOrEstimatedSource(context.sources?.[refType])
    ) {
      return null;
    }
    return val;
  };

  const maxHr = resolveReference(UserFitnessMetricType.MAX_HR);
  const restingHr = resolveReference(UserFitnessMetricType.RESTING_HR);
  const lthr = resolveReference(UserFitnessMetricType.LTHR);
  const cp = resolveReference(UserFitnessMetricType.CP);
  const ftp = resolveReference(UserFitnessMetricType.FTP);
  const pMax = resolveReference(UserFitnessMetricType.P_MAX);

  if (type === UserFitnessMetricType.LTHR) {
    if (options.requireReferenceMetrics && !maxHr) {
      return invalid('max_hr_required_for_lthr');
    }
    if (restingHr && value < restingHr + 20) {
      return invalid('lthr_too_close_to_resting_hr');
    }
    if (maxHr && (value < maxHr * 0.65 || value > maxHr * 0.98)) {
      return invalid('lthr_not_consistent_with_max_hr');
    }
  }

  if (type === UserFitnessMetricType.MAX_HR) {
    if (restingHr && value < restingHr + 40) {
      return invalid('max_hr_too_close_to_resting_hr');
    }
    if (lthr && value < lthr / 0.98) {
      return invalid('max_hr_below_lthr');
    }
  }

  if (type === UserFitnessMetricType.RESTING_HR) {
    if (maxHr && value > maxHr - 40) {
      return invalid('resting_hr_too_close_to_max_hr');
    }
    if (lthr && value > lthr - 20) {
      return invalid('resting_hr_too_close_to_lthr');
    }
  }

  if (type === UserFitnessMetricType.AET_HR) {
    if (restingHr && value < restingHr + 15) {
      return invalid('aet_hr_too_close_to_resting_hr');
    }
    if (lthr && value >= lthr) return invalid('aet_hr_not_below_lthr');
  }

  if (type === UserFitnessMetricType.CP && ftp) {
    const ratio = ftp / value;
    if (ratio < 0.75 || ratio > 1.1) {
      return invalid('cp_not_consistent_with_ftp');
    }
  }
  if (type === UserFitnessMetricType.FTP && cp) {
    const ratio = value / cp;
    if (ratio < 0.75 || ratio > 1.1) {
      return invalid('ftp_not_consistent_with_cp');
    }
  }
  if (type === UserFitnessMetricType.P_MAX) {
    const thresholdPower = Math.max(cp ?? 0, ftp ?? 0);
    if (thresholdPower > 0 && value < thresholdPower) {
      return invalid('pmax_below_threshold_power');
    }
  }
  if (
    (type === UserFitnessMetricType.CP || type === UserFitnessMetricType.FTP) &&
    pMax &&
    value > pMax
  ) {
    return invalid('threshold_power_above_pmax');
  }

  // TP and CS are independently updated and may use different evidence windows.
  // Validate their own bounds without requiring the other metric to change.
  return { valid: true };
}

function intrinsicBounds(
  type: UserFitnessMetricType,
  sport?: SportType | null,
): { min: number; max: number } | null {
  switch (type) {
    case UserFitnessMetricType.CP:
    case UserFitnessMetricType.FTP:
      return { min: 30, max: 2000 };
    case UserFitnessMetricType.P_MAX:
      return { min: 50, max: 3000 };
    case UserFitnessMetricType.W_PRIME:
      return { min: 500, max: 100_000 };
    case UserFitnessMetricType.MAX_HR:
      return { min: 80, max: 240 };
    case UserFitnessMetricType.RESTING_HR:
      return { min: 25, max: 120 };
    case UserFitnessMetricType.LTHR:
      return { min: 70, max: 230 };
    case UserFitnessMetricType.AET_HR:
      return { min: 50, max: 220 };
    case UserFitnessMetricType.CS:
    case UserFitnessMetricType.TP:
      return sport === SportType.SWIM
        ? { min: 0.3, max: 3 }
        : { min: 0.3, max: 12 };
    case UserFitnessMetricType.AET_PACE:
      // Stored in seconds per kilometer (e.g. 300 = 5:00/km); rejects m/s values like 3.333.
      return { min: 120, max: 1200 };
    case UserFitnessMetricType.VO2_MAX:
      return { min: 10, max: 100 };
    default:
      return null;
  }
}

function intrinsicSecondaryBounds(
  type: UserFitnessMetricType,
  sport?: SportType | null,
): { min: number; max: number } | null {
  switch (type) {
    case UserFitnessMetricType.CP:
      // W' in Joules
      return { min: 500, max: 100_000 };
    case UserFitnessMetricType.CS:
      // D' in meters, bounded per sport
      if (sport === SportType.RUN) {
        return { min: 10, max: 450 };
      }
      if (sport === SportType.SWIM) {
        return { min: 0, max: 150 };
      }
      return { min: 10, max: 2000 };
    default:
      return null;
  }
}

function isAutoOrEstimatedSource(source: string | null | undefined): boolean {
  return source === MetricSource.AUTO || source === MetricSource.ESTIMATED;
}

export function formatFitnessMetricValidationError(args: {
  type: UserFitnessMetricType;
  value: number;
  reason: string;
  context?: FitnessMetricValidationContext;
}): string {
  const { type, value, reason, context } = args;
  const refDetails: string[] = [];
  const describeRef = (refType: UserFitnessMetricType, unit: string): void => {
    const refVal = positive(context?.[refType]);
    if (refVal === null) return;
    const refSource = context?.sources?.[refType];
    const sourceLabel = refSource ? `${refSource} ` : '';
    refDetails.push(`${sourceLabel}${refType}=${refVal} ${unit}`);
  };
  if (reason === 'ftp_not_consistent_with_cp') {
    describeRef(UserFitnessMetricType.CP, 'W');
  } else if (reason === 'cp_not_consistent_with_ftp') {
    describeRef(UserFitnessMetricType.FTP, 'W');
  } else if (
    reason === 'lthr_not_consistent_with_max_hr' ||
    reason === 'resting_hr_too_close_to_max_hr'
  ) {
    describeRef(UserFitnessMetricType.MAX_HR, 'bpm');
  } else if (
    reason === 'lthr_too_close_to_resting_hr' ||
    reason === 'max_hr_too_close_to_resting_hr' ||
    reason === 'aet_hr_too_close_to_resting_hr'
  ) {
    describeRef(UserFitnessMetricType.RESTING_HR, 'bpm');
  } else if (
    reason === 'max_hr_below_lthr' ||
    reason === 'resting_hr_too_close_to_lthr' ||
    reason === 'aet_hr_not_below_lthr'
  ) {
    describeRef(UserFitnessMetricType.LTHR, 'bpm');
  } else if (reason === 'threshold_power_above_pmax') {
    describeRef(UserFitnessMetricType.P_MAX, 'W');
  } else if (reason === 'pmax_below_threshold_power') {
    describeRef(UserFitnessMetricType.CP, 'W');
    describeRef(UserFitnessMetricType.FTP, 'W');
  }
  const suffix =
    refDetails.length > 0 ? ` (conflicts with ${refDetails.join(', ')})` : '';
  return `Invalid fitness metric ${type}=${value}: ${reason}${suffix}`;
}

function positive(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : null;
}

function invalid(reason: string): FitnessMetricValidationResult {
  return { valid: false, reason };
}
