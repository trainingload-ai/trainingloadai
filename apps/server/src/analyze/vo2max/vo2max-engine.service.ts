import { Injectable, Logger } from '@nestjs/common';
import { clamp, round } from 'lodash';
import { VDOT_MAX, VDOT_MIN } from '@shared/vdot';
import type { SensorData } from '../analyze.interface';
import {
  estimateVo2maxCycling,
  estimateVo2maxRunByHeartRate,
  getVdotFromRace,
  getVdotFromRecords,
} from '@/algorithm/vo2max';

export const MIN_RUN_VO2MAX_DURATION_SEC = 600;
export const MIN_RUN_VO2MAX_AVG_SPEED_MPS = 1.67;
export const MIN_RUN_VO2MAX_HR_RATIO = 0.65;
export const MAX_RUN_VO2MAX_HR_RATIO = 0.95;

@Injectable()
export class Vo2MaxEngineService {
  private readonly logger = new Logger(Vo2MaxEngineService.name);

  /**
   * Running VO2max estimation entry point (pure calculation; persistence happens in task/post).
   */
  calculateRunActivityVo2Max(
    effectiveDistance: number,
    durationSec: number,
    avgSpeed: number,
    avgHeartRate: number,
    records: SensorData[],
    context: {
      MHR?: number;
      vo2maxCorrectionFactor?: number;
    },
  ) {
    const vo2maxVdotByHr = this.estimateVo2MaxByHeartRate(
      avgSpeed,
      context?.MHR,
      avgHeartRate,
      durationSec,
    );

    const vdotFromRecords =
      records && records.length > 0
        ? getVdotFromRecords(records)
        : getVdotFromRace(effectiveDistance, durationSec);
    const correctionFactor = context?.vo2maxCorrectionFactor ?? 1.0;
    const vo2maxVdotByFactor =
      vo2maxVdotByHr > 0
        ? clamp(round(vo2maxVdotByHr * correctionFactor, 2), VDOT_MIN, VDOT_MAX)
        : 0;
    this.logger.log(
      `[vo2max] estimated hr=${vo2maxVdotByHr} race=${vdotFromRecords} factor=${vo2maxVdotByFactor}`,
    );
    return {
      vo2maxVdotByHr,
      vo2maxVdotByRace: vdotFromRecords,
      vo2maxVdotByFactor,
      vo2maxCorrectionFactor: correctionFactor,
    };
  }

  /**
   * Cycling VO2max estimation entry point (based on MAP derived from MMP5 and body weight).
   */
  calculateCyclingActivityVo2Max(map?: number, weight?: number) {
    return map && weight ? estimateVo2maxCycling(map, weight) : 0;
  }

  /**
   * Estimate running VO2max from average speed and steady-state %HRmax.
   * Enforces minimum duration (>=10 min), minimum running speed (>=1.67 m/s),
   * and valid steady-state HR ratio (0.65..0.95) to avoid walk/stop-and-go pollution.
   */
  private estimateVo2MaxByHeartRate(
    avgSpeed: number,
    maxHr?: number,
    avgHr?: number,
    durationSec?: number,
  ): number {
    if (
      !maxHr ||
      !Number.isFinite(maxHr) ||
      maxHr <= 0 ||
      !avgHr ||
      !Number.isFinite(avgHr) ||
      avgHr <= 0 ||
      !Number.isFinite(avgSpeed) ||
      avgSpeed < MIN_RUN_VO2MAX_AVG_SPEED_MPS ||
      !Number.isFinite(durationSec) ||
      (durationSec ?? 0) < MIN_RUN_VO2MAX_DURATION_SEC
    ) {
      return 0;
    }

    const hrRatio = avgHr / maxHr;
    if (
      hrRatio < MIN_RUN_VO2MAX_HR_RATIO ||
      hrRatio > MAX_RUN_VO2MAX_HR_RATIO
    ) {
      return 0;
    }

    const speedMmin = avgSpeed * 60;
    const vo2max = estimateVo2maxRunByHeartRate({
      speedMmin,
      maxHrPercent: round(hrRatio, 2),
    });
    return vo2max || 0;
  }
}
