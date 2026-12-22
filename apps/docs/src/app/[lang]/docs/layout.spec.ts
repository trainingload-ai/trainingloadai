import { describe, expect, it, vi } from "vitest";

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
    ]),
    meta: _runtime.meta([]),
  };
});

vi.mock("katex/dist/katex.css", () => ({}));
vi.mock("fumadocs-ui/layouts/docs", () => ({
  DocsLayout: () => null,
}));
vi.mock("@/components/DocsHeader", () => ({
  DocsHeader: () => null,
}));
vi.mock("@/components/DocsSidebarComponents", () => ({
  docsSidebarComponents: {},
  DocsSidebarFooter: () => null,
}));

import DocsLayout from "./layout";

describe("docs layout locale boundary", () => {
  it.each(["api", "monitoring", "invalid-locale", "EN", ""])(
    "calls notFound() instead of throwing TypeError for unsupported lang %j",
    async (lang) => {
      notFoundMock.mockClear();

      await expect(
        DocsLayout({
          params: Promise.resolve({ lang }),
          children: null,
        }),
      ).rejects.toThrow(NOT_FOUND_ERROR);
      expect(notFoundMock).toHaveBeenCalledTimes(1);
    },
  );
});
