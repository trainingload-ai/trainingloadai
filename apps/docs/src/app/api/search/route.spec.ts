import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { AdvancedIndex } from "fumadocs-core/search/server";
import type { DocsLocale } from "@/lib/i18n";
import {
  createDocsSearchRuntime,
  createIntlWordTokenizer,
} from "@/lib/docs-search-runtime";

const FIXTURE_INDEXES: Record<DocsLocale, AdvancedIndex[]> = {
  en: [
    {
      id: "/docs/metrics/pmc/chronic-training-load",
      url: "/docs/metrics/pmc/chronic-training-load",
      title: "Chronic Training Load (CTL)",
      description: "42-day exponentially weighted fitness trend.",
      breadcrumbs: ["Trainingload.ai Documentation", "Metrics", "PMC"],
      structuredData: {
        headings: [{ id: "how-ctl-works", content: "How CTL works" }],
        contents: [
          {
            heading: "how-ctl-works",
            content:
              "CTL tracks long-term aerobic fitness across endurance sessions.",
          },
        ],
      },
    },
  ],
  zh: [
    {
      id: "/zh/docs/metrics/pmc/chronic-training-load",
      url: "/zh/docs/metrics/pmc/chronic-training-load",
      title: "慢性训练负荷 (CTL)",
      description: "42 天指数加权体能趋势。",
      breadcrumbs: ["Trainingload.ai 文档", "指标", "PMC"],
      structuredData: {
        headings: [{ id: "ctl-meaning", content: "什么是慢性训练负荷" }],
        contents: [
          {
            heading: "ctl-meaning",
            content: "慢性训练负荷用于评估长期有氧体能积累与耐力基础。",
          },
        ],
      },
    },
  ],
  "zh-hant": [
    {
      id: "/zh-hant/docs/metrics/pmc/chronic-training-load",
      url: "/zh-hant/docs/metrics/pmc/chronic-training-load",
      title: "慢性訓練負荷 (CTL)",
      description: "42 天指數加權體能趨勢。",
      structuredData: {
        headings: [{ id: "ctl", content: "長期有氧體能" }],
        contents: [
          { heading: "ctl", content: "透過慢性訓練負荷追蹤長期耐力體能。" },
        ],
      },
    },
  ],
  ja: [
    {
      id: "/ja/docs/metrics/pmc/chronic-training-load",
      url: "/ja/docs/metrics/pmc/chronic-training-load",
      title: "慢性トレーニング負荷 (CTL)",
      description: "42日間の指数加重フィットネス指標。",
      structuredData: {
        headings: [{ id: "ctl", content: "フィットネス指標" }],
        contents: [
          {
            heading: "ctl",
            content: "長期的な持久力とトレーニング負荷を把握します。",
          },
        ],
      },
    },
  ],
  ko: [
    {
      id: "/ko/docs/metrics/pmc/chronic-training-load",
      url: "/ko/docs/metrics/pmc/chronic-training-load",
      title: "만성 훈련 부하 (CTL)",
      description: "42일 지수 가중 피트니스 추세.",
      structuredData: {
        headings: [{ id: "ctl", content: "훈련 부하 이해하기" }],
        contents: [
          {
            heading: "ctl",
            content: "장기적인 지구력 피트니스와 훈련 부하를 추적합니다.",
          },
        ],
      },
    },
  ],
  de: [
    {
      id: "/de/docs/metrics/pmc/chronic-training-load",
      url: "/de/docs/metrics/pmc/chronic-training-load",
      title: "Chronische Trainingsbelastung (CTL)",
      structuredData: {
        headings: [],
        contents: [
          {
            heading: undefined,
            content: "Langfristige Ausdauerfitness und Belastung.",
          },
        ],
      },
    },
  ],
  fr: [
    {
      id: "/fr/docs/metrics/pmc/chronic-training-load",
      url: "/fr/docs/metrics/pmc/chronic-training-load",
      title: "Charge chronique (CTL)",
      structuredData: {
        headings: [],
        contents: [
          {
            heading: undefined,
            content: "Suivi de la forme aérobie sur 42 jours.",
          },
        ],
      },
    },
  ],
  es: [
    {
      id: "/es/docs/metrics/pmc/chronic-training-load",
      url: "/es/docs/metrics/pmc/chronic-training-load",
      title: "Carga crónica (CTL)",
      structuredData: {
        headings: [],
        contents: [
          {
            heading: undefined,
            content: "Seguimiento de la forma aeróbica.",
          },
        ],
      },
    },
  ],
  "pt-BR": [
    {
      id: "/pt-BR/docs/metrics/pmc/chronic-training-load",
      url: "/pt-BR/docs/metrics/pmc/chronic-training-load",
      title: "Carga crônica de treino (CTL)",
      structuredData: {
        headings: [],
        contents: [
          {
            heading: undefined,
            content: "Acompanhamento de condicionamento aeróbico.",
          },
        ],
      },
    },
  ],
  it: [
    {
      id: "/it/docs/metrics/pmc/chronic-training-load",
      url: "/it/docs/metrics/pmc/chronic-training-load",
      title: "Carico cronico (CTL)",
      structuredData: {
        headings: [],
        contents: [
          {
            heading: undefined,
            content: "Monitoraggio della forma aerobica.",
          },
        ],
      },
    },
  ],
};

