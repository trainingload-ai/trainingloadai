import "@/i18n/mock-server-translations";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AlternativesPage from "./page";

describe("/alternatives English-only competitor link guard", () => {
  it("renders the Garmin Connect, ChatGPT & Claude, and Strava alternative cards and JSON-LD entries on English /alternatives", async () => {
    const element = await AlternativesPage({
      params: Promise.resolve({ lang: "en" }),
    });
    const html = renderToStaticMarkup(element);

    expect(html).toContain(
      'href="/docs/guide/garmin-connect-alternative-for-training-load"',
    );
    expect(html).toContain("Garmin Connect alternative for training load");
    expect(html).toContain(
      "https://www.trainingload.ai/docs/guide/garmin-connect-alternative-for-training-load",
    );
    expect(html).toContain(
      'href="/docs/guide/strava-alternative-for-training-load"',
    );
    expect(html).toContain("Strava alternative for training load");
    expect(html).toContain(
      "https://www.trainingload.ai/docs/guide/strava-alternative-for-training-load",
    );

    expect(html).toContain(
      'href="/docs/guide/chatgpt-and-claude-alternative-for-training-load"',
    );
    expect(html).toContain("ChatGPT &amp; Claude running coach vs. TrainingLoad.ai");
    expect(html).toContain(
      "https://www.trainingload.ai/docs/guide/chatgpt-and-claude-alternative-for-training-load",
    );
    expect(html).toContain("Looking for a TrainingPeaks alternative?");
    expect(html).toContain(
      "Read our full TrainingPeaks vs. TrainingLoad.ai guide",
    );
    expect(html).toContain(
      'href="/docs/guide/trainingpeaks-alternative-for-training-load"',
    );
  });

  it.each(["zh", "ja", "zh-hant", "de", "es", "fr", "it", "ko", "pt-BR"])(
    "never outputs non-English Garmin Connect, ChatGPT & Claude, or Strava alternative links or JSON-LD URLs on /%s/alternatives",
    async (lang) => {
      const element = await AlternativesPage({
        params: Promise.resolve({ lang }),
      });
      const html = renderToStaticMarkup(element);

      expect(html).not.toContain(
        "garmin-connect-alternative-for-training-load",
      );
      expect(html).not.toContain(
        `/${lang}/docs/guide/garmin-connect-alternative-for-training-load`,
      );
      expect(html).not.toContain("strava-alternative-for-training-load");
      expect(html).not.toContain(
        `/${lang}/docs/guide/strava-alternative-for-training-load`,
      );
      expect(html).not.toContain(
        "chatgpt-and-claude-alternative-for-training-load",
      );
      expect(html).not.toContain(
        `/${lang}/docs/guide/chatgpt-and-claude-alternative-for-training-load`,
      );
      expect(html).not.toContain("Looking for a TrainingPeaks alternative?");
      expect(html).not.toContain(
        "Read our full TrainingPeaks vs. TrainingLoad.ai guide",
      );
      expect(html).not.toContain(
        'href="/docs/guide/trainingpeaks-alternative-for-training-load"',
      );
    },
  );
});
