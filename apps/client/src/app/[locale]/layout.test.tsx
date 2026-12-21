import { isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  hasLocale: (locales: readonly string[], locale: string) =>
    locales.includes(locale),
}));

const RootIntlClientProviderMock = vi.fn(
  ({ children }: { children: ReactNode }) => children,
);

vi.mock("@/components/i18n/RootIntlClientProvider", () => ({
  RootIntlClientProvider: (props: {
    locale: string;
    messages: Record<string, unknown>;
    timeZone: string;
    children: ReactNode;
  }) => RootIntlClientProviderMock(props),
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
vi.mock("@/providers/QueryProvider", () => ({
  default: ({ children }: { children: ReactNode }) => children,
}));
const ToasterMock = vi.hoisted(() => vi.fn(() => null));
vi.mock("@/components/ui/sonner", () => ({ Toaster: ToasterMock }));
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

function findElement(
  node: ReactNode,
  predicate: (el: ReactElement<Record<string, unknown>>) => boolean,
): ReactElement<Record<string, unknown>> | null {
  if (!node) return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findElement(child, predicate);
      if (hit) return hit;
    }
    return null;
  }
  if (isValidElement(node)) {
    const el = node as ReactElement<
      { children?: ReactNode } & Record<string, unknown>
    >;
    if (predicate(el)) return el;
    if (el.props?.children) {
      return findElement(el.props.children, predicate);
    }
  }
  return null;
}

describe("LocaleLayout font preloading", () => {
  it("wraps root children in RootIntlClientProvider with explicit locale and timezone", async () => {
    const tree = await LocaleLayout({
      params: Promise.resolve({ locale: "zh" }),
      children: null,
    });
    const intlNode = findElement(
      tree,
      (el) => typeof el.type === "function" && el.props.locale === "zh",
    );
    expect(intlNode).not.toBeNull();
    expect(intlNode?.props).toMatchObject({
      locale: "zh",
      timeZone: "UTC",
    });
  });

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

  it("mounts the global Toaster at top-center for all locale routes", async () => {
    const tree = await LocaleLayout({
      params: Promise.resolve({ locale: "zh" }),
      children: null,
    });
    const toasterNode = findElement(
      tree,
      (el) => el.type === ToasterMock,
    );
    expect(toasterNode).not.toBeNull();
    expect(toasterNode?.props).toMatchObject({ position: "top-center" });
  });

  it("does not mount GoogleAnalytics in the app layout", async () => {
    const tree = await LocaleLayout({
      params: Promise.resolve({ locale: "en" }),
      children: null,
    });
    const gaNode = findElement(
      tree,
      (el) =>
        typeof el.type === "function" &&
        el.type.name === "GoogleAnalytics",
    );
    expect(gaNode).toBeNull();
  });
});
