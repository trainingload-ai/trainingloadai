import "@/i18n/mock-server-translations";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import ja from "@trainingloadai/messages/docs/ja.json";
import { BILINGUAL_EN_JA_PATHS, isLocaleAllowedForPath } from "@/lib/locale-url";
import StepsToMilesCalculatorPage, { generateMetadata } from "./page";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

describe("/steps-to-miles-calculator EN+JA bilingual contract", () => {
  it("rejects all 8 non-EN/JA locales with 404 and keeps EN defaults intact", async () => {
    expect(BILINGUAL_EN_JA_PATHS).toContain("/steps-to-miles-calculator");
    for (const blocked of [
      "zh",
      "zh-hant",
      "de",
      "es",
      "fr",
      "it",
      "ko",
      "pt-BR",
    ]) {
      expect(isLocaleAllowedForPath(blocked, "/steps-to-miles-calculator")).toBe(
        false,
      );
      await expect(
        generateMetadata({ params: Promise.resolve({ lang: blocked }) }),
      ).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      await expect(
        StepsToMilesCalculatorPage({
          params: Promise.resolve({ lang: blocked }),
        }),
      ).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    }

    const enElement = await StepsToMilesCalculatorPage({
      params: Promise.resolve({ lang: "en" }),
    });
    const enHtml = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {enElement}
      </NextIntlClientProvider>,
    );
    expect(enHtml).toContain("Steps to Miles Calculator");
    expect(enHtml).toContain("Distance (Miles)");
    expect(enHtml).toContain('href="/walking-calorie-calculator"');
    expect(enHtml).toContain('href="/running-pace-calculator"');
  });

  it("renders /ja/steps-to-miles-calculator with metric km/cm/kg defaults, exact TDK/H1, 5 FAQs, and zero 404 /ja/* links", async () => {
    const jaMetadata = await generateMetadata({
      params: Promise.resolve({ lang: "ja" }),
    });
    expect(jaMetadata.title).toBe(
      "1万歩は何キロ？歩数・距離(km)計算ツール｜10000歩の距離・時間を自動換算",
    );
    expect(jaMetadata.description).toBe(
      "1万歩（10000歩）・5000歩は何キロ？歩数と身長（または歩幅cm）からウォーキング・ランニングの距離(km)と所要時間・消費カロリーを無料計算。男女別の平均歩幅早見表付き。",
    );
    expect(jaMetadata.alternates).toEqual({
      canonical: "https://www.trainingload.ai/ja/steps-to-miles-calculator",
      languages: {
        en: "https://www.trainingload.ai/steps-to-miles-calculator",
        ja: "https://www.trainingload.ai/ja/steps-to-miles-calculator",
        "x-default": "https://www.trainingload.ai/steps-to-miles-calculator",
      },
    });

    const jaElement = await StepsToMilesCalculatorPage({
      params: Promise.resolve({ lang: "ja" }),
    });
    const jaHtml = renderToStaticMarkup(
      <NextIntlClientProvider locale="ja" messages={ja} timeZone="UTC">
        {jaElement}
      </NextIntlClientProvider>,
    );

    expect(jaHtml.match(/<h1\b/g)).toHaveLength(1);
    expect(jaHtml).toContain("歩数から距離（km）を自動計算");
    expect(jaHtml).toContain("1万歩（10000歩）は何キロ（km）になりますか？");
    expect(jaHtml).toContain("上の「歩幅を直接入力（cm）」に入力してください。");
    expect(jaHtml).toContain("歩幅の設定");
    expect(jaHtml).not.toContain("カスタム歩幅（cm）");
    expect(jaHtml).not.toContain("計算機");
    expect(jaHtml).toContain("換算距離（km）");
    expect(jaHtml).toContain("7.04 km");
    expect(jaHtml).toContain("10,000歩 ≈ 7.0〜7.5 km（歩幅 70〜75 cm）");
    expect(jaHtml).toContain("5,000歩");
    expect(jaHtml).toContain("20,000歩");
    expect(jaHtml).toContain('href="/ja/walking-calorie-calculator"');
    expect(jaHtml).toContain('href="/ja/running-calorie-calculator"');
    expect(jaHtml).toContain('href="/ja/running-pace-calculator"');
    expect(jaHtml).not.toContain("/ja/blog/how-many-miles-is-5000-steps");
    expect(jaHtml).not.toContain("/blog/how-many-miles-is-10000-steps");
    expect(jaHtml).not.toMatch(/Trainingload\.ai|\bHub\b|ハブ|\bv4\b|\bBeta\b/);

    const ldMatches = [
      ...jaHtml.matchAll(
        /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(ldMatches).toHaveLength(1);
    const graph = JSON.parse(ldMatches[0][1])["@graph"] as Array<
      Record<string, unknown>
    >;
    const faqNode = graph.find((node) => node["@type"] === "FAQPage");
    expect(faqNode?.mainEntity).toHaveLength(5);
  });
});
