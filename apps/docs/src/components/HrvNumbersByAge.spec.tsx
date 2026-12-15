// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { optimizeSeoText } from "@/lib/seo-metadata";
import { HrvNumbersByAge } from "./HrvNumbersByAge";
import { HrvGuideLink } from "./HrvGuideLink";
import { llmFreeToolPages, localizedPageUrls } from "@/lib/llms-catalog";

const path = "/blog/hrv-numbers-by-age";
const copy = en.hrvNumbersByAge;

describe("HRV age guide", () => {
  it("renders the ECG data, device table, example and FAQs without hydration", () => {
    const markup = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" timeZone="UTC" messages={en}>
        <HrvNumbersByAge />
      </NextIntlClientProvider>,
    );
    const doc = new DOMParser().parseFromString(markup, "text/html");
    const [ecg, devices] = doc.querySelectorAll("table");
    expect(ecg.caption?.textContent).toContain("2nd–98th");
    expect(ecg.querySelectorAll("tbody th[scope=row]")).toHaveLength(13);
    expect(ecg.textContent).toContain("4.87–110.5");
    expect(ecg.textContent).toContain("75+");
    expect(devices.caption?.textContent).toBe(copy.devices.caption);
    expect(devices.querySelectorAll("tbody tr")).toHaveLength(4);
    expect(doc.querySelector('[role="status"]')?.textContent).toContain(
      "-9.4%",
    );
    expect(doc.querySelector("img")?.alt).toBe(copy.age.alt);
    expect(doc.querySelectorAll("h3")).toHaveLength(5);
    for (const faq of copy.faq)
      expect(doc.body.textContent).toContain(faq.answer);
  });

  it("keeps the reviewed title and description within the snippet limits", () => {
    const { title, description } = copy.metadata;
    expect(
      optimizeSeoText({
        title,
        description,
        locale: "en",
        context: "docs",
        optimizeShortTitle: true,
        optimizeShortDescription: true,
      }),
    ).toMatchObject({ title, description });
  });

  it("limits links and the machine-readable catalog to English", () => {
    expect(renderToStaticMarkup(<HrvGuideLink lang="de" />)).toBe("");
    expect(renderToStaticMarkup(<HrvGuideLink lang="en" />)).toContain(path);
    expect(llmFreeToolPages.find((row) => row.path === path)?.title).toBe(
      copy.metadata.title,
    );
    expect(
      localizedPageUrls("https://www.trainingload.ai", path).map(
        (row) => row.lang,
      ),
    ).toEqual(["en"]);
  });
});
