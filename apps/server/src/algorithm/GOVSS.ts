import { SensorRecord } from '../sensor/sensor-data.service';
import { toMs } from '@/utils';
import { computeGapSpeed } from './gap';
import {
  averageKnownValues,
  computeNormalizedRollingValue,
  resampleObservedValues,
} from './time-series-metrics';

const toTimestampMs = (value: SensorRecord['timestamp']): number =>
  toMs(value) ?? NaN;

/**
 * 计算跑步功率
 * @param weight 体重（千克）
 * @param height 身高（米）
 * @param speed 速度（米/秒）
 * @param slope 坡度（0-100）
 * @param distance 距离（米）
 * @param initialSpeed 初始速度（米/秒）
 * @returns 功率（瓦）
 */
export function computeRunningPower(
  weight: number,
  height: number,
  speed: number,
  slope: number = 0.0,
  distance: number = 0.0,
  initialSpeed: number = 0.0,
): number {
  const Af = 0.2025 * Math.pow(height, 0.725) * Math.pow(weight, 0.425) * 0.266;
  const cAero = (0.5 * 1.2 * 0.9 * Af * Math.pow(speed, 2)) / weight;

  const cKin =
    distance !== 0
      ? (0.5 * (Math.pow(speed, 2) - Math.pow(initialSpeed, 2))) / distance
      : 0.0;

  const cSlope =
    155.4 * Math.pow(slope, 5) -
    30.4 * Math.pow(slope, 4) -
    43.3 * Math.pow(slope, 3) +
    46.3 * Math.pow(slope, 2) +
    19.5 * slope +
    3.6;

  const eff = (0.25 + 0.054 * speed) * (1 - (0.5 * speed) / 8.33);

  return (cAero + cKin + cSlope * eff) * speed * weight;
}

export const GOVSS_ALGORITHM_VERSION = 3;
const GOVSS_SPEED_GRADE_WINDOW_SECONDS = 120;
const GOVSS_POWER_WINDOW_SECONDS = 30;
const MAX_OBSERVATION_GAP_SECONDS = 10;

export interface GOVSSResult {
  lnp: number;
  rtp: number;
  iwf: number;
  govss: number;
  xPace: number;
  algorithmVersion: number;
  gradeMode: 'record' | 'flat';
  coveredSeconds: number;
  gradeCoverageRatio: number;
}

export interface GOVSSOptions {
  gradeMode?: 'record' | 'flat';
}

export const RUNNING_PACE_ESTIMATE = 'RUNNING_PACE_ESTIMATE';
export const RUNNING_PACE_ESTIMATE_VERSION = 1;
export const RUNNING_PACE_ESTIMATE_WINDOW_SECONDS = 30;
export const RUNNING_PACE_MIN_GRADE_COVERAGE_RATIO = 0.8;

export type RunningPaceLoadResult = Pick<
  GOVSSResult,
  'algorithmVersion' | 'gradeMode' | 'coveredSeconds' | 'gradeCoverageRatio'
> & {
  method: 'GOVSS' | typeof RUNNING_PACE_ESTIMATE;
  score: number;
};

type RunningPaceSample = Pick<
  SensorRecord,
  'timestamp' | 'speed' | 'enhancedSpeed' | 'grade'
>;

function buildRunningPaceTimelines(records: RunningPaceSample[]) {
  const timestamps = records.map((record) => toTimestampMs(record.timestamp));
  const speed = resampleObservedValues(
    records.map((record, index) => {
      const rawValue = record.enhancedSpeed ?? record.speed;
      return {
        tMs: timestamps[index],
        value:
          typeof rawValue === 'number' &&
          Number.isFinite(rawValue) &&
          rawValue >= 0
            ? rawValue
            : null,
      };
    }),
    MAX_OBSERVATION_GAP_SECONDS,
  );
  const grade = resampleObservedValues(
    records.map((record, index) => {
      const value = record.grade;
      return {
        tMs: timestamps[index],
        value:
          typeof value === 'number' && Number.isFinite(value) ? value : null,
      };
    }),
    MAX_OBSERVATION_GAP_SECONDS,
  );
  return { speed, grade };
}