describe("/api/search lazy per-locale LRU runtime", () => {
  it("bounds Korean normalization entries and evicts in insertion order", () => {
    const tokenizer = createIntlWordTokenizer("ko");
    const cache = tokenizer.normalizationCache;
    for (let i = 0; i < 4096; i++) {
      tokenizer.normalizeToken("title", `검색${i}`);
    }
    expect(tokenizer.normalizeToken("title", "Ａ", false)).toBe("a");
    tokenizer.normalizeToken("title", "A".repeat(1024));
    expect(cache.has("ko:title:검색0")).toBe(true);
    expect(tokenizer.normalizeToken("title", "Ａ")).toBe("a");
    expect(cache.size).toBe(4096);
    expect(cache.has("ko:title:검색0")).toBe(false);
    expect(cache.has("ko:title:검색1")).toBe(true);
    expect(cache.get("ko:title:Ａ")).toBe("a");
  });

  it("lazily builds only the requested locale and returns [] for empty queries without loading", async () => {
    const loadLocaleIndexes = vi.fn(
      async (locale: DocsLocale) => FIXTURE_INDEXES[locale],
    );
    const runtime = createDocsSearchRuntime({
      maxCachedLocales: 2,
      loadLocaleIndexes,
    });

    const emptyRes = await runtime.handleGet(
      new Request("https://www.trainingload.ai/api/search?locale=zh"),
    );
    expect(emptyRes.status).toBe(200);
    await expect(emptyRes.json()).resolves.toEqual([]);
    expect(loadLocaleIndexes).not.toHaveBeenCalled();

    const enRes = await runtime.handleGet(
      new Request("https://www.trainingload.ai/api/search?query=CTL&locale=en"),
    );
    const enHits = (await enRes.json()) as Array<{
      url: string;
      type: string;
      content: string;
      breadcrumbs?: string[];
    }>;
    expect(loadLocaleIndexes).toHaveBeenCalledTimes(1);
    expect(loadLocaleIndexes).toHaveBeenCalledWith("en");
    expect(runtime.getCachedLocales()).toEqual(["en"]);
    expect(enHits.length).toBeGreaterThan(0);
    expect(enHits[0]).toMatchObject({
      type: "page",
      url: "/docs/metrics/pmc/chronic-training-load",
      content: "Chronic Training Load (CTL)",
      breadcrumbs: ["Trainingload.ai Documentation", "Metrics", "PMC"],
    });
  });

  it("evicts least-recently-used locales and rebuilds them when queried again", async () => {
    const loadLocaleIndexes = vi.fn(
      async (locale: DocsLocale) => FIXTURE_INDEXES[locale],
    );
    const runtime = createDocsSearchRuntime({
      maxCachedLocales: 2,
      loadLocaleIndexes,
    });

    await runtime.search("CTL", { locale: "en" });
    await runtime.search("体能", { locale: "zh" });
    expect(runtime.getCachedLocales()).toEqual(["en", "zh"]);

    // Touch `en` so `zh` becomes least recently used.
    await runtime.search("aerobic", { locale: "en" });
    expect(runtime.getCachedLocales()).toEqual(["zh", "en"]);
    expect(loadLocaleIndexes).toHaveBeenCalledTimes(2);

    // Loading `ja` evicts `zh`.
    await runtime.search("負荷", { locale: "ja" });
    expect(runtime.getCachedLocales()).toEqual(["en", "ja"]);
    expect(loadLocaleIndexes).toHaveBeenCalledTimes(3);

    // Re-querying evicted `zh` rebuilds it and evicts `en`.
    await runtime.search("体能", { locale: "zh" });
    expect(runtime.getCachedLocales()).toEqual(["ja", "zh"]);
    expect(loadLocaleIndexes).toHaveBeenCalledTimes(4);
  });

  it("deduplicates concurrent cold builds for the same locale via single-flight locking and never caches rejections", async () => {
    let releaseFirstLoad!: () => void;
    let shouldFail = false;
    const loadLocaleIndexes = vi.fn(async (locale: DocsLocale) => {
      if (shouldFail) {
        throw new Error("transient disk read error");
      }
      if (locale === "ja") {
        await new Promise<void>((resolve) => {
          releaseFirstLoad = resolve;
        });
      }
      return FIXTURE_INDEXES[locale];
    });

    const runtime = createDocsSearchRuntime({
      maxCachedLocales: 2,
      loadLocaleIndexes,
    });

    const concurrent = Promise.all(
      Array.from({ length: 5 }, () => runtime.search("負荷", { locale: "ja" })),
    );
    // Allow microtasks to enter loadLocaleIndexes.
    await Promise.resolve();
    releaseFirstLoad();
    const results = await concurrent;
    expect(loadLocaleIndexes).toHaveBeenCalledTimes(1);
    expect(results.every((hits) => hits.length > 0)).toBe(true);

    // Failed cold build must not poison cache or leave stale in-flight entry.
    shouldFail = true;
    await expect(runtime.search("CTL", { locale: "ko" })).rejects.toThrow(
      "transient disk read error",
    );
    expect(runtime.getCachedLocales()).not.toContain("ko");

    shouldFail = false;
    const koHits = await runtime.search("훈련", { locale: "ko" });
    expect(koHits.length).toBeGreaterThan(0);
    expect(runtime.getCachedLocales()).toContain("ko");
  });

  it("falls back to default locale for invalid locales and supports CJK (zh, zh-hant, ja, ko) queries", async () => {
    const loadLocaleIndexes = vi.fn(
      async (locale: DocsLocale) => FIXTURE_INDEXES[locale],
    );
    const runtime = createDocsSearchRuntime({
      maxCachedLocales: 3,
      loadLocaleIndexes,
    });

    const fallbackHits = await runtime.search("aerobic", {
      locale: "../../etc/passwd",
    });
    expect(loadLocaleIndexes).toHaveBeenCalledWith("en");
    expect(fallbackHits[0]?.url).toBe(
      "/docs/metrics/pmc/chronic-training-load",
    );

    const zhHits = await runtime.search("有氧体能", { locale: "zh" });
    expect(zhHits[0]?.url).toBe("/zh/docs/metrics/pmc/chronic-training-load");

    const zhHantHits = await runtime.search("有氧體能", { locale: "zh-hant" });
    expect(zhHantHits[0]?.url).toBe(
      "/zh-hant/docs/metrics/pmc/chronic-training-load",
    );

    const jaHits = await runtime.search("フィットネス", { locale: "ja" });
    expect(jaHits[0]?.url).toBe("/ja/docs/metrics/pmc/chronic-training-load");

    const koHits = await runtime.search("지구력", { locale: "ko" });
    expect(koHits[0]?.url).toBe("/ko/docs/metrics/pmc/chronic-training-load");
  });

  it("keeps /api/search runtime completely decoupled from @/lib/source and @/.source", async () => {
    const routeSource = await fs.readFile(
      path.resolve(import.meta.dirname, "route.ts"),
      "utf8",
    );
    const runtimeSource = await fs.readFile(
      path.resolve(import.meta.dirname, "../../../lib/docs-search-runtime.ts"),
      "utf8",
    );
    for (const code of [routeSource, runtimeSource]) {
      expect(code).not.toContain("@/lib/source");
      expect(code).not.toContain("@/.source");
      expect(code).not.toContain("createFromSource");
    }
  });
});
