"use client";

import { formatValue } from "@/hooks/useFormatterBySettings";
import type {
  FitnessStatusLayoutItem,
  FitnessStatusMetricKey,
} from "@/hooks/useFitnessStatusConfig";
import {
  classifyAcRatioZone,
  classifyIntensityZone,
  classifyMonotonyZone,
  classifyTsbZone,
} from "./fitness-thresholds";

export function parseFitnessStatusLayout(
  raw: string,
  validKeys: readonly FitnessStatusMetricKey[],
): FitnessStatusLayoutItem[] | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;

    const validKeySet = new Set(validKeys);
    const validSpans = new Set([1, 2, 4]);

    const seen = new Set<string>();
    const result: FitnessStatusLayoutItem[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      const rawKey = record.key;
      const rawSpan = record.span;
      if (
        typeof rawKey !== "string" ||
        !validKeySet.has(rawKey as FitnessStatusMetricKey)
      ) {
        continue;
      }
      if (typeof rawSpan !== "number" || !validSpans.has(rawSpan)) continue;
      const key = rawKey as FitnessStatusMetricKey;
      const span = rawSpan as FitnessStatusLayoutItem["span"];
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ key, span });
    }

    // An explicit empty array is a valid user layout: the editor allows every
    // status card to be removed. Only malformed or missing settings fall back
    // to the default layout. Treating `[]` as invalid made a saved empty grid
    // silently repopulate after the next hydration.
    if (parsed.length === 0) return [];
    if (result.length === 0) return null;
    if (validKeySet.has("paceZones") && !seen.has("paceZones")) {
      const vo2Index = result.findIndex((item) => item.key === "vo2Max");
      result.splice(vo2Index >= 0 ? vo2Index + 1 : 0, 0, {
        key: "paceZones",
        span: 1,
      });
    }
    return result;
  } catch {
    return null;
  }
}

export function formatW(v: unknown, systemUnit: "metric" | "imperial"): string {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n <= 0) return "-";
  return formatValue(n, "power", systemUnit);
}

export function formatBpm(
  v: unknown,
  systemUnit: "metric" | "imperial",
): string {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n <= 0) return "-";
  return formatValue(n, "heartRate", systemUnit);
}

export function formatPaceSeconds(
  v: unknown,
  systemUnit: "metric" | "imperial",
): string {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n <= 0) return "-";
  return formatValue(n, "paceSeconds", systemUnit);
}

export function getTsbStatus(
  t: (key: string) => string,
  value: number | undefined,
) {
  if (value === undefined || !Number.isFinite(value)) return t("tsb.description");
  const zone = classifyTsbZone(value);
  if (zone === "danger") return t("tsb.status.highRisk");
  return t(`tsb.status.${zone}`);
}

export function getACRatioStatus(
  t: (key: string) => string,
  value: number | undefined,
) {
  if (value === undefined || !Number.isFinite(value))
    return t("acRatio.description");
  const zone = classifyAcRatioZone(value);
  return t(`acRatio.status.${zone}`);
}

export function getMonotonyStatus(
  t: (key: string) => string,
  value: number | undefined,
) {
  const zone = classifyMonotonyZone(value);
  if (zone === "none") return t("monotony.description");
  return t(`monotony.status.${zone}`);
}

export function getIntensityStatus(
  t: (key: string) => string,
  value: number | undefined,
) {
  const zone = classifyIntensityZone(value);
  if (zone === "none") return t("intensity.description");
  return t(`intensity.status.${zone}`);
}
