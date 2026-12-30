import {
  findBuiltInStrengthExercise,
  type BuiltInStrengthExercise,
} from "./strength-exercise-catalog";

export const STRENGTH_EXERCISE_LOCALES = [
  "en",
  "zh",
  "zh-hant",
  "ja",
  "ko",
  "de",
  "fr",
  "es",
  "it",
  "pt-BR",
] as const;

export type StrengthExerciseLocale = (typeof STRENGTH_EXERCISE_LOCALES)[number];

export type StrengthExerciseLocaleEntry = {
  readonly name: string;
  readonly aliases?: readonly string[];
};

export type StrengthExerciseLocaleDict = Readonly<
  Record<string, StrengthExerciseLocaleEntry>
>;

const localeCache = new Map<
  StrengthExerciseLocale,
  StrengthExerciseLocaleDict
>();
const inflightLoads = new Map<
  StrengthExerciseLocale,
  Promise<StrengthExerciseLocaleDict>
>();

export function normalizeStrengthExerciseLocale(
  locale: string | null | undefined,
): StrengthExerciseLocale {
  const raw = (locale ?? "en").trim().toLowerCase().replaceAll("_", "-");
  if (
    raw === "zh-hant" ||
    raw.startsWith("zh-hant-") ||
    raw === "zh-tw" ||
    raw === "zh-hk" ||
    raw === "zh-mo"
  ) {
    return "zh-hant";
  }
  if (raw === "zh" || raw.startsWith("zh-")) return "zh";
  if (raw === "ja" || raw.startsWith("ja-")) return "ja";
  if (raw === "ko" || raw.startsWith("ko-")) return "ko";
  if (raw === "de" || raw.startsWith("de-")) return "de";
  if (raw === "fr" || raw.startsWith("fr-")) return "fr";
  if (raw === "es" || raw.startsWith("es-")) return "es";
  if (raw === "it" || raw.startsWith("it-")) return "it";
  if (raw === "pt" || raw.startsWith("pt-")) return "pt-BR";
  return "en";
}

async function importLocaleShard(
  locale: StrengthExerciseLocale,
): Promise<StrengthExerciseLocaleDict> {
  switch (locale) {
    case "zh":
      return (await import("./catalog/locales/zh.json"))
        .default as StrengthExerciseLocaleDict;
    case "zh-hant":
      return (await import("./catalog/locales/zh-hant.json"))
        .default as StrengthExerciseLocaleDict;
    case "ja":
      return (await import("./catalog/locales/ja.json"))
        .default as StrengthExerciseLocaleDict;
    case "ko":
      return (await import("./catalog/locales/ko.json"))
        .default as StrengthExerciseLocaleDict;
    case "de":
      return (await import("./catalog/locales/de.json"))
        .default as StrengthExerciseLocaleDict;
    case "fr":
      return (await import("./catalog/locales/fr.json"))
        .default as StrengthExerciseLocaleDict;
    case "es":
      return (await import("./catalog/locales/es.json"))
        .default as StrengthExerciseLocaleDict;
    case "it":
      return (await import("./catalog/locales/it.json"))
        .default as StrengthExerciseLocaleDict;
    case "pt-BR":
      return (await import("./catalog/locales/pt-BR.json"))
        .default as StrengthExerciseLocaleDict;
    case "en":
    default:
      return (await import("./catalog/locales/en.json"))
        .default as StrengthExerciseLocaleDict;
  }
}

export function getCachedStrengthExerciseLocaleDict(
  locale: string | null | undefined,
): StrengthExerciseLocaleDict | undefined {
  return localeCache.get(normalizeStrengthExerciseLocale(locale));
}

export async function loadStrengthExerciseLocaleDict(
  locale: string | null | undefined,
): Promise<StrengthExerciseLocaleDict> {
  const normalized = normalizeStrengthExerciseLocale(locale);
  const cached = localeCache.get(normalized);
  if (cached) return cached;
  const inflight = inflightLoads.get(normalized);
  if (inflight) return inflight;
  const promise = importLocaleShard(normalized)
    .then((dict) => {
      localeCache.set(normalized, dict);
      inflightLoads.delete(normalized);
      return dict;
    })
    .catch((error) => {
      inflightLoads.delete(normalized);
      throw error;
    });
  inflightLoads.set(normalized, promise);
  return promise;
}

type ExerciseLike =
  | BuiltInStrengthExercise
  | {
      exerciseCode?: string | null;
      name: string;
    };

function isBuiltInExercise(
  exercise: ExerciseLike,
): exercise is BuiltInStrengthExercise {
  return (
    "id" in exercise &&
    "nameEn" in exercise &&
    "primaryMuscle" in exercise &&
    typeof exercise.id === "string"
  );
}

/**
 * Resolves the localized display name for any built-in or personal exercise.
 * Custom exercises (`custom_*`) always preserve their user-authored name.
 */
export function localizeStrengthExerciseName(
  exercise: ExerciseLike,
  locale: string | null | undefined,
  dict?: StrengthExerciseLocaleDict | null,
): string {
  if (!isBuiltInExercise(exercise)) {
    if (exercise.exerciseCode?.trim().startsWith("custom_")) {
      return exercise.name;
    }
  }
  const builtin = isBuiltInExercise(exercise)
    ? exercise
    : findBuiltInStrengthExercise({
        exerciseCode: exercise.exerciseCode ?? undefined,
        name: exercise.name,
      });
  if (!builtin) {
    return isBuiltInExercise(exercise) ? exercise.nameEn : exercise.name;
  }
  const normalized = normalizeStrengthExerciseLocale(locale);
  const activeDict = dict ?? localeCache.get(normalized);
  const localized = activeDict?.[builtin.id]?.name;
  if (localized) return localized;
  if (normalized === "zh") return builtin.nameZh;
  return builtin.nameEn;
}

export function localizeStrengthExerciseAliases(
  builtin: BuiltInStrengthExercise | null | undefined,
  locale: string | null | undefined,
  dict?: StrengthExerciseLocaleDict | null,
): readonly string[] {
  if (!builtin) return [];
  const normalized = normalizeStrengthExerciseLocale(locale);
  const activeDict = dict ?? localeCache.get(normalized);
  return activeDict?.[builtin.id]?.aliases ?? [];
}
