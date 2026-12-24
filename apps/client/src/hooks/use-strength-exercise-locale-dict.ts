"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale } from "next-intl";
import {
  getCachedStrengthExerciseLocaleDict,
  loadStrengthExerciseLocaleDict,
  localizeStrengthExerciseName,
  normalizeStrengthExerciseLocale,
  type StrengthExerciseLocaleDict,
} from "@shared/strength-exercise-localization";

/**
 * Lazily loads and caches the per-locale strength exercise dictionary shard
 * without inflating MAIN_SHELL_INTL_PATHS.
 */
export function useStrengthExerciseLocaleDict(
  localeOverride?: string,
): StrengthExerciseLocaleDict | undefined {
  const activeLocale = useLocale();
  const normalized = normalizeStrengthExerciseLocale(
    localeOverride ?? activeLocale,
  );
  const [dict, setDict] = useState<StrengthExerciseLocaleDict | undefined>(() =>
    getCachedStrengthExerciseLocaleDict(normalized),
  );

  useEffect(() => {
    const cached = getCachedStrengthExerciseLocaleDict(normalized);
    if (cached) {
      setDict(cached);
      return;
    }
    let cancelled = false;
    void loadStrengthExerciseLocaleDict(normalized)
      .then((loaded) => {
        if (!cancelled) setDict(loaded);
      })
      .catch(() => {
        // Fallback to built-in EN/ZH names if shard fetch fails.
      });
    return () => {
      cancelled = true;
    };
  }, [normalized]);

  return dict;
}

export function useLocalizedStrengthExerciseName(localeOverride?: string) {
  const activeLocale = useLocale();
  const locale = localeOverride ?? activeLocale;
  const dict = useStrengthExerciseLocaleDict(locale);

  return useCallback(
    (exercise: { exerciseCode?: string | null; name: string }) =>
      localizeStrengthExerciseName(exercise, locale, dict),
    [locale, dict],
  );
}
