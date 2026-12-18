const ZONE_NAMES: Record<string, string> = {
  "Z1 Recovery": "recovery",
  "Z2 Aerobic": "aerobic",
  "Z3 Tempo": "tempo",
  "Z4 SubThreshold": "subThreshold",
  "Z5a SuperThreshold": "superThreshold",
  "Z5b AerobicCapacity": "aerobicCapacity",
  "Z5c AnaerobicCapacity": "anaerobicCapacity",
  Easy: "easyIntensity",
  Moderate: "moderateIntensity",
  Threshold: "thresholdIntensity",
  Interval: "intervalIntensity",
  Repetition: "repetitionIntensity",
  "Recovery/Walking": "recoveryWalking",
  Endurance: "endurance",
  Tempo: "tempo",
  "High Intensity": "highIntensity",
  VO2: "vo2",
  "Anaerobic Capacity": "anaerobicCapacity",
  "Active Recovery": "activeRecovery",
  "VO2 Max": "vo2",
  Anaerobic: "anaerobic",
  Neuromuscular: "neuromuscular",
  "Z1 Easy (E)": "easy",
  "Z2 Marathon (M)": "marathon",
  "Z3 Threshold (T)": "threshold",
  "Z4 Interval (I)": "interval",
  "Z5 Repetition (R)": "repetition",
  "Z1 Super Oxygen Run": "superOxygen",
  "Z2 Slow Run": "slow",
  "Z3 Moderate Run": "moderate",
  "Z4 Fast Run": "fast",
  "Z5 Competition/Sprint": "sprint",
};

export function getZoneNameKey(name: string) {
  return Object.prototype.hasOwnProperty.call(ZONE_NAMES, name)
    ? ZONE_NAMES[name]
    : undefined;
}

/** Resolved API bounds are seconds per meter, ordered fastest to slowest. */
export function formatZonePaceRange(
  zone: { min?: number; max?: number },
  sport: "RUN" | "SWIM",
  systemUnit: "metric" | "imperial" = "metric",
) {
  const distanceMeters =
    sport === "SWIM"
      ? systemUnit === "imperial"
        ? 91.44
        : 100
      : systemUnit === "imperial"
        ? 1609.344
        : 1000;
  const format = (value?: number) => {
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0)
      return null;
    const seconds = Math.round(value * distanceMeters);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  };
  const fast = format(zone.min);
  const slow = format(zone.max);
  if (fast && slow) return `${fast}–${slow}`;
  if (fast) return `≥ ${fast}`;
  if (slow) return `≤ ${slow}`;
  return "—";
}

/** Heart rate and power are absolute bpm / watts; zero is a valid bound. */
export function formatNumericZoneRange(
  zone: { min?: number; max?: number },
  previousZone?: { min?: number; max?: number },
) {
  const toInt = (value?: number) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0
      ? Math.round(value)
      : null;
  let minInt = toInt(zone.min);
  const maxInt = toInt(zone.max);
  const prevMaxInt = toInt(previousZone?.max);
  // Close 1-unit rounding gaps between adjacent integer zones (e.g. 174 -> 176 leaves 175 orphaned).
  if (
    minInt !== null &&
    prevMaxInt !== null &&
    minInt > prevMaxInt + 1 &&
    minInt - prevMaxInt <= 2 &&
    (maxInt === null || prevMaxInt + 1 <= maxInt)
  ) {
    minInt = prevMaxInt + 1;
  }
  const min = minInt !== null ? String(minInt) : null;
  const max = maxInt !== null ? String(maxInt) : null;
  if (min !== null && max !== null) return `${min}–${max}`;
  if (min !== null) return `≥ ${min}`;
  if (max !== null) return `≤ ${max}`;
  return "—";
}
