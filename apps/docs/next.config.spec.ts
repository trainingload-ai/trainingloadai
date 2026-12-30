import { describe, expect, it } from "vitest";
import nextConfig from "./next.config.mjs";

describe("docs next.config.mjs performance and caching policy", () => {
  it("enables WebP-only image optimization with a 30-day minimum cache TTL and bounded in-memory cache", () => {
    expect(nextConfig.images?.formats).toEqual(["image/webp"]);
    expect(nextConfig.images?.minimumCacheTTL).toBe(2592000);
    expect(nextConfig.cacheMaxMemorySize).toBe(16 * 1024 * 1024);
    expect(nextConfig.outputFileTracingIncludes?.["/api/search"]).toEqual([
      "./.generated/search-index/*.json",
    ]);
    expect(nextConfig.experimental?.preloadEntriesOnStart).toBe(false);
  });

  it("configures static asset Cache-Control headers without caching /api/* or /_next/*", async () => {
    const headerRules = (await nextConfig.headers?.()) ?? [];

    const staticRule = headerRules.find(
      (rule) =>
        !rule.has &&
        rule.headers.some(
          (header) =>
            header.key === "Cache-Control" &&
            header.value === "public, max-age=86400, stale-while-revalidate=604800",
        ),
    );
    const versionedRule = headerRules.find(
      (rule) =>
        rule.has?.some((cond) => cond.type === "query" && cond.key === "v") &&
        rule.headers.some(
          (header) =>
            header.key === "Cache-Control" &&
            header.value === "public, max-age=31536000, immutable",
        ),
    );

    expect(staticRule).toBeDefined();
    expect(versionedRule).toBeDefined();

    // Verify the static asset pattern matches public images/SVGs/fonts
    // and never matches dynamic API routes or Next internal assets.
    const pattern = new RegExp(`^${staticRule!.source}$`);
    expect(pattern.test("/LOGO_DARK.svg")).toBe(true);
    expect(pattern.test("/5k-training-plan/web-plan-v2-en.png")).toBe(true);
    expect(pattern.test("/ftp-calculator/web-pmc.webp")).toBe(true);
    expect(pattern.test("/fonts/custom.woff2")).toBe(true);

    expect(pattern.test("/api/search")).toBe(false);
    expect(pattern.test("/api/proxy/user/avatar.png")).toBe(false);
    expect(pattern.test("/api/docs-markdown/en/guide/ai-coach")).toBe(false);
    expect(pattern.test("/_next/static/media/logo.svg")).toBe(false);
    expect(pattern.test("/_next/image")).toBe(false);
    expect(pattern.test("/docs/guide/ai-coach")).toBe(false);
  });
});
