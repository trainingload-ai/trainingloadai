import fs from "node:fs/promises";
import path from "node:path";
import {
  initAdvancedSearch,
  type AdvancedIndex,
  type AdvancedOptions,
  type SearchServer,
  type SortedResult,
} from "fumadocs-core/search/server";
import { createTokenizer as createJapaneseTokenizer } from "@orama/tokenizers/japanese";
import { createTokenizer as createMandarinTokenizer } from "@orama/tokenizers/mandarin";
import { resolveDocsLocale, type DocsLocale } from "@/lib/i18n";

export const MAX_CACHED_SEARCH_LOCALES = 3;
export const SEARCH_INDEX_DIR_RELATIVE = ".generated/search-index";

const WORD_PATTERN = /[\p{L}\p{N}]+/gu;
const MAX_NORMALIZATION_ENTRIES = 4096;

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

export function createIntlWordTokenizer(locale: string): IntlWordTokenizer {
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
      if (!withCache || token.length > 256) return normalizeSearchToken(token);
      const key = `${locale}:${prop ?? ""}:${token}`;
      const cache = this.normalizationCache;
      const cached = cache.get(key);
      if (cached != null) return cached;

      const normalized = normalizeSearchToken(token);
      if (cache.size >= MAX_NORMALIZATION_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(key, normalized);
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

export function createLocaleOramaOptions(
  locale: DocsLocale,
): Omit<AdvancedOptions, "indexes"> {
  switch (locale) {
    case "zh":
    case "zh-hant":
      // Same tokenizer as zh; Orama does not list "zh-hant" as a built-in language code.
      return {
        components: {
          tokenizer: createMandarinTokenizer(),
        },
      };
    case "ja":
      return {
        components: {
          tokenizer: createJapaneseTokenizer(),
        },
      };
    case "ko":
      // Orama does not ship a Korean stemmer; segment Korean text explicitly.
      return {
        components: {
          tokenizer: createIntlWordTokenizer("ko"),
        },
      };
    case "de":
      return { language: "german" };
    case "fr":
      return { language: "french" };
    case "es":
      return { language: "spanish" };
    case "pt-BR":
      return { language: "portuguese" };
    case "it":
      return { language: "italian" };
    case "en":
    default:
      return { language: "english" };
  }
}

async function readLocaleSearchIndexFromDisk(
  locale: DocsLocale,
  indexDir?: string,
): Promise<AdvancedIndex[]> {
  const candidates = indexDir
    ? [path.join(indexDir, `${locale}.json`)]
    : [
        path.join(process.cwd(), SEARCH_INDEX_DIR_RELATIVE, `${locale}.json`),
        path.join(
          process.cwd(),
          "apps",
          "docs",
          SEARCH_INDEX_DIR_RELATIVE,
          `${locale}.json`,
        ),
      ];

  let lastError: unknown;
  for (const filePath of candidates) {
    try {
      const raw = await fs.readFile(filePath, "utf8");
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as AdvancedIndex[]) : [];
    } catch (error) {
      lastError = error;
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        continue;
      }
      throw error;
    }
  }
  throw lastError ?? new Error(`Missing search index for locale: ${locale}`);
}

export type DocsSearchRuntimeOptions = {
  maxCachedLocales?: number;
  indexDir?: string;
  loadLocaleIndexes?: (locale: DocsLocale) => Promise<AdvancedIndex[]>;
  buildSearchServer?: (
    locale: DocsLocale,
    indexes: AdvancedIndex[],
  ) => Promise<SearchServer>;
};

export type DocsSearchRuntime = {
  search: (
    query: string,
    options?: {
      locale?: string | null;
      tag?: string[];
      mode?: "vector" | "full";
    },
  ) => Promise<SortedResult[]>;
  handleGet: (request: Request) => Promise<Response>;
  getCachedLocales: () => DocsLocale[];
  reset: () => void;
};

async function defaultBuildSearchServer(
  locale: DocsLocale,
  indexes: AdvancedIndex[],
): Promise<SearchServer> {
  const server = initAdvancedSearch({
    ...createLocaleOramaOptions(locale),
    indexes,
  });
  // Ensure the underlying Orama DB finishes initializing before the handler is cached.
  await server.search("");
  return server;
}

export function createDocsSearchRuntime(
  options: DocsSearchRuntimeOptions = {},
): DocsSearchRuntime {
  const maxCachedLocales = Math.max(
    1,
    Math.floor(options.maxCachedLocales ?? MAX_CACHED_SEARCH_LOCALES),
  );
  const loadLocaleIndexes =
    options.loadLocaleIndexes ??
    ((locale: DocsLocale) =>
      readLocaleSearchIndexFromDisk(locale, options.indexDir));
  const buildSearchServer =
    options.buildSearchServer ?? defaultBuildSearchServer;

  const localeCache = new Map<DocsLocale, SearchServer>();
  const inFlightBuilds = new Map<DocsLocale, Promise<SearchServer>>();

  async function getOrBuildLocaleServer(
    locale: DocsLocale,
  ): Promise<SearchServer> {
    const cached = localeCache.get(locale);
    if (cached) {
      // Refresh LRU recency on hit.
      localeCache.delete(locale);
      localeCache.set(locale, cached);
      return cached;
    }

    const existingInFlight = inFlightBuilds.get(locale);
    if (existingInFlight) {
      return existingInFlight;
    }

    const buildPromise = (async () => {
      const indexes = await loadLocaleIndexes(locale);
      const server = await buildSearchServer(locale, indexes);

      // Evict least-recently-used locale(s) so V8 GC can reclaim evicted Orama DBs.
      localeCache.delete(locale);
      while (localeCache.size >= maxCachedLocales) {
        const oldest = localeCache.keys().next().value;
        if (oldest === undefined) break;
        localeCache.delete(oldest);
      }
      localeCache.set(locale, server);
      return server;
    })();

    inFlightBuilds.set(locale, buildPromise);
    try {
      return await buildPromise;
    } finally {
      if (inFlightBuilds.get(locale) === buildPromise) {
        inFlightBuilds.delete(locale);
      }
    }
  }

  async function search(
    query: string,
    searchOptions?: {
      locale?: string | null;
      tag?: string[];
      mode?: "vector" | "full";
    },
  ): Promise<SortedResult[]> {
    if (!query) return [];
    const locale = resolveDocsLocale(searchOptions?.locale);
    const server = await getOrBuildLocaleServer(locale);
    return server.search(query, {
      locale,
      tag: searchOptions?.tag,
      mode: searchOptions?.mode === "vector" ? "vector" : "full",
    });
  }

  async function handleGet(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const query = url.searchParams.get("query");
    if (!query) return Response.json([]);

    const rawTag = url.searchParams.get("tag");
    const tag = rawTag
      ? rawTag
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean)
      : undefined;
    const mode = url.searchParams.get("mode") === "vector" ? "vector" : "full";
    const results = await search(query, {
      locale: url.searchParams.get("locale"),
      tag: tag && tag.length > 0 ? tag : undefined,
      mode,
    });
    return Response.json(results);
  }

  return {
    search,
    handleGet,
    getCachedLocales: () => [...localeCache.keys()],
    reset: () => {
      localeCache.clear();
      inFlightBuilds.clear();
    },
  };
}

export const defaultDocsSearchRuntime = createDocsSearchRuntime();
