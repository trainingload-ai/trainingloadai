import { isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  NextIntlClientProvider: ({ children }: { children: ReactNode }) => children,
  hasLocale: (locales: readonly string[], locale: string) =>
    locales.includes(locale),
}));

vi.mock("next-intl/server", () => ({
  getMessages: async () => ({}),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

vi.mock("@fontsource-variable/inter", () => ({}));
vi.mock(
  "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  () => ({
    default: "/_next/static/media/inter-latin-wght-normal.woff2",
  }),
);
vi.mock("@/app/globals.css", () => ({}));
vi.mock("../ReactScan", () => ({ ReactScan: () => null }));
vi.mock("@/components/analytics/AnalyticsProvider", () => ({
  AnalyticsProvider: () => null,
}));
vi.mock("@/components/analytics/GoogleAnalytics", () => ({
  GoogleAnalytics: () => null,
}));
vi.mock("@/providers/QueryProvider", () => ({
  default: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/ui/sonner", () => ({ Toaster: () => null }));
vi.mock("next-themes", () => ({
  ThemeProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/locale-preference-sync", () => ({
  LocalePreferenceSync: () => null,
}));
vi.mock("@/components/layout/DesktopWindowFrame", () => ({
  DesktopWindowFrame: ({ children }: { children: ReactNode }) => children,
}));

import LocaleLayout from "./layout";

function collectLinks(node: ReactNode, found: Array<Record<string, unknown>> = []) {
  if (!node) return found;
  if (Array.isArray(node)) {
    for (const child of node) collectLinks(child, found);
    return found;
  }
  if (isValidElement(node)) {
    const el = node as ReactElement<{ children?: ReactNode } & Record<string, unknown>>;
    if (el.type === "link") {
      found.push(el.props);
    }
    if (el.props?.children) {
      collectLinks(el.props.children, found);
    }
  }
  return found;
}

describe("LocaleLayout font preloading", () => {
  it("emits exactly one Latin variable font preload for Latin locales", async () => {
    const tree = await LocaleLayout({
      params: Promise.resolve({ locale: "en" }),
      children: null,
    });
    const links = collectLinks(tree);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({
      rel: "preload",
      as: "font",
      type: "font/woff2",
      crossOrigin: "anonymous",
      href: "/_next/static/media/inter-latin-wght-normal.woff2",
    });
  });

  it("skips forced Latin variable font preload on CJK locales", async () => {
    for (const locale of ["zh", "zh-hant", "ja", "ko"]) {
      const tree = await LocaleLayout({
        params: Promise.resolve({ locale }),
        children: null,
      });
      expect(collectLinks(tree)).toHaveLength(0);
    }
  });
});
