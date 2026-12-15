import { describe, expect, it } from "vitest";
import { paceRows, targetRows } from "./pace-reference-tables";
import { formatClock } from "./running-pace";

describe("metric pace reference tables", () => {
  it("computes all 12 goals before rounding each checkpoint independently", () => {
    expect(targetRows.map(({ distanceKm, targetSec, secPerKm, speedKmh, elapsed }) =>
      [distanceKm, formatClock(targetSec), formatClock(secPerKm), speedKmh, ...elapsed.map(formatClock)],
    )).toEqual([
      [42.195, "2:30:00", "3:33", 16.9, "17:46", "35:33", "1:15:00", "1:46:39", "2:22:12"],
      [42.195, "3:00:00", "4:16", 14.1, "21:20", "42:40", "1:30:00", "2:07:59", "2:50:38"],
      [42.195, "3:15:00", "4:37", 13.0, "23:06", "46:13", "1:37:30", "2:18:39", "3:04:51"],
      [42.195, "3:30:00", "4:59", 12.1, "24:53", "49:46", "1:45:00", "2:29:18", "3:19:05"],
      [42.195, "3:45:00", "5:20", 11.3, "26:40", "53:19", "1:52:30", "2:39:58", "3:33:18"],
      [42.195, "4:00:00", "5:41", 10.5, "28:26", "56:53", "2:00:00", "2:50:38", "3:47:31"],
      [42.195, "4:30:00", "6:24", 9.4, "32:00", "1:03:59", "2:15:00", "3:11:58", "4:15:57"],
      [42.195, "5:00:00", "7:07", 8.4, "35:33", "1:11:06", "2:30:00", "3:33:18", "4:44:24"],
      [21.0975, "1:30:00", "4:16", 14.1, "21:20", "42:40", "1:30:00"],
      [21.0975, "1:45:00", "4:59", 12.1, "24:53", "49:46", "1:45:00"],
      [21.0975, "2:00:00", "5:41", 10.5, "28:26", "56:53", "2:00:00"],
      [21.0975, "2:15:00", "6:24", 9.4, "32:00", "1:03:59", "2:15:00"],
    ]);
    for (const row of targetRows) {
      expect(row.secPerKm * row.distanceKm).toBeCloseTo(row.targetSec, 8);
    }
  });

  it("matches all 19 speeds and race times using exact half-metre units", () => {
    const speeds = [17.1, 16, 15, 14.1, 13.3, 12.6, 12, 11.4, 10.9, 10.4, 10, 9.6, 9.2, 8.9, 8.6, 8.3, 8, 7.7, 7.5];
    expect(paceRows).toEqual(speeds.map((speedKmh, index) => {
      const secPerKm = 210 + index * 15;
      return {
        secPerKm,
        speedKmh,
        elapsed: [10000, 20000, 42195, 84390].map((halfMetres) =>
          Math.floor((secPerKm * halfMetres + 1000) / 2000)),
      };
    }));
  });
});
