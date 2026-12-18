import { describe, expect, it } from "vitest";
import {
  getExternalWorkoutProviderVisual,
  normalizeExternalWorkoutProviderKey,
  resolveExternalWorkoutOriginVisual,
} from "./external-workout-origin";

describe("external workout origin registry", () => {
  it("resolves known third-party providers and aliases with brand logos and rail tones", () => {
    expect(normalizeExternalWorkoutProviderKey("intervals-icu")).toBe(
      "intervals_icu",
    );
    expect(normalizeExternalWorkoutProviderKey("Garmin Connect")).toBe("garmin");
    expect(normalizeExternalWorkoutProviderKey("Training Peaks")).toBe(
      "trainingpeaks",
    );

    const intervals = getExternalWorkoutProviderVisual("intervals_icu");
    expect(intervals.displayName).toBe("Intervals.icu");
    expect(intervals.logoProvider).toBe("intervals_icu");
    expect(intervals.railClassName).toContain("bg-palette-rose-500/65");

    const garmin = getExternalWorkoutProviderVisual("garmin_china");
    expect(garmin.displayName).toBe("Garmin");
    expect(garmin.logoProvider).toBe("garmin");
    expect(garmin.railClassName).toContain("bg-palette-sky-500/65");

    const wahoo = getExternalWorkoutProviderVisual("wahoo");
    expect(wahoo.displayName).toBe("Wahoo");
    expect(wahoo.logoProvider).toBe("wahoo");
    expect(wahoo.railClassName).toContain("bg-palette-blue-500/65");

    const tp = getExternalWorkoutProviderVisual("trainingpeaks");
    expect(tp.displayName).toBe("TrainingPeaks");
    expect(tp.monogram).toBe("TP");
    expect(tp.railClassName).toContain("bg-palette-indigo-500/65");
  });

  it("provides a neutral fallback for unknown future providers and returns null for local workouts", () => {
    const future = getExternalWorkoutProviderVisual("FinalSurge");
    expect(future.displayName).toBe("FinalSurge");
    expect(future.logoProvider).toBeNull();
    expect(future.railClassName).toContain("bg-palette-zinc-400/70");

    expect(
      resolveExternalWorkoutOriginVisual({ origin: "TRAININGLOADAI" }),
    ).toBeNull();
    expect(resolveExternalWorkoutOriginVisual({ origin: undefined })).toBeNull();

    const aiVisual = resolveExternalWorkoutOriginVisual({
      origin: "EXTERNAL_AI",
    });
    expect(aiVisual?.isExternalAi).toBe(true);
    expect(aiVisual?.railClassName).toContain("bg-palette-zinc-400/70");
  });
});
