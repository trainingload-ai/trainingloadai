import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";

const NOT_FOUND_ERROR = new Error("NEXT_NOT_FOUND");
const notFoundMock = vi.fn(() => {
  throw NOT_FOUND_ERROR;
});

vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
}));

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
          path: "en/metrics/index.mdx",
          fullPath: "content/docs/en/metrics/index.mdx",
        },
        data: {
          title: "Metrics",
          description: "Training metrics",
          body: () => null,
          toc: [],
        },
      },
    ]),
    meta: _runtime.meta([]),
  };
});

vi.mock("fumadocs-ui/page", () => ({
  DocsPage: () => null,
  DocsBody: () => null,
  DocsDescription: () => null,
  DocsTitle: () => null,
}));
vi.mock("fumadocs-ui/mdx", () => ({
  createRelativeLink: () => () => null,
}));
vi.mock("@/mdx-components", () => ({
  getMDXComponents: () => ({}),
}));
vi.mock("@/components/page-actions", () => ({
  LLMCopyButton: () => null,
  ViewOptions: () => null,
}));
vi.mock("@/components/DocsTableOfContentsPopover", () => ({
  DocsTableOfContentsPopover: () => null,
}));
vi.mock("@/components/GradePaceLink", () => ({
  GradePaceLink: () => null,
}));
vi.mock("@/components/HrvGuideLink", () => ({
  HrvGuideLink: () => null,
}));

import { source } from "@/lib/source";
import DocsPage, { generateMetadata } from "./page";

afterEach(() => {
  vi.restoreAllMocks();
  notFoundMock.mockClear();
});

describe("docs page heading hierarchy", () => {
  it("keeps DocsTitle as the only rendered h1", async () => {
    const pageSource = await readFile(
      new URL("./page.tsx", import.meta.url),
      "utf8",
    );

    expect(pageSource).toContain("<DocsTitle className=");
    expect(pageSource).toContain("{page.data.title}");
    expect(pageSource).toContain("h1: OmitDuplicateDocsTitle");
  });

  it("uses the noindex markdown API instead of a public .mdx URL", async () => {
    const pageSource = await readFile(
      new URL("./page.tsx", import.meta.url),
      "utf8",
    );

    expect(pageSource).toContain("docsMarkdownApiPath(lang, slug)");
    expect(pageSource).not.toContain("${docsPath}.mdx");
  });
});

describe("docs page and metadata locale boundaries", () => {
  it.each([
    { lang: "api", slug: undefined },
    { lang: "api", slug: ["metrics"] },
    { lang: "monitoring", slug: undefined },
    { lang: "invalid-locale", slug: ["metrics"] },
  ])(
    "calls notFound() in Page and generateMetadata for %j",
    async (params) => {
      await expect(
        DocsPage({ params: Promise.resolve(params) }),
      ).rejects.toThrow(NOT_FOUND_ERROR);

      await expect(
        generateMetadata({ params: Promise.resolve(params) }),
      ).rejects.toThrow(NOT_FOUND_ERROR);

      expect(notFoundMock).toHaveBeenCalledTimes(2);
    },
  );

  it("calls notFound() in generateMetadata when the docs index page cannot be resolved", async () => {
    vi.spyOn(source, "getPage").mockReturnValue(undefined);

    await expect(
      generateMetadata({ params: Promise.resolve({ lang: "en" }) }),
    ).rejects.toThrow(NOT_FOUND_ERROR);
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it("returns valid docs index metadata for supported locales", async () => {
    const metadata = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });

    expect(notFoundMock).not.toHaveBeenCalled();
    expect(metadata.alternates?.canonical).toMatch(/\/docs$/);
  });
});
