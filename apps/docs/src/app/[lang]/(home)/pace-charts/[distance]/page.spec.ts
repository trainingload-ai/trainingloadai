import "@/i18n/mock-server-translations";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import Page, { generateMetadata } from "./page";

describe("pace chart route validation", () => {
  it.each(["unknown", "constructor", "toString", "__proto__"])(
    "returns not found without failing metadata for %s",
    async (distance) => {
      const props = { params: Promise.resolve({ lang: "en", distance }) };
      await expect(Page(props)).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      await expect(generateMetadata(props)).resolves.toEqual({});
    },
  );

  it("links the 2:00:00 half marathon row back to /pace-charts/half-marathon/2-00", async () => {
    const element = await Page({
      params: Promise.resolve({ lang: "en", distance: "half-marathon" }),
    });
    const html = renderToStaticMarkup(element);
    expect(html).toContain('href="/pace-charts/half-marathon/2-00"');
    expect(html).toContain(">2:00:00</a>");
  });

  it("links the 1:45:00 half marathon row to /pace-charts/half-marathon/1-45 on English only and never emits non-EN /pace-charts/half-marathon/1-45 links", async () => {
    const enElement = await Page({
      params: Promise.resolve({ lang: "en", distance: "half-marathon" }),
    });
    const enHtml = renderToStaticMarkup(enElement);
    expect(enHtml).toContain('href="/pace-charts/half-marathon/1-45"');
    expect(enHtml).toContain(">1:45:00</a>");

    const zhElement = await Page({
      params: Promise.resolve({ lang: "zh", distance: "half-marathon" }),
    });
    const zhHtml = renderToStaticMarkup(zhElement);
    expect(zhHtml).not.toContain("/zh/pace-charts/half-marathon/1-45");
    expect(zhHtml).not.toContain('href="/pace-charts/half-marathon/1-45"');
  });

  it("renders a reciprocal link to /running-times/5k on English /pace-charts/5k and never emits non-EN prefixed /running-times/5k links", async () => {
    const enElement = await Page({
      params: Promise.resolve({ lang: "en", distance: "5k" }),
    });
    const enHtml = renderToStaticMarkup(enElement);
    expect(enHtml).toContain('href="/running-times/5k"');
    expect(enHtml).toContain("Average 5K Time by Age");

    const zhElement = await Page({
      params: Promise.resolve({ lang: "zh", distance: "5k" }),
    });
    const zhHtml = renderToStaticMarkup(zhElement);
    expect(zhHtml).not.toContain("/zh/running-times/5k");
    expect(zhHtml).not.toContain("/running-times/5k");
  });

  it("renders a reciprocal link to /running-times/half-marathon on English /pace-charts/half-marathon and never emits non-EN links", async () => {
    const enElement = await Page({
      params: Promise.resolve({ lang: "en", distance: "half-marathon" }),
    });
    const enHtml = renderToStaticMarkup(enElement);
    expect(enHtml).toContain('href="/running-times/half-marathon"');
    expect(enHtml).toContain("Average Half Marathon Time by Age");

    const zhElement = await Page({
      params: Promise.resolve({ lang: "zh", distance: "half-marathon" }),
    });
    const zhHtml = renderToStaticMarkup(zhElement);
    expect(zhHtml).not.toContain("/zh/running-times/half-marathon");
    expect(zhHtml).not.toContain("/running-times/half-marathon");
  });

  it("renders a reciprocal link to /running-times/marathon on English /pace-charts/marathon and never emits non-EN prefixed /running-times/marathon links", async () => {
    const enElement = await Page({
      params: Promise.resolve({ lang: "en", distance: "marathon" }),
    });
    const enHtml = renderToStaticMarkup(enElement);
    expect(enHtml).toContain('href="/running-times/marathon"');
    expect(enHtml).toContain("Average Marathon Time by Age");

    const zhElement = await Page({
      params: Promise.resolve({ lang: "zh", distance: "marathon" }),
    });
    const zhHtml = renderToStaticMarkup(zhElement);
    expect(zhHtml).not.toContain("/zh/running-times/marathon");
    expect(zhHtml).not.toContain("/running-times/marathon");
  });

  it("links the 3:45:00 marathon row to /pace-charts/marathon/3-45 on English only and never emits non-EN /pace-charts/marathon/3-45 links", async () => {
    const enElement = await Page({
      params: Promise.resolve({ lang: "en", distance: "marathon" }),
    });
    const enHtml = renderToStaticMarkup(enElement);
    expect(enHtml).toContain('href="/pace-charts/marathon/3-45"');
    expect(enHtml).toContain(">3:45:00</a>");

    const zhElement = await Page({
      params: Promise.resolve({ lang: "zh", distance: "marathon" }),
    });
    const zhHtml = renderToStaticMarkup(zhElement);
    expect(zhHtml).not.toContain("/zh/pace-charts/marathon/3-45");
    expect(zhHtml).not.toContain('href="/pace-charts/marathon/3-45"');
  });
});
