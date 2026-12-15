import { describe, expect, it } from "vitest";
import { buildPaceBand } from "./pace-band";

const marathon = {
  distanceKm: 42.195,
  goalSec: 12600,
  intervalKm: 1.609344,
  splitPct: -2,
  cushionSec: 0,
};

describe("race wristband", () => {
  it("integrates the linear pace across partial miles and measures both halves", () => {
    const result = buildPaceBand(marathon)!;
    expect(result.rows).toHaveLength(27);
    expect(result.firstHalfSec).toBe(6363);
    expect(result.secondHalfSec).toBe(6237);
    expect(result.rows[0].elapsedSec).toBe(490);
    expect(result.rows.at(-1)).toMatchObject({ km: 42.195, elapsedSec: 12600 });
    expect(result.rows.at(-1)?.splitSec).toBe(103);
  });
});

it.each([
  { distanceKm: 0.999 },
  { distanceKm: 201 },
  { distanceKm: NaN },
  { intervalKm: 0.2 },
  { intervalKm: Infinity },
  { splitPct: NaN },
  { splitPct: -8.1 },
  { splitPct: 8.1 },
  { goalSec: 6329 },
  { goalSec: 37976 },
  { cushionSec: 601 },
  { cushionSec: -1 },
  { cushionSec: 1.5 },
  { goalSec: 7400.2 },
])("rejects invalid inputs %o before allocating splits", (invalid) => {
  expect(buildPaceBand({ ...marathon, ...invalid })).toBeNull();
});

it("applies the one-minute floor even to a race shorter than a checkpoint", () => {
  const band = buildPaceBand({
    ...marathon,
    distanceKm: 1,
    intervalKm: 5,
    goalSec: 150,
    cushionSec: 600,
  });
  expect(band?.rows).toEqual([{ km: 1, elapsedSec: 60, splitSec: 60 }]);
});

it("keeps a final fraction and avoids extra rows at exact mile markers", () => {
  expect(
    buildPaceBand({ ...marathon, distanceKm: 16.09344, goalSec: 4500 })?.rows,
  ).toHaveLength(10);
  const band = buildPaceBand({
    ...marathon,
    distanceKm: 6.25,
    goalSec: 1875,
    splitPct: 0,
    intervalKm: 2,
  });
  expect(band?.rows.map((r) => r.elapsedSec)).toEqual([600, 1200, 1800, 1875]);
});

it.each([-8, -1.5, 0, 2, 8])(
  "maintains integer totals across 200 km at %i",
  (splitPct) => {
    for (const intervalKm of [1, 2, 5, 1.609344]) {
      const band = buildPaceBand({
        distanceKm: 200,
        goalSec: 180000,
        splitPct,
        cushionSec: 59,
        intervalKm,
      })!;
      expect(band.rows.length).toBe(
        intervalKm === 1.609344 ? 125 : 200 / intervalKm,
      );
      expect(band.rows.at(-1)?.elapsedSec).toBe(179941);
      expect(band.rows.reduce((total, row) => total + row.splitSec, 0)).toBe(
        179941,
      );
      expect(
        band.rows.every(
          (row) => Number.isInteger(row.elapsedSec) && row.splitSec > 0,
        ),
      ).toBe(true);
      if (splitPct > 0)
        expect(band.firstHalfSec).toBeLessThan(band.secondHalfSec);
    }
  },
);

it.each([
  [-7, 1553],
  [-6.999999999999999, 1552],
  [-7.000000000000001, 1553],
  [7, 1448],
  [7.000000000000001, 1447],
  [6.999999999999999, 1448],
])(
  "rounds half seconds up without moving nearby targets at %s%%",
  (splitPct, first) => {
    for (const cushionSec of [0, 30]) {
      const band = buildPaceBand({
        distanceKm: 10,
        intervalKm: 1,
        goalSec: 3000 + cushionSec,
        splitPct,
        cushionSec,
      })!;
      expect(band.firstHalfSec).toBe(first);
      expect(band.rows[4].elapsedSec).toBe(first);
      expect(band.secondHalfSec).toBe(3000 - first);
      expect(band.rows.at(-1)?.elapsedSec).toBe(3000);
      expect(band.rows.reduce((sum, row) => sum + row.splitSec, 0)).toBe(3000);
    }
  },
);

it.each([
  [9.999999, 1553],
  [10, 1553],
  [10.000001, 1552],
])(
  "resolves the 5 km rounding threshold on a %s km course",
  (distanceKm, elapsed) => {
    const band = buildPaceBand({
      distanceKm,
      goalSec: 3000,
      splitPct: -7,
      intervalKm: 5,
      cushionSec: 0,
    })!;
    expect(band.rows[0].elapsedSec).toBe(elapsed);
    expect(band.firstHalfSec).toBe(1553);
    expect(band.rows.at(-1)?.km).toBe(distanceKm);
  },
);
