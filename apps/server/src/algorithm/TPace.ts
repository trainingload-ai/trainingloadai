import { thresholdSpeedFromVdot } from '@shared/vdot';

export function computeTPaceSecPerKm(vo2max: number): number {
  const speedMps = thresholdSpeedFromVdot(vo2max);
  return speedMps ? 1000.0 / speedMps : 0;
}
