// @vitest-environment jsdom
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildBlogRssFeed,
  escapeXml,
  formatRssDate,
  getRssSiteUrl,
  inferImageMimeType,
  resolveLocalPublicFileSize,
  RSS_FEED_TITLE,
  rssFeedAlternates,
} from "@/lib/rss";

const ATOM_NS = "http://www.w3.org/2005/Atom";
const DC_NS = "http://purl.org/dc/elements/1.1/";
const MEDIA_NS = "http://search.yahoo.com/mrss/";
const RFC_822_UTC_PATTERN =
  /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/;

function parseXmlDocument(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  const parserError = doc.querySelector("parsererror");
  expect(parserError).toBeNull();
  return doc;
}

describe("RSS 2.0 feed builder", () => {
  it("escapes XML special characters and strips invalid XML 1.0 control characters", () => {
    expect(escapeXml(`A & B <tag> "quote" 'single'\u0000\u0007`)).toBe(
      "A &amp; B &lt;tag&gt; &quot;quote&quot; &apos;single&apos;",
    );
  });

  it("formats RFC 822 UTC dates deterministically with safe fallback for invalid values", () => {
    expect(formatRssDate("2026-12-15")).toBe("Tue, 15 Dec 2026 00:00:00 GMT");
    expect(formatRssDate(new Date("2026-08-23T00:00:00.000Z"))).toBe(
      "Sun, 23 Aug 2026 00:00:00 GMT",
    );
    expect(formatRssDate("not-a-date")).toBe("Thu, 01 Jan 2026 00:00:00 GMT");
    expect(formatRssDate(undefined)).toBe("Thu, 01 Jan 2026 00:00:00 GMT");
  });

  it("normalizes site URLs and builds RSS auto-discovery alternates", () => {
    expect(getRssSiteUrl({})).toBe("https://www.trainingload.ai");
    expect(
      getRssSiteUrl({ NEXT_PUBLIC_BASE_URL: "https://docs.example.com///" }),
    ).toBe("https://docs.example.com");

    expect(rssFeedAlternates("https://www.trainingload.ai/")).toEqual({
      "application/rss+xml": [
        {
          title: RSS_FEED_TITLE,
          url: "https://www.trainingload.ai/rss.xml",
        },
      ],
    });
  });

  it("infers image MIME types even when version query strings are present", () => {
    expect(inferImageMimeType("/og/home.jpg?v=20261123")).toBe("image/jpeg");
    expect(inferImageMimeType("https://www.trainingload.ai/og/post.PNG")).toBe(
      "image/png",
    );
    expect(inferImageMimeType("/images/hero.webp")).toBe("image/webp");
    expect(inferImageMimeType("/images/no-extension")).toBeUndefined();
  });

  it("generates valid RSS 2.0 + Atom + DC + Media RSS XML with deterministic sorting and filtering", () => {
    const xml = buildBlogRssFeed(
      [
        {
          path: "en/older-post",
          slugs: ["older-post"],
          data: {
            title: "Older & Smarter <Training> 'Guide'",
            description: 'Compare "A" & "B" < 100%',
            author: "Alex & Co.",
            date: "2026-10-15",
            tags: ["running", "Running", "  aerobic base  ", ""],
            socialImage: "/og/running-electrolytes.png",
          },
        },
        {
          path: "en/tie-b",
          slugs: ["tie-b"],
          data: {
            title: "Tie Post B",
            description: "Published on the same day as tie-a.",
            date: "2026-12-15",
            tags: ["zone 2"],
            image: "/blog/training-load/cover-en.png",
          },
        },
        {
          path: "en/tie-a",
          slugs: ["tie-a"],
          data: {
            title: "Tie Post A",
            description: "Should sort before tie-b on identical date.",
            date: "2026-12-15",
            tags: ["hrv", "HRV"],
            // Missing socialImage and image -> falls back to default site OG image.
          },
        },
        {
          path: "en/draft-post",
          slugs: ["draft-post"],
          data: {
            title: "Unpublished Draft",
            description: "Should never appear.",
            date: "2026-12-20",
            draft: true,
          },
        },
        {
          path: "zh/chinese-post",
          slugs: ["chinese-post"],
          data: {
            title: "中文博客文章",
            description: "Must not be mixed into the English RSS feed.",
            date: "2026-12-21",
          },
        },
      ],
      {
        siteUrl: "https://www.trainingload.ai/",
      },
    );

    const doc = parseXmlDocument(xml);
    const rss = doc.documentElement;
    expect(rss.tagName).toBe("rss");
    expect(rss.getAttribute("version")).toBe("2.0");

    const channel = doc.querySelector("rss > channel");
    expect(channel).not.toBeNull();
    expect(channel?.querySelector("title")?.textContent).toBe(
      "Trainingload.ai Blog",
    );
    expect(channel?.querySelector("link")?.textContent).toBe(
      "https://www.trainingload.ai/blog",
    );
    expect(channel?.querySelector("language")?.textContent).toBe("en");
    expect(channel?.querySelector("lastBuildDate")?.textContent).toBe(
      "Tue, 15 Dec 2026 00:00:00 GMT",
    );

    const atomLink = channel?.getElementsByTagNameNS(ATOM_NS, "link")[0];
    expect(atomLink?.getAttribute("href")).toBe(
      "https://www.trainingload.ai/rss.xml",
    );
    expect(atomLink?.getAttribute("rel")).toBe("self");
    expect(atomLink?.getAttribute("type")).toBe("application/rss+xml");

    const channelImage = channel?.querySelector("image");
    expect(channelImage?.querySelector("url")?.textContent).toBe(
      "https://www.trainingload.ai/LOGO.png",
    );
    expect(channelImage?.querySelector("title")?.textContent).toBe(
      "Trainingload.ai Blog",
    );
    expect(channelImage?.querySelector("link")?.textContent).toBe(
      "https://www.trainingload.ai/blog",
    );

    const items = [...doc.querySelectorAll("rss > channel > item")];
    expect(items).toHaveLength(3);

    // Deterministic order: 2026-12-15 tie-a, 2026-12-15 tie-b, 2026-10-15 older-post.
    expect(items.map((item) => item.querySelector("link")?.textContent)).toEqual([
      "https://www.trainingload.ai/blog/tie-a",
      "https://www.trainingload.ai/blog/tie-b",
      "https://www.trainingload.ai/blog/older-post",
    ]);

    // Tie-a falls back to default OG JPEG image and resolves real file size.
    const firstItem = items[0]!;
    expect(firstItem.querySelector("guid")?.getAttribute("isPermaLink")).toBe(
      "true",
    );
    expect(firstItem.querySelector("guid")?.textContent).toBe(
      "https://www.trainingload.ai/blog/tie-a",
    );
    expect(firstItem.querySelector("pubDate")?.textContent).toMatch(
      RFC_822_UTC_PATTERN,
    );
    expect(
      firstItem.getElementsByTagNameNS(DC_NS, "creator")[0]?.textContent,
    ).toBe("Trainingload.ai Team");
    expect(
      [...firstItem.querySelectorAll("category")].map((el) => el.textContent),
    ).toEqual(["hrv"]);

    const firstMediaContent = firstItem.getElementsByTagNameNS(
      MEDIA_NS,
      "content",
    )[0];
    expect(firstMediaContent?.getAttribute("url")).toBe(
      "https://www.trainingload.ai/og/home.jpg?v=20261123",
    );
    expect(firstMediaContent?.getAttribute("medium")).toBe("image");
    expect(firstMediaContent?.getAttribute("type")).toBe("image/jpeg");

    const firstMediaThumb = firstItem.getElementsByTagNameNS(
      MEDIA_NS,
      "thumbnail",
    )[0];
    expect(firstMediaThumb?.getAttribute("url")).toBe(
      "https://www.trainingload.ai/og/home.jpg?v=20261123",
    );

    const firstEnclosure = firstItem.querySelector("enclosure");
    const homeOgBytes = fs.statSync(
      path.join(process.cwd(), "public", "og", "home.jpg"),
    ).size;
    expect(firstEnclosure?.getAttribute("url")).toBe(
      "https://www.trainingload.ai/og/home.jpg?v=20261123",
    );
    expect(firstEnclosure?.getAttribute("length")).toBe(String(homeOgBytes));
    expect(firstEnclosure?.getAttribute("type")).toBe("image/jpeg");

    // Older post checks XML unescaping via DOMParser & deduplicated tags.
    const thirdItem = items[2]!;
    expect(thirdItem.querySelector("title")?.textContent).toBe(
      "Older & Smarter <Training> 'Guide'",
    );
    expect(thirdItem.querySelector("description")?.textContent).toBe(
      'Compare "A" & "B" < 100%',
    );
    expect(
      thirdItem.getElementsByTagNameNS(DC_NS, "creator")[0]?.textContent,
    ).toBe("Alex & Co.");
    expect(
      [...thirdItem.querySelectorAll("category")].map((el) => el.textContent),
    ).toEqual(["running", "aerobic base"]);
    expect(xml).not.toContain("<author>");
    expect(xml).not.toContain("中文博客文章");
    expect(xml).not.toContain("Unpublished Draft");
  });

  it("omits enclosure when image is remote, missing, zero-byte, or attempts path traversal", () => {
    const tempPublicDir = fs.mkdtempSync(path.join(os.tmpdir(), "rss-public-"));
    try {
      fs.writeFileSync(path.join(tempPublicDir, "empty.png"), "");
      fs.writeFileSync(path.join(tempPublicDir, "valid.webp"), "RIFFxxxxWEBP");

      expect(
        resolveLocalPublicFileSize(
          "/../../package.json",
          "https://www.trainingload.ai",
          tempPublicDir,
        ),
      ).toBeUndefined();
      expect(
        resolveLocalPublicFileSize(
          "/empty.png",
          "https://www.trainingload.ai",
          tempPublicDir,
        ),
      ).toBeUndefined();
      expect(
        resolveLocalPublicFileSize(
          "/valid.webp",
          "https://www.trainingload.ai",
          tempPublicDir,
        ),
      ).toBe(12);

      const xml = buildBlogRssFeed(
        [
          {
            path: "en/remote-image",
            slugs: ["remote-image"],
            data: {
              title: "Remote Image",
              description: "Uses an external CDN image.",
              date: "2026-12-10",
              socialImage: "https://cdn.example.com/cover.webp",
            },
          },
          {
            path: "en/empty-image",
            slugs: ["empty-image"],
            data: {
              title: "Zero Byte Image",
              description: "Must not emit enclosure length=0.",
              date: "2026-12-09",
              socialImage: "/empty.png",
            },
          },
          {
            path: "en/valid-webp",
            slugs: ["valid-webp"],
            data: {
              title: "Valid WebP",
              description: "Emits enclosure with real byte size.",
              date: "2026-12-08",
              socialImage: "/valid.webp",
            },
          },
        ],
        {
          siteUrl: "https://www.trainingload.ai",
          publicDir: tempPublicDir,
        },
      );

      const doc = parseXmlDocument(xml);
      const items = [...doc.querySelectorAll("rss > channel > item")];
      expect(items).toHaveLength(3);

      expect(items[0]?.querySelector("enclosure")).toBeNull();
      expect(
        items[0]?.getElementsByTagNameNS(MEDIA_NS, "content")[0]?.getAttribute(
          "type",
        ),
      ).toBe("image/webp");

      expect(items[1]?.querySelector("enclosure")).toBeNull();
      expect(xml).not.toContain('length="0"');

      const validEnclosure = items[2]?.querySelector("enclosure");
      expect(validEnclosure?.getAttribute("length")).toBe("12");
      expect(validEnclosure?.getAttribute("type")).toBe("image/webp");
    } finally {
      fs.rmSync(tempPublicDir, { recursive: true, force: true });
    }
  });
});
