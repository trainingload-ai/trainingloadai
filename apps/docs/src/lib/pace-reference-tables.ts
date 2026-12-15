import { RACE_DISTANCES_KM } from "./running-pace";

const { half, marathon } = RACE_DISTANCES_KM;

function paceRow(secPerKm: number, checkpoints: number[]) {
  return {
    secPerKm,
    speedKmh: Math.round(36000 / secPerKm) / 10,
    elapsed: checkpoints.map((km) => Math.round(secPerKm * km)),
  };
}

function goals(distanceKm: number, minutes: number[]) {
  const checkpoints =
    distanceKm === marathon ? [5, 10, half, 30, 40] : [5, 10, half];
  return minutes.map((target) => ({
    distanceKm,
    targetSec: target * 60,
    ...paceRow((target * 60) / distanceKm, checkpoints),
  }));
}

export const targetRows = [
  ...goals(marathon, [150, 180, 195, 210, 225, 240, 270, 300]),
  ...goals(half, [90, 105, 120, 135]),
];

export const paceRows = Array.from({ length: 19 }, (_, i) =>
  paceRow(210 + i * 15, [5, 10, half, marathon]),
);
