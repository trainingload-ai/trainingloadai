import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  THEME_IMAGE_PRELOAD_INLINE_SCRIPT,
  ThemedImage,
  densitySrcSetFromSrcSet,
  imageSetFromSrcSet,
} from "@/components/ThemedImage";

const externalSource = readFileSync(
  new URL("../../public/theme-image-preload.js", import.meta.url),
  "utf8",
);

function preload(
  scriptSource: string,
  {
    theme,
    systemDark = false,
    mobile = false,
    storageDenied = false,
    dataset = {},
  }: {
    theme?: string;
    systemDark?: boolean;
    mobile?: boolean;
    storageDenied?: boolean;
    dataset?: Record<string, string | undefined>;
  },
) {
  const links: Record<string, string>[] = [];
  runInNewContext(scriptSource, {
    localStorage: {
      getItem: () => {
        if (storageDenied) throw new Error("Storage unavailable");
        return theme;
      },
    },
    matchMedia: (query: string) => ({
      matches: query.includes("color-scheme") ? systemDark : mobile,
    }),
    document: {
      currentScript: {
        dataset: {
          desktopLight: "/desktop.webp 1x, /desktop-2x.webp 2x",
          desktopDark: "/desktop-dark.webp",
          mobileLight: "/mobile.webp",
          mobileDark: "/mobile-dark.webp",
          ...dataset,
        },
      },
      createElement: () => ({}),
      head: { append: (link: Record<string, string>) => links.push(link) },
    },
  });
  return links;
}

describe.each([
  { name: "inline", scriptSource: THEME_IMAGE_PRELOAD_INLINE_SCRIPT },
  { name: "external", scriptSource: externalSource },
])("critical screenshot preloading ($name script)", ({ scriptSource }) => {
  it.each([
    { theme: "dark", systemDark: false, expected: "/desktop-dark.webp" },
    { theme: "light", systemDark: true, expected: "/desktop.webp" },
  ])(
    "honors a persisted $theme override without preloading the system variant",
    ({ expected, ...options }) => {
      const links = preload(scriptSource, options);
      expect(links).toHaveLength(1);
      expect(links[0]).toMatchObject({
        href: expected,
        rel: "preload",
        as: "image",
        fetchPriority: "high",
      });
    },
  );
  it("keeps density candidates for the browser to choose", () => {
    expect(preload(scriptSource, { theme: "light" })[0]?.imageSrcset).toBe(
      "/desktop.webp 1x, /desktop-2x.webp 2x",
    );
  });
  it("falls back to the current system preference when storage is blocked", () => {
    expect(
      preload(scriptSource, {
        storageDenied: true,
        systemDark: true,
        mobile: true,
      })[0]?.href,
    ).toBe("/mobile-dark.webp");
  });
  it("forwards optional imageSizes and omits fetchPriority when set to auto", () => {
    const links = preload(scriptSource, {
      theme: "light",
      dataset: {
        desktopSizes: "(min-width: 1280px) 1152px, 92vw",
        fetchPriority: "auto",
      },
    });
    expect(links[0]?.imageSizes).toBe("(min-width: 1280px) 1152px, 92vw");
    expect(links[0]?.fetchPriority).toBeUndefined();
  });
});

describe("ThemedImage srcSet conversion and inline preload SSR", () => {
  it("converts width-descriptor srcSets into bounded 1x/2x image-set candidates without w=3840", () => {
    const widthSrcSet = [
      "/_next/image?url=%2Fhero.png&w=640&q=75 640w",
      "/_next/image?url=%2Fhero.png&w=1080&q=75 1080w",
      "/_next/image?url=%2Fhero.png&w=1200&q=75 1200w",
      "/_next/image?url=%2Fhero.png&w=1920&q=75 1920w",
      "/_next/image?url=%2Fhero.png&w=2048&q=75 2048w",
      "/_next/image?url=%2Fhero.png&w=3840&q=75 3840w",
    ].join(", ");

    const density = densitySrcSetFromSrcSet(widthSrcSet, 1152, 1920);
    expect(density).toBe(
      "/_next/image?url=%2Fhero.png&w=1200&q=75 1x, /_next/image?url=%2Fhero.png&w=1920&q=75 2x",
    );
    expect(density).not.toContain("w=3840");

    const imageSet = imageSetFromSrcSet(widthSrcSet, 1152, 1920);
    expect(imageSet).toBe(
      'image-set(url("/_next/image?url=%2Fhero.png&w=1200&q=75") 1x, url("/_next/image?url=%2Fhero.png&w=1920&q=75") 2x)',
    );
    expect(imageSet).not.toMatch(/\d+w/);
  });

  it("inlines the theme preload script for eager hero images instead of fetching an external script", () => {
    const html = renderToStaticMarkup(
      createElement(ThemedImage, {
        light: 'image-set(url("/light.webp") 1x)',
        dark: 'image-set(url("/dark.webp") 1x)',
        alt: "Hero preview",
        width: 1440,
        height: 960,
        eager: true,
        fetchPriority: "high",
        preload: {
          light: "/light.webp 1x",
          dark: "/dark.webp 1x",
        },
      }),
    );

    expect(html).not.toContain("/theme-image-preload.js");
    expect(html).toContain('data-desktop-light="/light.webp 1x"');
    expect(html).toContain('data-desktop-dark="/dark.webp 1x"');
    expect(html).toContain('data-fetch-priority="high"');
    expect(html).toContain('data-image-ready="true"');
    expect(html).toContain("document.currentScript");
  });

  it("omits the preload script when eager is false", () => {
    const html = renderToStaticMarkup(
      createElement(ThemedImage, {
        light: 'image-set(url("/light.webp") 1x)',
        dark: 'image-set(url("/dark.webp") 1x)',
        alt: "Below fold preview",
        width: 1440,
        height: 960,
        eager: false,
        preload: {
          light: "/light.webp 1x",
          dark: "/dark.webp 1x",
        },
      }),
    );

    expect(html).not.toContain("<script");
    expect(html).toContain('data-image-ready="false"');
  });
});
