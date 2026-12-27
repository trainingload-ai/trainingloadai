import { describe, expect, it, vi } from "vitest";

vi.mock("@/.source", async () => {
  const { _runtime } = await import("fumadocs-mdx/runtime/next");
  return {
    docs: _runtime.doc([
      {
        info: { path: "en/index.mdx", fullPath: "content/docs/en/index.mdx" },
        data: {
          title: "Documentation",
          description: "English docs",
          body: () => null,
          toc: [],
        },
      },
      {
        info: {
          path: "en/guide/strava-alternative-for-training-load.mdx",
          fullPath:
            "content/docs/en/guide/strava-alternative-for-training-load.mdx",
        },
        data: {
          title: "Strava Alternative",
          description: "English-only guide",
          body: () => null,
          toc: [],
        },
      },
      {
        info: {
          path: "en/mcp/prompts.mdx",
          fullPath: "content/docs/en/mcp/prompts.mdx",
        },
        data: {
          title: "15 Copy-Paste MCP Prompts for Endurance Training (Garmin, COROS, Strava & Apple Health)",
          description: "English-only MCP prompts",
          body: () => null,
          toc: [],
        },
      },
      {
        info: { path: "zh/index.mdx", fullPath: "content/docs/zh/index.mdx" },
        data: {
          title: "文档",
          description: "中文文档",
          body: () => null,
          toc: [],
        },
      },
      {
        info: { path: "ja/index.mdx", fullPath: "content/docs/ja/index.mdx" },
        data: {
          title: "ドキュメント",
          description: "日本語ドキュメント",
          body: () => null,
          toc: [],
        },
      },
      {
        info: {
          path: "zh-hant/index.mdx",
          fullPath: "content/docs/zh-hant/index.mdx",
        },
        data: {
          title: "文件",
          description: "繁體中文文件",
          body: () => null,
          toc: [],
        },
      },
    ]),
    meta: _runtime.meta([]),
  };
});

import { filterDocsPageTree, getDocsPageTree, source } from "./source";

describe("docs page tree helpers", () => {
  it("returns a safe empty tree without throwing for unsupported locales", () => {
    expect(source.getPageTree("api")).toBeUndefined();
    expect(() => getDocsPageTree("api")).not.toThrow();
    expect(getDocsPageTree("api")).toEqual({ name: "", children: [] });
    expect(getDocsPageTree("invalid-locale")).toEqual({
      name: "",
      children: [],
    });
  });

  it("defensively handles undefined or malformed trees in filterDocsPageTree", () => {
    expect(() => filterDocsPageTree(undefined, "api")).not.toThrow();
    expect(filterDocsPageTree(undefined, "api")).toEqual({
      name: "",
      children: [],
    });
    expect(filterDocsPageTree({ name: "broken" } as never, "zh")).toEqual({
      name: "",
      children: [],
    });
  });

  it("preserves page trees for supported locales and filters English-only paths outside en", () => {
    for (const locale of ["en", "zh", "ja", "zh-hant"]) {
      const tree = getDocsPageTree(locale);
      expect(Array.isArray(tree.children)).toBe(true);
      expect(tree.children.length).toBeGreaterThan(0);
    }

    const enSerialized = JSON.stringify(getDocsPageTree("en"));
    const zhSerialized = JSON.stringify(getDocsPageTree("zh"));
    const jaSerialized = JSON.stringify(getDocsPageTree("ja"));
    expect(enSerialized).toContain("strava-alternative-for-training-load");
    expect(zhSerialized).not.toContain("strava-alternative-for-training-load");
    expect(enSerialized).toContain("/docs/mcp/prompts");
    expect(zhSerialized).not.toContain("/docs/mcp/prompts");
    expect(jaSerialized).not.toContain("/docs/mcp/prompts");
  });
});
