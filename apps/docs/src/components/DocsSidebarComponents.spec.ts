import { describe, expect, it, vi } from "vitest";
import type * as PageTree from "fumadocs-core/page-tree";

vi.mock("fumadocs-core/link", () => ({ default: "a" }));
vi.mock("fumadocs-ui/components/layout/language-toggle", () => ({
  LanguageToggle: "div",
  LanguageToggleText: "span",
}));
vi.mock("fumadocs-ui/components/layout/sidebar", () => ({
  SidebarFolder: "div",
  SidebarFolderContent: "div",
  SidebarFolderLink: "a",
  SidebarFolderTrigger: "button",
}));
vi.mock("next-intl", () => ({ useTranslations: () => (k: string) => k }));
vi.mock("next/navigation", () => ({ usePathname: () => "/docs/guide/ai-coach" }));
vi.mock("@/components/ThemeSwitcher", () => ({ ThemeSwitcher: () => null }));

import {
  folderContainsPath,
  isExactDocsPath,
  normalizeDocsPathname,
} from "./DocsSidebarComponents";

const guideFolder: PageTree.Folder = {
  type: "folder",
  name: "Guide",
  index: { type: "page", name: "Guide", url: "/docs/guide" },
  children: [
    { type: "page", name: "AI Coach", url: "/docs/guide/ai-coach" },
    {
      type: "folder",
      name: "Advanced",
      children: [
        { type: "page", name: "Metrics", url: "/docs/guide/advanced/metrics" },
      ],
    },
  ],
};

const zhGuideFolder: PageTree.Folder = {
  type: "folder",
  name: "指南",
  children: [
    { type: "page", name: "AI 教练", url: "/zh/docs/guide/ai-coach" },
  ],
};

describe("DocsSidebarComponents path normalization and SSR folder expansion", () => {
  it("strips the hidden default /en locale prefix and trailing slashes consistently", () => {
    expect(normalizeDocsPathname("/en/docs/guide/ai-coach")).toBe(
      "/docs/guide/ai-coach",
    );
    expect(normalizeDocsPathname("/docs/guide/ai-coach/")).toBe(
      "/docs/guide/ai-coach",
    );
    expect(normalizeDocsPathname("/en")).toBe("/");
    expect(normalizeDocsPathname("/zh/docs/guide/ai-coach")).toBe(
      "/zh/docs/guide/ai-coach",
    );
  });

  it("opens the active folder on both SSR rewritten (/en/...) and client (/docs/...) paths", () => {
    expect(folderContainsPath(guideFolder, "/en/docs/guide/ai-coach")).toBe(
      true,
    );
    expect(folderContainsPath(guideFolder, "/docs/guide/ai-coach")).toBe(true);
    expect(
      folderContainsPath(guideFolder, "/en/docs/guide/advanced/metrics"),
    ).toBe(true);
    expect(folderContainsPath(guideFolder, "/en/docs/metrics/ctl")).toBe(false);
    expect(folderContainsPath(zhGuideFolder, "/zh/docs/guide/ai-coach")).toBe(
      true,
    );
  });

  it("matches exact active doc links identically across SSR and client pathnames", () => {
    expect(
      isExactDocsPath("/docs/guide/ai-coach", "/en/docs/guide/ai-coach"),
    ).toBe(true);
    expect(
      isExactDocsPath("/docs/guide/ai-coach", "/docs/guide/ai-coach"),
    ).toBe(true);
    expect(isExactDocsPath("/docs/guide", "/en/docs/guide/ai-coach")).toBe(
      false,
    );
  });
});
