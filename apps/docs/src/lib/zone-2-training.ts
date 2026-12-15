import { cogganZones } from "./ftp-field";
import {
  calculateZone2FromLthr,
  calculateZone2FromMaxHr,
} from "./zone-2-heart-rate";
import { powerZonesHref } from "./zone-tool-links";

export const GUIDE_SPORTS = ["cycling", "running"] as const;
export const GUIDE_METHODS = {
  cycling: ["lthr", "maxHr", "ftp"],
  running: ["lthr", "maxHr"],
} as const;
export type GuideSport = (typeof GUIDE_SPORTS)[number];
export type GuideMethod = (typeof GUIDE_METHODS)[GuideSport][number];

export const QUICK_INPUTS = {
  lthr: { initial: "168", min: 50, max: 250 },
  maxHr: { initial: "185", min: 50, max: 250 },
  ftp: { initial: "250", min: 10, max: 2000 },
} as const;

export function zone2Preview(
  sport: GuideSport,
  method: GuideMethod,
  raw: string,
) {
  const { min, max } = QUICK_INPUTS[method];
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || value < min || value > max) return null;

  if (method === "ftp") {
    if (sport !== "cycling") return null;
    // Preview the printed percentage band. The full table fills integer gaps.
    const zone = cogganZones(value)?.find((row) => row.id === "z2");
    if (zone?.minWatts == null || zone.maxWatts == null) return null;
    return {
      low: zone.minWatts,
      high: zone.maxWatts,
      href: powerZonesHref("", value, "COGGAN"),
    };
  }

  const zone =
    method === "lthr"
      ? calculateZone2FromLthr(value)
      : calculateZone2FromMaxHr(value);
  if (!zone) return null;

  // Friel's run table starts at 85%. Both sports share the 90% Z3 edge.
  const low =
    method === "lthr" && sport === "running"
      ? Math.round((value * 85) / 100)
      : zone.bpmMin;
  const query = new URLSearchParams({ model: method, [method]: String(value) });
  return {
    low,
    // Multiply whole numbers first. At 165 or 175 bpm, 0.7 × max HR
    // would otherwise land just below the exact half-beat boundary.
    high:
      method === "maxHr"
        ? Math.round((value * zone.percentMax) / 100) - 1
        : zone.bpmMax,
    href: `/zone-2-heart-rate-calculator?${query}`,
  };
}
