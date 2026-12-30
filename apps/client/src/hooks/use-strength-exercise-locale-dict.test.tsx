import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StrengthExerciseLocaleDict } from "@shared/strength-exercise-localization";
import { useStrengthExerciseLocaleDict } from "./use-strength-exercise-locale-dict";

const mocks = vi.hoisted(() => ({
  activeLocale: "fr",
  cache: new Map<string, StrengthExerciseLocaleDict>(),
  load: vi.fn<(locale: string) => Promise<StrengthExerciseLocaleDict>>(),
}));

vi.mock("next-intl", () => ({
  useLocale: () => mocks.activeLocale,
}));

vi.mock("@shared/strength-exercise-localization", () => ({
  normalizeStrengthExerciseLocale: (locale?: string) =>
    (locale ?? "en").toLowerCase(),
  getCachedStrengthExerciseLocaleDict: (locale: string) =>
    mocks.cache.get(locale),
  loadStrengthExerciseLocaleDict: (locale: string) => mocks.load(locale),
  localizeStrengthExerciseName: (
    exercise: { name: string },
    _locale: string,
    dict?: StrengthExerciseLocaleDict,
  ) => dict?.[exercise.name]?.name ?? exercise.name,
}));

beforeEach(() => {
  mocks.activeLocale = "fr";
  mocks.cache.clear();
  mocks.load.mockReset();
});

describe("useStrengthExerciseLocaleDict (P2-6)", () => {
  it("never leaks stale previous-locale dictionary on locale switch or load failure", async () => {
    const frDict: StrengthExerciseLocaleDict = {
      barbell_bench_press: { name: "Développé couché barre" },
    };
    const deDict: StrengthExerciseLocaleDict = {
      barbell_bench_press: { name: "Bankdrücken mit Langhantel" },
    };

    let resolveDe!: (dict: StrengthExerciseLocaleDict) => void;
    mocks.load.mockImplementation((locale) => {
      if (locale === "fr") {
        mocks.cache.set("fr", frDict);
        return Promise.resolve(frDict);
      }
      if (locale === "de") {
        return new Promise<StrengthExerciseLocaleDict>((resolve) => {
          resolveDe = (d) => {
            mocks.cache.set("de", d);
            resolve(d);
          };
        });
      }
      return Promise.reject(new Error("shard load failed"));
    });

    const { result, rerender } = renderHook(
      ({ loc }: { loc?: string }) => useStrengthExerciseLocaleDict(loc),
      { initialProps: { loc: "fr" } },
    );

    await waitFor(() => expect(result.current).toEqual(frDict));

    // Switch to "de" while loading -> must immediately be undefined (not frDict)
    rerender({ loc: "de" });
    expect(result.current).toBeUndefined();

    // Switch to "ja" which rejects -> must stay undefined (never leak frDict or deDict)
    rerender({ loc: "ja" });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current).toBeUndefined();

    // Even if in-flight "de" resolves later after unmount/switch, "ja" stays undefined
    await act(async () => {
      resolveDe(deDict);
      await Promise.resolve();
    });
    expect(result.current).toBeUndefined();

    // Switching back to cached "de" returns deDict immediately
    rerender({ loc: "de" });
    expect(result.current).toEqual(deDict);
  });
});
