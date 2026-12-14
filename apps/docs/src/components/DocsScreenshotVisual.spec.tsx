import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DocsScreenshotVisual } from "./DocsScreenshotVisual";
import type { DocsScreenshotMedia } from "@/lib/docs-screenshot";

const desktopThemed: DocsScreenshotMedia = {
  captureId: "calendar-overview",
  platform: "web",
  imageSrc: "/docs/captures/en/calendar-overview.webp",
  darkImageSrc: "/docs/captures/en/calendar-overview-dark.webp",
  width: 1280,
  height: 960,
};

const mobileThemed: DocsScreenshotMedia = {
  captureId: "mobile-calendar",
  platform: "mobile",
  imageSrc: "/docs/mobile/en/mobile-calendar.webp",
  darkImageSrc: "/docs/mobile/en/mobile-calendar-dark.webp",
  width: 640,
  height: 1380,
};

const singleThemeDesktop: DocsScreenshotMedia = {
  captureId: "custom-capture",
  platform: "web",
  imageSrc: "/docs/captures/en/custom.webp",
  width: 1280,
  height: 960,
};

describe("DocsScreenshotVisual priority and preload forwarding", () => {
  it("keeps below-the-fold screenshots lazy without preload scripts by default", () => {
    const html = renderToStaticMarkup(
      createElement(DocsScreenshotVisual, {
        desktop: desktopThemed,
        mobile: mobileThemed,
        address: "demo.trainingload.ai/calendar",
        imageAlt: "Calendar",
        webLabel: "Web",
        mobileLabel: "iOS",
      }),
    );

    expect(html).not.toContain("<script");
    expect(
      html.match(/data-themed-image="true" data-image-ready="false"/g),
    ).toHaveLength(2);
  });

  it("preloads only the primary desktop image when preload and fetchPriority are enabled on a paired visual", () => {
    const html = renderToStaticMarkup(
      createElement(DocsScreenshotVisual, {
        desktop: desktopThemed,
        mobile: mobileThemed,
        address: "demo.trainingload.ai/calendar",
        imageAlt: "Calendar",
        webLabel: "Web",
        mobileLabel: "iOS",
        preload: true,
        fetchPriority: "high",
      }),
    );

    expect(html.match(/<script\b/g)).toHaveLength(1);
    expect(html).toContain('data-fetch-priority="high"');
    expect(
      html.match(/data-themed-image="true" data-image-ready="true"/g),
    ).toHaveLength(1);
    expect(
      html.match(/data-themed-image="true" data-image-ready="false"/g),
    ).toHaveLength(1);
  });

  it("forwards preload and fetchPriority to a mobile-only visual", () => {
    const html = renderToStaticMarkup(
      createElement(DocsScreenshotVisual, {
        mobile: mobileThemed,
        address: "demo.trainingload.ai/calendar",
        imageAlt: "Mobile calendar",
        webLabel: "Web",
        mobileLabel: "iOS",
        fetchPriority: "high",
      }),
    );

    expect(html.match(/<script\b/g)).toHaveLength(1);
    expect(html).toContain('data-fetch-priority="high"');
    expect(html).toContain('data-themed-image="true" data-image-ready="true"');
  });

  it("maps single-theme img loading and fetchpriority without combining high priority and lazy loading", () => {
    const lazyHtml = renderToStaticMarkup(
      createElement(DocsScreenshotVisual, {
        desktop: singleThemeDesktop,
        address: "demo.trainingload.ai/calendar",
        imageAlt: "Custom",
        webLabel: "Web",
        mobileLabel: "iOS",
      }),
    );
    expect(lazyHtml).toContain('loading="lazy"');
    expect(lazyHtml).not.toMatch(/fetchpriority=/i);

    const criticalHtml = renderToStaticMarkup(
      createElement(DocsScreenshotVisual, {
        desktop: singleThemeDesktop,
        address: "demo.trainingload.ai/calendar",
        imageAlt: "Custom",
        webLabel: "Web",
        mobileLabel: "iOS",
        fetchPriority: "high",
      }),
    );
    expect(criticalHtml).toContain('loading="eager"');
    expect(criticalHtml).toMatch(/fetchpriority="high"/i);
    expect(criticalHtml).not.toContain('loading="lazy"');
  });
});