export function calculateObservedGradeCoverageRatio(
  records: RunningPaceSample[],
): number {
  const { speed, grade } = buildRunningPaceTimelines(records);
  return gradeCoverageRatioFromTimelines(speed.values, grade.values);
}

function gradeCoverageRatioFromTimelines(
  speedValues: Array<number | null>,
  gradeValues: Array<number | null>,
): number {
  let speedSeconds = 0;
  let gradeSeconds = 0;
  for (let index = 0; index < speedValues.length; index++) {
    if (speedValues[index] == null) continue;
    speedSeconds++;
    if (gradeValues[index] != null) gradeSeconds++;
  }
  return speedSeconds > 0 ? gradeSeconds / speedSeconds : 0;
}

/** Estimate load on the 100 points/hour scale using observed pace and threshold speed. */
export function computeRunningPaceLoadEstimate(
  records: RunningPaceSample[],
  thresholdSpeed: number,
): RunningPaceLoadResult | undefined {
  const { speed, grade } = buildRunningPaceTimelines(records);
  if (
    !speed.coveredSeconds ||
    !Number.isFinite(thresholdSpeed) ||
    thresholdSpeed <= 0
  ) {
    return undefined;
  }

  const gradeCoverageRatio = gradeCoverageRatioFromTimelines(
    speed.values,
    grade.values,
  );
  const gradeMode =
    gradeCoverageRatio >= RUNNING_PACE_MIN_GRADE_COVERAGE_RATIO
      ? 'record'
      : 'flat';
  const equivalentSpeeds =
    gradeMode === 'record'
      ? speed.values.map((value, index) =>
          value == null
            ? null
            : computeGapSpeed(value, grade.values[index] ?? 0),
        )
      : speed.values;
  const normalizedSpeed = computeNormalizedRollingValue(
    equivalentSpeeds,
    RUNNING_PACE_ESTIMATE_WINDOW_SECONDS,
  ).value;
  const speedForLoad = normalizedSpeed || averageKnownValues(equivalentSpeeds);
  const intensity = speedForLoad / thresholdSpeed;
  return {
    method: RUNNING_PACE_ESTIMATE,
    score: (speed.coveredSeconds / 3600) * intensity ** 2 * 100,
    algorithmVersion: RUNNING_PACE_ESTIMATE_VERSION,
    gradeMode,
    coveredSeconds: speed.coveredSeconds,
    gradeCoverageRatio,
  };
}

