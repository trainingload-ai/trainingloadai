import { describe, expect, it } from "vitest";
import { readZone2Inputs } from "@/app/[lang]/(home)/zone-2-heart-rate-calculator/share-inputs";
import { readPowerZonesInputs } from "@/app/[lang]/(home)/power-zones-calculator/share-inputs";
import { zone2Preview } from "./zone-2-training";
import { zone2GuideLink } from "./zone-2-guide";
import { llmFreeToolPages } from "./llms-catalog";
import {
  buildLocalePathname,
  canSwitchLocale,
  usesBlogIndexForLocaleSwitch,
} from "./locale-options";
import { buildLocaleSuggestionHref } from "./locale-suggestion";
import { seoIndexedLanguagesForPath } from "./locale-url";

describe("Zone 2 guide", () => {
  it("uses sport-specific Friel bands and assigns the rounded upper edge to Z3", () => {
    expect(zone2Preview("cycling", "lthr", "168")).toMatchObject({
      low: 136,
      high: 150,
    });
    expect(zone2Preview("running", "lthr", "168")).toMatchObject({
      low: 143,
      high: 150,
    });
    expect(zone2Preview("running", "lthr", "170")).toMatchObject({
      low: 145,
      high: 152,
    });
    expect(zone2Preview("running", "maxHr", "185")).toMatchObject({
      low: 111,
      high: 129,
    });
    expect(zone2Preview("cycling", "maxHr", "190")).toMatchObject({
      low: 114,
      high: 132,
    });
  });

  it("rounds exact half beats up before assigning the 70% boundary to Z3", () => {
    expect(zone2Preview("running", "maxHr", "165")?.high).toBe(115);
    expect(zone2Preview("cycling", "maxHr", "175")?.high).toBe(122);
  });

  it("passes the selected anchor to the heart rate calculator", () => {
    for (const method of ["lthr", "maxHr"] as const) {
      const preview = zone2Preview("running", method, "176")!;
      const url = new URL(preview.href, "https://www.trainingload.ai");
      expect(url.pathname).toBe("/zone-2-heart-rate-calculator");
      expect(
        readZone2Inputs(Object.fromEntries(url.searchParams)),
      ).toMatchObject({
        method,
        [method]: "176",
      });
    }
  });

  it("rounds the printed Coggan range and passes FTP to the power calculator", () => {
    const preview = zone2Preview("cycling", "ftp", "250")!;
    expect(preview).toMatchObject({ low: 140, high: 188 });
    const url = new URL(preview.href, "https://www.trainingload.ai");
    expect(url.pathname).toBe("/power-zones-calculator");
    expect(
      readPowerZonesInputs(Object.fromEntries(url.searchParams)),
    ).toMatchObject({
      model: "COGGAN",
      baseType: "FTP",
      base: "250",
    });
    expect(zone2Preview("running", "ftp", "250")).toBeNull();
  });

  it("rejects invalid fields instead of sharing a stale result", () => {
    for (const text of ["", " ", "0", "-2", "170.5", "1e2", "NaN", "251"]) {
      expect(zone2Preview("running", "lthr", text)).toBeNull();
    }
    expect(zone2Preview("cycling", "ftp", "2001")).toBeNull();
  });

  it("keeps manual language switches available with a translated blog index fallback", () => {
    for (const path of [
      "/blog/zone-2-training-guide",
      "/en/blog/zone-2-training-guide/",
    ]) {
      expect(canSwitchLocale(path)).toBe(true);
      expect(usesBlogIndexForLocaleSwitch(path)).toBe(true);
      expect(buildLocaleSuggestionHref(path, "ja")).toBe("/ja/blog");
    }
    expect(usesBlogIndexForLocaleSwitch("/pace-charts/5k")).toBe(false);
  });

  it("keeps calculator links and the catalog entry English-only", () => {
    const path = "/blog/zone-2-training-guide";
    expect(seoIndexedLanguagesForPath(path)).toEqual(["en"]);
    expect(zone2GuideLink("en")?.href).toBe(path);
    expect(buildLocalePathname(path, "en")).toBe(path);
    expect(buildLocalePathname(path, "ja")).toBe("/ja/blog");
    expect(buildLocalePathname("/blog/what-is-training-load", "ja")).toBe(
      "/ja/blog/what-is-training-load",
    );
    expect(zone2GuideLink("zh")).toBeNull();
    expect(zone2GuideLink("de")).toBeNull();
    expect(llmFreeToolPages.filter((page) => page.path === path)).toHaveLength(
      1,
    );
  });
});
