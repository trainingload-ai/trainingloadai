export type StrengthExerciseIllustrationVariant = "thumb" | "detail";

export interface ExerciseIllustrationResolverOptions {
  /** Base URL or site-relative path (for example, "/images/exercises" or a CDN prefix). */
  baseUrl?: string | null;
  /** Canonical built-in exercise IDs that have available thumb/detail WebP illustrations. */
  illustratedIds: Iterable<string>;
}

export interface ExerciseIllustrationResolver {
  readonly illustratedIds: readonly string[];
  hasIllustration(canonicalId: string | null | undefined): boolean;
  getIllustrationUrl(
    canonicalId: string | null | undefined,
    variant?: StrengthExerciseIllustrationVariant,
  ): string | null;
}

function normalizeBaseUrl(baseUrl: string | null | undefined): string | null {
  const trimmed = baseUrl?.trim();
  if (!trimmed) return null;
  return trimmed.replace(/\/+$/, "");
}

/**
 * Creates a safe exercise illustration URL resolver.
 * Returns null whenever no base URL is configured or the canonical ID is not in
 * the declared illustrated set, guaranteeing zero 404 image requests.
 */
export function createExerciseIllustrationResolver(
  options: ExerciseIllustrationResolverOptions,
): ExerciseIllustrationResolver {
  const normalizedBaseUrl = normalizeBaseUrl(options.baseUrl);
  const illustratedIds = Object.freeze(Array.from(new Set(options.illustratedIds)));
  const idSet = new Set<string>(illustratedIds);

  return {
    illustratedIds,
    hasIllustration(canonicalId: string | null | undefined): boolean {
      return Boolean(
        normalizedBaseUrl && canonicalId && idSet.has(canonicalId),
      );
    },
    getIllustrationUrl(
      canonicalId: string | null | undefined,
      variant: StrengthExerciseIllustrationVariant = "thumb",
    ): string | null {
      if (!normalizedBaseUrl || !canonicalId || !idSet.has(canonicalId)) {
        return null;
      }
      const folder = variant === "detail" ? "detail" : "thumbs";
      return `${normalizedBaseUrl}/${folder}/${canonicalId}.webp`;
    },
  };
}

/**
 * Default Self-host / Desktop binding: no proprietary illustrations are bundled
 * in the open-source repository, so components gracefully render the procedural
 * anatomical SVG with zero network image requests.
 */
export const ILLUSTRATED_STRENGTH_EXERCISE_IDS: readonly string[] = Object.freeze([]);

export function hasStrengthExerciseIllustration(
  _canonicalId: string | null | undefined,
): boolean {
  return false;
}

export function getStrengthExerciseIllustrationUrl(
  _canonicalId: string | null | undefined,
  _variant: StrengthExerciseIllustrationVariant = "thumb",
): string | null {
  return null;
}