export function computeGOVSS(
  records: RunningPaceSample[],
  weight: number,
  height: number,
  cv?: number,
  _sampleSec?: number,
  options: GOVSSOptions = {},
): GOVSSResult {
  const timelines = buildRunningPaceTimelines(records ?? []);
  const gradeCoverageRatio = gradeCoverageRatioFromTimelines(
    timelines.speed.values,
    timelines.grade.values,
  );
  const gradeMode = options.gradeMode ?? 'record';
  if (!records || records.length === 0) {
    return {
      lnp: 0,
      rtp: 0,
      iwf: 0,
      govss: 0,
      xPace: 0,
      algorithmVersion: GOVSS_ALGORITHM_VERSION,
      gradeMode,
      coveredSeconds: 0,
      gradeCoverageRatio,
    };
  }

  let total = 0.0;
  let count = 0;
  let lnp = 0;
  let secs = 0;

  // Fixed-size Float64Array ring buffers eliminate O(W) Array.prototype.shift()
  // on every 1Hz sample across multi-day runs while preserving exact floating-point
  // rolling sums.
  const speedRing = new Float64Array(GOVSS_SPEED_GRADE_WINDOW_SECONDS);
  const slopeRing = new Float64Array(GOVSS_SPEED_GRADE_WINDOW_SECONDS);
  const powerRing = new Float64Array(GOVSS_POWER_WINDOW_SECONDS);
  let sgHead = 0;
  let sgLen = 0;
  let pHead = 0;
  let pLen = 0;
  let sumSpeed = 0;
  let sumSlope = 0;
  let sumPower = 0;
  let initialSpeed = 0;

  for (let index = 0; index < timelines.speed.values.length; index++) {
    const speed = timelines.speed.values[index];
    const grade =
      gradeMode === 'flat' ? 0 : (timelines.grade.values[index] ?? null);
    if (speed == null || grade == null) {
      sgHead = 0;
      sgLen = 0;
      pHead = 0;
      pLen = 0;
      sumSpeed = 0;
      sumSlope = 0;
      sumPower = 0;
      initialSpeed = 0;
      continue;
    }

    const slope = grade / 100;
    if (sgLen < GOVSS_SPEED_GRADE_WINDOW_SECONDS) {
      const writeIdx = (sgHead + sgLen) % GOVSS_SPEED_GRADE_WINDOW_SECONDS;
      speedRing[writeIdx] = speed;
      slopeRing[writeIdx] = slope;
      sgLen += 1;
      sumSpeed += speed;
      sumSlope += slope;
    } else {
      sumSpeed += speed - speedRing[sgHead];
      sumSlope += slope - slopeRing[sgHead];
      speedRing[sgHead] = speed;
      slopeRing[sgHead] = slope;
      sgHead = (sgHead + 1) % GOVSS_SPEED_GRADE_WINDOW_SECONDS;
    }
    const speed120 = sumSpeed / sgLen;
    const slope120 = sumSlope / sgLen;
    const watts = computeRunningPower(
      weight,
      height,
      speed120,
      slope120,
      speed120,
      initialSpeed,
    );
    initialSpeed = speed120;

    if (pLen < GOVSS_POWER_WINDOW_SECONDS) {
      const writeIdx = (pHead + pLen) % GOVSS_POWER_WINDOW_SECONDS;
      powerRing[writeIdx] = watts;
      pLen += 1;
      sumPower += watts;
    } else {
      sumPower += watts - powerRing[pHead];
      powerRing[pHead] = watts;
      pHead = (pHead + 1) % GOVSS_POWER_WINDOW_SECONDS;
    }
    const power30 = sumPower / pLen;
    total += Math.pow(power30, 4);
    count++;
  }

  if (count > 0) {
    lnp = Math.pow(total / count, 0.25);
    secs = count;
  }

  let rtp = 0;
  if (cv && cv > 0) {
    rtp = computeRunningPower(weight, height, cv, 0, 0, 0);
  }

  let iwf = 0;
  if (rtp > 0) {
    iwf = lnp / rtp;
  }

  let govss = 0;
  if (rtp > 0) {
    const normWork = lnp * secs;
    const rawGOVSS = normWork * iwf;
    const workInAnHourAtRTP = rtp * 3600;
    govss = workInAnHourAtRTP ? (rawGOVSS / workInAnHourAtRTP) * 100.0 : 0;
  }

  let xPace = 0;
  if (lnp > 0) {
    let low = 0.0;
    let high = 10.0;
    let speed = 0.0;

    const powerHigh = computeRunningPower(weight, height, high, 0, 0, 0);
    if (lnp >= powerHigh) {
      speed = high;
    } else {
      do {
        speed = (low + high) / 2.0;
        const watts = computeRunningPower(weight, height, speed, 0, 0, 0);
        if (Math.abs(watts - lnp) < 0.001) break;
        if (watts < lnp) low = speed;
        else if (watts > lnp) high = speed;
      } while (high - low > 0.01);
    }

    if (speed > 0.01) {
      xPace = 1000.0 / 60.0 / speed;
    }
  }

  return {
    lnp,
    rtp,
    iwf,
    govss,
    xPace,
    algorithmVersion: GOVSS_ALGORITHM_VERSION,
    gradeMode,
    coveredSeconds: secs,
    gradeCoverageRatio,
  };
}
