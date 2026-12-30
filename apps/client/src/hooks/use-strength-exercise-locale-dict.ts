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
  const cached = getCachedStrengthExerciseLocaleDict(normalized);
  const [loadedState, setLoadedState] = useState<{
    locale: string;
    dict: StrengthExerciseLocaleDict;
  } | null>(() => (cached ? { locale: normalized, dict: cached } : null));

  useEffect(() => {
    const hit = getCachedStrengthExerciseLocaleDict(normalized);
    if (hit) {
      setLoadedState({ locale: normalized, dict: hit });
      return;
    }
    let cancelled = false;
    void loadStrengthExerciseLocaleDict(normalized)
      .then((loaded) => {
        if (!cancelled) {
          setLoadedState({ locale: normalized, dict: loaded });
        }
      })
      .catch(() => {
        // Fallback to built-in EN/ZH names if shard fetch fails.
      });
    return () => {
      cancelled = true;
    };
  }, [normalized]);

  if (cached) return cached;
  return loadedState?.locale === normalized ? loadedState.dict : undefined;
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
