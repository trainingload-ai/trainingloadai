import "@/i18n/mock-server-translations";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AlternativesPage from "./page";

describe("/alternatives English-only Strava link guard", () => {
  it("renders the Strava alternative card and JSON-LD entry on English /alternatives", async () => {
    const element = await AlternativesPage({
      params: Promise.resolve({ lang: "en" }),
    });
    const html = renderToStaticMarkup(element);

    expect(html).toContain(
      'href="/docs/guide/strava-alternative-for-training-load"',
    );
    expect(html).toContain("Strava alternative for training load");
    expect(html).toContain(
      "https://www.trainingload.ai/docs/guide/strava-alternative-for-training-load",
    );
  });

  it.each(["zh", "ja", "zh-hant", "de", "es", "fr", "it", "ko", "pt-BR"])(
    "never outputs a non-English Strava alternative link or JSON-LD URL on /%s/alternatives",
    async (lang) => {
      const element = await AlternativesPage({
        params: Promise.resolve({ lang }),
      });
      const html = renderToStaticMarkup(element);

      expect(html).not.toContain("strava-alternative-for-training-load");
      expect(html).not.toContain(
        `/${lang}/docs/guide/strava-alternative-for-training-load`,
      );
    },
  );
});
