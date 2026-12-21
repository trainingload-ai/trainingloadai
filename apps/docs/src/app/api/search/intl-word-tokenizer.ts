const WORD_PATTERN = /[\p{L}\p{N}]+/gu;

export const MAX_NORMALIZATION_CACHE_SIZE = 20_000;

export type IntlWordTokenizer = {
  language: "english";
  stemmerSkipProperties: Set<string>;
  tokenizeSkipProperties: Set<string>;
  stopWords: string[];
  allowDuplicates: boolean;
  normalizationCache: Map<string, string>;
  normalizeToken: (
    this: IntlWordTokenizer,
    prop: string | undefined,
    token: string,
    withCache?: boolean,
  ) => string;
  tokenize: (
    this: IntlWordTokenizer,
    input: unknown,
    language?: string,
    prop?: string,
  ) => string[];
};

function normalizeSearchToken(token: string) {
  return token.normalize("NFKC").toLowerCase();
}

export function createIntlWordTokenizer(
  locale: string,
  maxCacheSize = MAX_NORMALIZATION_CACHE_SIZE,
): IntlWordTokenizer {
  const segmenter =
    typeof Intl.Segmenter === "function"
      ? new Intl.Segmenter(locale, { granularity: "word" })
      : null;

  const tokenizer: IntlWordTokenizer = {
    language: "english",
    stemmerSkipProperties: new Set(),
    tokenizeSkipProperties: new Set(),
    stopWords: [],
    allowDuplicates: false,
    normalizationCache: new Map(),
    normalizeToken(prop, token, withCache = true) {
      const key = `${locale}:${prop ?? ""}:${token}`;
      const cached = this.normalizationCache.get(key);
      if (withCache && cached !== undefined) {
        // Refresh insertion order for O(1) bounded LRU eviction.
        this.normalizationCache.delete(key);
        this.normalizationCache.set(key, cached);
        return cached;
      }

      const normalized = normalizeSearchToken(token);
      if (withCache && maxCacheSize > 0) {
        while (this.normalizationCache.size >= maxCacheSize) {
          const oldestKey = this.normalizationCache.keys().next().value;
          if (oldestKey === undefined) break;
          this.normalizationCache.delete(oldestKey);
        }
        this.normalizationCache.set(key, normalized);
      }
      return normalized;
    },
    tokenize(input, _language, prop) {
      if (typeof input !== "string") return [];

      const rawTokens =
        segmenter != null
          ? [...segmenter.segment(input)]
              .filter((segment) => segment.isWordLike)
              .map((segment) => segment.segment)
          : [...input.matchAll(WORD_PATTERN)].map(([match]) => match);
      const tokens = rawTokens
        .map((token) => this.normalizeToken(prop, token))
        .filter(Boolean);

      return this.allowDuplicates ? tokens : [...new Set(tokens)];
    },
  };

  return tokenizer;
}
