import "@/i18n/mock-server-translations";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import StepsToMilesCalculatorPage from "./page";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

describe("/steps-to-miles-calculator related links locale guard", () => {
  it("links directly to English-only /walking-calorie-calculator on non-English locales while prefixing multilingual routes", async () => {
    const element = await StepsToMilesCalculatorPage({
      params: Promise.resolve({ lang: "zh" }),
    });
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {element}
      </NextIntlClientProvider>,
    );

    expect(html).toContain('href="/walking-calorie-calculator"');
    expect(html).not.toContain('href="/zh/walking-calorie-calculator"');
    expect(html).toContain('href="/zh/running-pace-calculator"');
  });
});
