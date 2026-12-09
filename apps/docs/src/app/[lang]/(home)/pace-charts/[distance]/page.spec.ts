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
});
