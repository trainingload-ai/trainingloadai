import { existsSync, readFileSync } from "node:fs";
import type { NextFetchEvent } from "next/server";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import proxy from "./proxy";

vi.mock("fumadocs-core/i18n/middleware", () => ({
  createI18nMiddleware: () => () => new Response(null, { status: 200 }),
}));

const PROXY_MATCHER =
  "/((?!api/|api$|monitoring/|monitoring$|_next/static|_next/image|favicon.ico).*)";
const proxyMatcher = new RegExp(`^${PROXY_MATCHER}$`);
const event = {} as NextFetchEvent;

describe("locale proxy", () => {
  it("serves /fit-to-csv in English for blocked locales and redirects JA cookie to /ja", () => {
    for (const locale of [
      "zh",
      "zh-hant",
      "de",
      "es",
      "fr",
      "it",
      "ko",
      "pt-BR",
    ]) {
      const response = proxy(
        new NextRequest("https://www.trainingload.ai/fit-to-csv", {
          headers: { cookie: `NEXT_LOCALE=${locale}` },
        }),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/fit-to-csv",
      );
    }

    const jaResponse = proxy(
      new NextRequest("https://www.trainingload.ai/fit-to-csv", {
        headers: { cookie: "NEXT_LOCALE=ja" },
      }),
      event,
    ) as Response;
    expect(jaResponse.status).toBe(307);
    expect(jaResponse.headers.get("location")).toBe(
      "https://www.trainingload.ai/ja/fit-to-csv",
    );
  });

  it("serves the English pace conversion chart despite a saved language preference", () => {
    const response = proxy(
      new NextRequest(
        "https://www.trainingload.ai/race-pace-conversion-chart",
        {
          headers: { cookie: "NEXT_LOCALE=de" },
        },
      ),
      event,
    ) as Response;
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-rewrite")).toBe(
      "https://www.trainingload.ai/en/race-pace-conversion-chart",
    );
  });
  it("serves the English 2:55 marathon pace chart directly with HTTP 200 despite a non-EN NEXT_LOCALE cookie", () => {
    for (const locale of ["zh", "ja", "de"]) {
      const response = proxy(
        new NextRequest(
          "https://www.trainingload.ai/pace-charts/marathon/2-55",
          {
            headers: { cookie: `NEXT_LOCALE=${locale}` },
          },
        ),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/pace-charts/marathon/2-55",
      );
    }
  });

  it("serves the English 3:45 marathon pace chart directly with HTTP 200 despite a non-EN NEXT_LOCALE cookie", () => {
    for (const locale of ["zh", "ja", "de"]) {
      const response = proxy(
        new NextRequest(
          "https://www.trainingload.ai/pace-charts/marathon/3-45",
          {
            headers: { cookie: `NEXT_LOCALE=${locale}` },
          },
        ),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/pace-charts/marathon/3-45",
      );
    }
  });

  it("serves the English 4-hour marathon pace chart despite a saved non-EN/non-JA locale preference and redirects JA preference to /ja", () => {
    for (const blocked of ["zh", "zh-hant", "de", "es", "fr", "it", "ko", "pt-BR"]) {
      const response = proxy(
        new NextRequest(
          "https://www.trainingload.ai/pace-charts/marathon/4-00",
          {
            headers: { cookie: `NEXT_LOCALE=${blocked}` },
          },
        ),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/pace-charts/marathon/4-00",
      );
    }

    const jaResponse = proxy(
      new NextRequest("https://www.trainingload.ai/pace-charts/marathon/4-00", {
        headers: { cookie: "NEXT_LOCALE=ja" },
      }),
      event,
    ) as Response;
    expect(jaResponse.status).toBe(307);
    expect(jaResponse.headers.get("location")).toBe(
      "https://www.trainingload.ai/ja/pace-charts/marathon/4-00",
    );

    const fiveKJa = proxy(
      new NextRequest("https://www.trainingload.ai/pace-charts/5k", {
        headers: { cookie: "NEXT_LOCALE=ja" },
      }),
      event,
    ) as Response;
    expect(fiveKJa.status).toBe(200);
    expect(fiveKJa.headers.get("location")).toBeNull();
    expect(fiveKJa.headers.get("x-middleware-rewrite")).toBe(
      "https://www.trainingload.ai/en/pace-charts/5k",
    );
  });

  it("redirects ZH preference to /zh/features/mcp/deepseek and rewrites other 8 locales to EN without redirect", () => {
    const zhResponse = proxy(
      new NextRequest("https://www.trainingload.ai/features/mcp/deepseek", {
        headers: { cookie: "NEXT_LOCALE=zh" },
      }),
      event,
    ) as Response;
    expect(zhResponse.status).toBe(307);
    expect(zhResponse.headers.get("location")).toBe(
      "https://www.trainingload.ai/zh/features/mcp/deepseek",
    );

    for (const blocked of [
      "zh-hant",
      "ja",
      "de",
      "es",
      "fr",
      "it",
      "ko",
      "pt-BR",
    ]) {
      const response = proxy(
        new NextRequest("https://www.trainingload.ai/features/mcp/deepseek", {
          headers: { cookie: `NEXT_LOCALE=${blocked}` },
        }),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/features/mcp/deepseek",
      );
    }
  });

  it("serves the English FIT combiner page despite a saved language preference", () => {
    const response = proxy(
      new NextRequest("https://www.trainingload.ai/combine-fit-files", {
        headers: { cookie: "NEXT_LOCALE=zh" },
      }),
      event,
    ) as Response;
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-rewrite")).toBe(
      "https://www.trainingload.ai/en/combine-fit-files",
    );
  });

  it("serves /combine-gpx-files in English with HTTP 200 despite a non-English NEXT_LOCALE cookie", () => {
    for (const locale of ["zh", "ja", "de"]) {
      const response = proxy(
        new NextRequest("https://www.trainingload.ai/combine-gpx-files", {
          headers: { cookie: `NEXT_LOCALE=${locale}` },
        }),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/combine-gpx-files",
      );
    }
  });

  it("serves /fit-file-repair in English with HTTP 200 despite a non-English NEXT_LOCALE cookie", () => {
    for (const locale of ["zh", "ja", "de"]) {
      const response = proxy(
        new NextRequest("https://www.trainingload.ai/fit-file-repair", {
          headers: { cookie: `NEXT_LOCALE=${locale}` },
        }),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/fit-file-repair",
      );
    }
  });

  it("serves the English 1:45 half marathon pace chart directly with HTTP 200 despite a non-EN NEXT_LOCALE cookie", () => {
    for (const locale of ["zh", "ja", "de"]) {
      const response = proxy(
        new NextRequest(
          "https://www.trainingload.ai/pace-charts/half-marathon/1-45",
          {
            headers: { cookie: `NEXT_LOCALE=${locale}` },
          },
        ),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/pace-charts/half-marathon/1-45",
      );
    }
  });

  it("serves the English 2-hour half marathon pace chart despite a saved language preference", () => {
    const response = proxy(
      new NextRequest(
        "https://www.trainingload.ai/pace-charts/half-marathon/2-00",
        {
          headers: { cookie: "NEXT_LOCALE=zh" },
        },
      ),
      event,
    ) as Response;
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-rewrite")).toBe(
      "https://www.trainingload.ai/en/pace-charts/half-marathon/2-00",
    );
  });

  it("serves the English treadmill calorie calculator despite a saved language preference", () => {
    const response = proxy(
      new NextRequest(
        "https://www.trainingload.ai/treadmill-calorie-calculator",
        {
          headers: { cookie: "NEXT_LOCALE=zh" },
        },
      ),
      event,
    ) as Response;
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-rewrite")).toBe(
      "https://www.trainingload.ai/en/treadmill-calorie-calculator",
    );
  });

  it("serves the English cycling calorie calculator despite a saved language preference", () => {
    const response = proxy(
      new NextRequest(
        "https://www.trainingload.ai/cycling-calorie-calculator",
        {
          headers: { cookie: "NEXT_LOCALE=zh" },
        },
      ),
      event,
    ) as Response;
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-rewrite")).toBe(
      "https://www.trainingload.ai/en/cycling-calorie-calculator",
    );
  });

  it.each(["zh", "ja", "de"])(
    "rewrites the swimming calculator to English for a %s cookie",
    (locale) => {
      const response = proxy(
        new NextRequest(
          "https://www.trainingload.ai/swimming-calorie-calculator",
          { headers: { cookie: `NEXT_LOCALE=${locale}` } },
        ),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/swimming-calorie-calculator",
      );
    },
  );

  it("serves /stationary-bike-calorie-calculator in English with HTTP 200 despite a non-English NEXT_LOCALE cookie", () => {
    for (const locale of ["zh", "ja", "de"]) {
      const response = proxy(
        new NextRequest(
          "https://www.trainingload.ai/stationary-bike-calorie-calculator",
          {
            headers: { cookie: `NEXT_LOCALE=${locale}` },
          },
        ),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/stationary-bike-calorie-calculator",
      );
    }
  });

  it.each([
    "/rowing-calorie-calculator",
    "/hiking-calorie-calculator",
    "/pace-charts/marathon/3-25",
    "/track-split-calculator",
    "/carb-loading-calculator",
    "/race-weight-calculator",
    "/sweat-rate-calculator",
    "/trust",
    "/blog/whoop-vs-garmin",
    "/blog/best-fitness-mcp-servers",
    "/docs/mcp/prompts",
    "/blog/coros-vs-garmin",
    "/blog/garmin-connect-plus-alternatives",
  ])(
    "serves %s in English with HTTP 200 despite a non-English NEXT_LOCALE cookie",
    (routePath) => {
      for (const locale of ["zh", "ja", "de"]) {
        const response = proxy(
          new NextRequest(`https://www.trainingload.ai${routePath}`, {
            headers: { cookie: `NEXT_LOCALE=${locale}` },
          }),
          event,
        ) as Response;
        expect(response.status).toBe(200);
        expect(response.headers.get("location")).toBeNull();
        expect(response.headers.get("x-middleware-rewrite")).toBe(
          `https://www.trainingload.ai/en${routePath}`,
        );
      }
    },
  );

  it("keeps shared hill pace links in English despite a locale cookie", () => {
    const response = proxy(
      new NextRequest("https://www.trainingload.ai/grade-adjusted-pace-calculator?unit=mi", {
        headers: { cookie: "NEXT_LOCALE=de" },
      }),
      event,
    ) as Response;
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-rewrite")).toBe(
      "https://www.trainingload.ai/en/grade-adjusted-pace-calculator?unit=mi",
    );
  });

  it("serves /altitude-pace-calculator in English with HTTP 200 despite a non-English NEXT_LOCALE cookie", () => {
    for (const locale of ["zh", "ja", "de"]) {
      const response = proxy(
        new NextRequest(
          "https://www.trainingload.ai/altitude-pace-calculator",
          {
            headers: { cookie: `NEXT_LOCALE=${locale}` },
          },
        ),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/altitude-pace-calculator",
      );
    }
  });

  it("serves /heat-adjusted-pace-calculator in English with HTTP 200 despite a non-English NEXT_LOCALE cookie", () => {
    for (const locale of ["zh", "ja", "de"]) {
      const response = proxy(
        new NextRequest(
          "https://www.trainingload.ai/heat-adjusted-pace-calculator",
          {
            headers: { cookie: `NEXT_LOCALE=${locale}` },
          },
        ),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/heat-adjusted-pace-calculator",
      );
    }
  });

  it("serves the English walking calorie calculator for blocked locales and redirects JA cookie to /ja", () => {
    for (const locale of ["zh", "zh-hant", "de", "es", "fr", "it", "ko", "pt-BR"]) {
      const response = proxy(
        new NextRequest(
          "https://www.trainingload.ai/walking-calorie-calculator",
          {
            headers: { cookie: `NEXT_LOCALE=${locale}` },
          },
        ),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/walking-calorie-calculator",
      );
    }

    const jaResponse = proxy(
      new NextRequest(
        "https://www.trainingload.ai/walking-calorie-calculator",
        { headers: { cookie: "NEXT_LOCALE=ja" } },
      ),
      event,
    ) as Response;
    expect(jaResponse.status).toBe(307);
    expect(jaResponse.headers.get("location")).toBe(
      "https://www.trainingload.ai/ja/walking-calorie-calculator",
    );
  });

  it("serves the English running calorie calculator for blocked locales and redirects JA cookie to /ja", () => {
    for (const locale of ["zh", "zh-hant", "de", "es", "fr", "it", "ko", "pt-BR"]) {
      const response = proxy(
        new NextRequest(
          "https://www.trainingload.ai/running-calorie-calculator",
          {
            headers: { cookie: `NEXT_LOCALE=${locale}` },
          },
        ),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/running-calorie-calculator",
      );
    }

    const jaResponse = proxy(
      new NextRequest(
        "https://www.trainingload.ai/running-calorie-calculator",
        { headers: { cookie: "NEXT_LOCALE=ja" } },
      ),
      event,
    ) as Response;
    expect(jaResponse.status).toBe(307);
    expect(jaResponse.headers.get("location")).toBe(
      "https://www.trainingload.ai/ja/running-calorie-calculator",
    );
  });

  it("serves /running-times/1-mile in English with HTTP 200 despite a non-English NEXT_LOCALE cookie", () => {
    for (const locale of ["de", "zh", "ja"]) {
      const response = proxy(
        new NextRequest("https://www.trainingload.ai/running-times/1-mile", {
          headers: { cookie: `NEXT_LOCALE=${locale}` },
        }),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/running-times/1-mile",
      );
    }
  });

  it("serves /running-times/3k in English with HTTP 200 despite a non-English NEXT_LOCALE cookie", () => {
    for (const locale of ["de", "zh", "ja"]) {
      const response = proxy(
        new NextRequest("https://www.trainingload.ai/running-times/3k", {
          headers: { cookie: `NEXT_LOCALE=${locale}` },
        }),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/running-times/3k",
      );
    }
  });

  it("serves /running-times/5k in English for blocked locales and redirects JA cookie to /ja", () => {
    for (const locale of [
      "de",
      "zh",
      "zh-hant",
      "es",
      "fr",
      "it",
      "ko",
      "pt-BR",
    ]) {
      const response = proxy(
        new NextRequest("https://www.trainingload.ai/running-times/5k", {
          headers: { cookie: `NEXT_LOCALE=${locale}` },
        }),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/running-times/5k",
      );
    }

    const jaResponse = proxy(
      new NextRequest("https://www.trainingload.ai/running-times/5k", {
        headers: { cookie: "NEXT_LOCALE=ja" },
      }),
      event,
    ) as Response;
    expect(jaResponse.status).toBe(307);
    expect(jaResponse.headers.get("location")).toBe(
      "https://www.trainingload.ai/ja/running-times/5k",
    );
  });

  it("serves /running-times/10k in English for blocked locales and redirects JA cookie to /ja", () => {
    for (const locale of [
      "de",
      "zh",
      "zh-hant",
      "es",
      "fr",
      "it",
      "ko",
      "pt-BR",
    ]) {
      const response = proxy(
        new NextRequest("https://www.trainingload.ai/running-times/10k", {
          headers: { cookie: `NEXT_LOCALE=${locale}` },
        }),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/running-times/10k",
      );
    }

    const jaResponse = proxy(
      new NextRequest("https://www.trainingload.ai/running-times/10k", {
        headers: { cookie: "NEXT_LOCALE=ja" },
      }),
      event,
    ) as Response;
    expect(jaResponse.status).toBe(307);
    expect(jaResponse.headers.get("location")).toBe(
      "https://www.trainingload.ai/ja/running-times/10k",
    );
  });

  it("serves /running-times/marathon in English for blocked locales and redirects JA cookie to /ja", () => {
    for (const locale of ["de", "zh", "zh-hant", "es", "fr", "it", "ko", "pt-BR"]) {
      const response = proxy(
        new NextRequest("https://www.trainingload.ai/running-times/marathon", {
          headers: { cookie: `NEXT_LOCALE=${locale}` },
        }),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/running-times/marathon",
      );
    }

    const jaResponse = proxy(
      new NextRequest("https://www.trainingload.ai/running-times/marathon", {
        headers: { cookie: "NEXT_LOCALE=ja" },
      }),
      event,
    ) as Response;
    expect(jaResponse.status).toBe(307);
    expect(jaResponse.headers.get("location")).toBe(
      "https://www.trainingload.ai/ja/running-times/marathon",
    );
  });

  it("serves /docs/guide/garmin-connect-alternative-for-training-load in English with HTTP 200 despite a non-English NEXT_LOCALE cookie", () => {
    for (const locale of ["zh", "ja", "de"]) {
      const response = proxy(
        new NextRequest(
          "https://www.trainingload.ai/docs/guide/garmin-connect-alternative-for-training-load",
          {
            headers: { cookie: `NEXT_LOCALE=${locale}` },
          },
        ),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/docs/guide/garmin-connect-alternative-for-training-load",
      );
    }
  });

  it("serves /docs/guide/strava-alternative-for-training-load in English with HTTP 200 despite a non-English NEXT_LOCALE cookie", () => {
    for (const locale of ["zh", "ja", "de"]) {
      const response = proxy(
        new NextRequest(
          "https://www.trainingload.ai/docs/guide/strava-alternative-for-training-load",
          {
            headers: { cookie: `NEXT_LOCALE=${locale}` },
          },
        ),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/docs/guide/strava-alternative-for-training-load",
      );
    }
  });

  it("serves /docs/guide/chatgpt-and-claude-alternative-for-training-load in English with HTTP 200 despite a non-English NEXT_LOCALE cookie", () => {
    for (const locale of ["zh", "ja", "de"]) {
      const response = proxy(
        new NextRequest(
          "https://www.trainingload.ai/docs/guide/chatgpt-and-claude-alternative-for-training-load",
          {
            headers: { cookie: `NEXT_LOCALE=${locale}` },
          },
        ),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/docs/guide/chatgpt-and-claude-alternative-for-training-load",
      );
    }
  });

  it("serves /age-grading-calculator in English with HTTP 200 despite a non-English NEXT_LOCALE cookie", () => {
    for (const locale of ["zh", "de", "ja"]) {
      const response = proxy(
        new NextRequest("https://www.trainingload.ai/age-grading-calculator", {
          headers: { cookie: `NEXT_LOCALE=${locale}` },
        }),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/age-grading-calculator",
      );
    }
  });

  it("serves /cooper-test-calculator in English with HTTP 200 despite a non-English NEXT_LOCALE cookie", () => {
    for (const locale of ["zh", "ja", "de"]) {
      const response = proxy(
        new NextRequest("https://www.trainingload.ai/cooper-test-calculator", {
          headers: { cookie: `NEXT_LOCALE=${locale}` },
        }),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/cooper-test-calculator",
      );
    }
  });

  it("serves /running-times/half-marathon in English for blocked locales and redirects JA cookie to /ja", () => {
    for (const locale of [
      "de",
      "zh",
      "zh-hant",
      "es",
      "fr",
      "it",
      "ko",
      "pt-BR",
    ]) {
      const response = proxy(
        new NextRequest(
          "https://www.trainingload.ai/running-times/half-marathon",
          {
            headers: { cookie: `NEXT_LOCALE=${locale}` },
          },
        ),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/running-times/half-marathon",
      );
    }

    const jaResponse = proxy(
      new NextRequest(
        "https://www.trainingload.ai/running-times/half-marathon",
        {
          headers: { cookie: "NEXT_LOCALE=ja" },
        },
      ),
      event,
    ) as Response;
    expect(jaResponse.status).toBe(307);
    expect(jaResponse.headers.get("location")).toBe(
      "https://www.trainingload.ai/ja/running-times/half-marathon",
    );
  });

  it("serves /watts-per-kg-calculator in English with HTTP 200 despite a non-English NEXT_LOCALE cookie", () => {
    for (const locale of ["zh", "ja", "de"]) {
      const response = proxy(
        new NextRequest("https://www.trainingload.ai/watts-per-kg-calculator", {
          headers: { cookie: `NEXT_LOCALE=${locale}` },
        }),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/watts-per-kg-calculator",
      );
    }
  });

  it("serves /ironman-training-plan in English with HTTP 200 despite a non-English NEXT_LOCALE cookie", () => {
    for (const locale of ["zh", "ja", "de"]) {
      const response = proxy(
        new NextRequest("https://www.trainingload.ai/ironman-training-plan", {
          headers: { cookie: `NEXT_LOCALE=${locale}` },
        }),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/ironman-training-plan",
      );
    }
  });

  it("serves /triathlon-training-plan in English with HTTP 200 despite a non-English NEXT_LOCALE cookie", () => {
    for (const locale of ["zh", "ja", "de"]) {
      const response = proxy(
        new NextRequest("https://www.trainingload.ai/triathlon-training-plan", {
          headers: { cookie: `NEXT_LOCALE=${locale}` },
        }),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/triathlon-training-plan",
      );
    }
  });

  it.each([
    "running-electrolytes",
    "running-form-drills",
    "zone-2-training-guide",
    "hrv-numbers-by-age",
  ])(
    "serves /blog/%s in English with HTTP 200 despite a non-English NEXT_LOCALE cookie",
    (slug) => {
      for (const locale of ["zh", "ja", "de", "pt-BR"]) {
        const response = proxy(
          new NextRequest(`https://www.trainingload.ai/blog/${slug}`, {
            headers: { cookie: `NEXT_LOCALE=${locale}` },
          }),
          event,
        ) as Response;
        expect(response.status).toBe(200);
        expect(response.headers.get("location")).toBeNull();
        expect(response.headers.get("x-middleware-rewrite")).toBe(
          `https://www.trainingload.ai/en/blog/${slug}`,
        );
      }
    },
  );
  it("suggests browser languages on the client without redirecting an English URL", () => {
    const response = proxy(
      new NextRequest("https://www.trainingload.ai/docs", {
        headers: { "accept-language": "zh-CN,zh;q=0.9,en;q=0.8" },
      }),
      event,
    ) as Response;
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-rewrite")).toBe(
      "https://www.trainingload.ai/en/docs",
    );
  });

  it("honors a language the user already chose explicitly", () => {
    const response = proxy(
      new NextRequest("https://www.trainingload.ai/docs?source=directory", {
        headers: { cookie: "NEXT_LOCALE=zh" },
      }),
      event,
    ) as Response;
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://www.trainingload.ai/zh/docs?source=directory",
    );
  });

  it("keeps the statically analyzable proxy config in sync", () => {
    const source = readFileSync(new URL("./proxy.ts", import.meta.url), "utf8");
    const i18nSource = readFileSync(
      new URL("./lib/i18n.ts", import.meta.url),
      "utf8",
    );

    expect(existsSync(new URL("../proxy.ts", import.meta.url))).toBe(false);
    expect(source).toContain(JSON.stringify(PROXY_MATCHER));
    expect(source).toContain("publicHtmlPathFromMarkdown");
    expect(source).toContain("INTERNAL_LOCALE_REWRITE_HEADER");
    expect(i18nSource).toContain('hideLocale: "default-locale"');
  });

  it("matches page routes while excluding APIs and framework assets", () => {
    expect(proxyMatcher.test("/")).toBe(true);
    expect(proxyMatcher.test("/docs")).toBe(true);
    expect(proxyMatcher.test("/zh/docs/guide/product-tour.mdx")).toBe(true);
    expect(proxyMatcher.test("/api")).toBe(false);
    expect(proxyMatcher.test("/api/search")).toBe(false);
    expect(proxyMatcher.test("/api/proxy/public/convert")).toBe(false);
    expect(proxyMatcher.test("/api/docs-markdown/en")).toBe(false);
    expect(proxyMatcher.test("/monitoring")).toBe(false);
    expect(proxyMatcher.test("/monitoring/tunnel")).toBe(false);
    expect(proxyMatcher.test("/api-foo/docs")).toBe(true);
    expect(proxyMatcher.test("/monitoring-foo/docs")).toBe(true);
    expect(proxyMatcher.test("/_next/static/chunk.js")).toBe(false);
    expect(proxyMatcher.test("/favicon.ico")).toBe(false);
  });

  it("rewrites paths starting with api- or monitoring- prefixes to the default locale", () => {
    for (const path of ["/api-foo/docs", "/monitoring-foo/docs"]) {
      const response = proxy(
        new NextRequest(`https://www.trainingload.ai${path}`),
        event,
      ) as Response;

      expect(response.status).toBe(200);
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        `https://www.trainingload.ai/en${path}`,
      );
      expect(response.headers.get("location")).toBeNull();
    }
  });

  it("rewrites an unprefixed English URL once without redirecting it to itself", () => {
    const response = proxy(
      new NextRequest("https://www.trainingload.ai/docs"),
      event,
    ) as Response;

    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-rewrite")).toBe(
      "https://www.trainingload.ai/en/docs",
    );
    expect(response.headers.get("location")).toBeNull();
  });

  it("lets the marked internal locale rewrite reach the App Router only for default-locale paths", () => {
    const allowed = proxy(
      new NextRequest("https://www.trainingload.ai/en/docs", {
        headers: {
          "x-trainingload-internal-locale-rewrite": "1",
        },
      }),
      event,
    ) as Response;

    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("x-middleware-next")).toBe("1");
    expect(allowed.headers.get("location")).toBeNull();

    const spoofed = proxy(
      new NextRequest("https://www.trainingload.ai/invalid-locale/docs", {
        headers: {
          "x-trainingload-internal-locale-rewrite": "1",
        },
      }),
      event,
    ) as Response;

    expect(spoofed.status).toBe(200);
    expect(spoofed.headers.get("x-middleware-next")).toBeNull();
    expect(spoofed.headers.get("x-middleware-rewrite")).toBe(
      "https://www.trainingload.ai/en/invalid-locale/docs",
    );
  });

  it("canonicalizes an external /en URL to the unprefixed form", () => {
    const response = proxy(
      new NextRequest("https://www.trainingload.ai/en/docs"),
      event,
    ) as Response;

    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe(
      "https://www.trainingload.ai/docs",
    );
  });

  it("serves /rss.xml directly without locale redirect or X-Robots-Tag noindex", () => {
    for (const cookie of [
      undefined,
      "NEXT_LOCALE=zh",
      "NEXT_LOCALE=ja",
      "NEXT_LOCALE=de",
    ]) {
      const response = proxy(
        new NextRequest(
          "https://www.trainingload.ai/rss.xml",
          cookie ? { headers: { cookie } } : undefined,
        ),
        event,
      ) as Response;

      expect(response.status).toBe(200);
      expect(response.headers.get("x-middleware-next")).toBe("1");
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBeNull();
      expect(response.headers.get("x-robots-tag")).toBeNull();
    }
  });

  it("serves /running-times/3-mile in English with HTTP 200 rewrite despite a non-English NEXT_LOCALE cookie", () => {
    for (const locale of ["zh", "ja", "de"]) {
      const response = proxy(
        new NextRequest("https://www.trainingload.ai/running-times/3-mile", {
          headers: { cookie: `NEXT_LOCALE=${locale}` },
        }),
        event,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        "https://www.trainingload.ai/en/running-times/3-mile",
      );
    }
  });
});

it("keeps the English band and its shared settings on a 200 rewrite", () => {
  const path = "/pace-band-generator?goal=3%3A30%3A00&interval=km";
  const response = proxy(
    new NextRequest("https://www.trainingload.ai" + path, {
      headers: { cookie: "NEXT_LOCALE=ja" },
    }),
    event,
  ) as Response;
  expect(response.status).toBe(200);
  expect(response.headers.get("location")).toBeNull();
  expect(response.headers.get("x-middleware-rewrite")).toBe(
    "https://www.trainingload.ai/en" + path,
  );
});
