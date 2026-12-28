import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("/api/docs-markdown/[lang]/[[...slug]] disk-based route", () => {
  it("serves root index.mdx, folder index.mdx, and nested .mdx directly from disk with expected headers", async () => {
    const rootRes = await GET(
      new Request("https://www.trainingload.ai/api/docs-markdown/en"),
      { params: Promise.resolve({ lang: "en" }) },
    );
    expect(rootRes.status).toBe(200);
    expect(rootRes.headers.get("content-type")).toBe(
      "text/markdown; charset=utf-8",
    );
    expect(rootRes.headers.get("content-language")).toBe("en");
    expect(rootRes.headers.get("link")).toBe(
      '<https://www.trainingload.ai/docs>; rel="canonical"',
    );
    expect(rootRes.headers.get("x-robots-tag")).toBe("noindex, follow");
    const rootText = await rootRes.text();
    expect(rootText).toContain("# Trainingload.ai Documentation");
    expect(rootText).toContain("Canonical URL: https://www.trainingload.ai/docs");

    const folderRes = await GET(
      new Request("https://www.trainingload.ai/api/docs-markdown/en/metrics"),
      { params: Promise.resolve({ lang: "en", slug: ["metrics"] }) },
    );
    expect(folderRes.status).toBe(200);
    expect(folderRes.headers.get("link")).toBe(
      '<https://www.trainingload.ai/docs/metrics>; rel="canonical"',
    );

    const nestedRes = await GET(
      new Request(
        "https://www.trainingload.ai/api/docs-markdown/en/metrics/physiology/lactate-threshold",
      ),
      {
        params: Promise.resolve({
          lang: "en",
          slug: ["metrics", "physiology", "lactate-threshold"],
        }),
      },
    );
    expect(nestedRes.status).toBe(200);
    const nestedText = await nestedRes.text();
    expect(nestedText.match(/^# Lactate Threshold \(LT\)$/gm)).toHaveLength(1);
    expect(nestedText).not.toContain("import { DocsToolCtaCard }");
    expect(nestedText).toContain("Canonical URL: https://www.trainingload.ai/docs/metrics/physiology/lactate-threshold");
  });

  it("falls back to default English locale when a localized page does not exist", async () => {
    const res = await GET(
      new Request(
        "https://www.trainingload.ai/api/docs-markdown/zh/mcp/prompts",
      ),
      { params: Promise.resolve({ lang: "zh", slug: ["mcp", "prompts"] }) },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-language")).toBe("en");
    expect(res.headers.get("link")).toBe(
      '<https://www.trainingload.ai/docs/mcp/prompts>; rel="canonical"',
    );
  });

  it("returns 404 for missing pages, invalid locales, and path traversal attempts", async () => {
    const badInputs: Array<{ lang: string; slug?: string[] }> = [
      { lang: "en", slug: ["non-existent-page-xyz"] },
      { lang: "xx", slug: ["metrics"] },
      { lang: "../en", slug: ["metrics"] },
      { lang: "en", slug: [".."] },
      { lang: "en", slug: ["..","..","package"] },
      { lang: "en", slug: ["."] },
      { lang: "en", slug: ["%2e%2e", "package"] },
      { lang: "en", slug: ["guide/../../package"] },
      { lang: "en", slug: ["guide\\..\\package"] },
      { lang: "en", slug: ["guide\0evil"] },
      { lang: "en", slug: [""] },
    ];

    for (const params of badInputs) {
      const res = await GET(
        new Request("https://www.trainingload.ai/api/docs-markdown/test"),
        { params: Promise.resolve(params) },
      );
      expect(res.status, JSON.stringify(params)).toBe(404);
    }
  });

  it("keeps /api/docs-markdown completely decoupled from @/lib/source and @/.source", async () => {
    const routeSource = await fs.readFile(
      path.resolve(import.meta.dirname, "route.ts"),
      "utf8",
    );
    const diskSource = await fs.readFile(
      path.resolve(
        import.meta.dirname,
        "../../../../../lib/docs-markdown-disk.ts",
      ),
      "utf8",
    );
    for (const code of [routeSource, diskSource]) {
      expect(code).not.toContain("@/lib/source");
      expect(code).not.toContain("@/.source");
    }
  });
});
