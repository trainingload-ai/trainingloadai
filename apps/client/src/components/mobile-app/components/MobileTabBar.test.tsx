import fs from "node:fs";
import path from "node:path";
import React from "react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MobileTabBar } from "./MobileTabBar";

const CLIENT_CORE_MESSAGES_DIR = path.resolve(
  __dirname,
  "../../../../../../packages/messages/client-core",
);
const ALL_LOCALES = [
  "zh",
  "zh-hant",
  "en",
  "ja",
  "ko",
  "es",
  "fr",
  "de",
  "pt-BR",
  "it",
] as const;

let pathname = "/";
const mocks = vi.hoisted(() => ({
  aiState: "enabled",
  translations: null as Record<string, string> | null,
}));

vi.mock("@/api/runtime-capabilities", () => ({
  runtimeCapabilityAvailable: (capability: { state: string } | undefined) =>
    capability === undefined || capability.state === "enabled",
  useRuntimeCapability: () => ({ state: mocks.aiState }),
}));

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => pathname,
  Link: ({
    href,
    children,
    prefetch: _prefetch,
    ...props
  }: React.ComponentProps<"a"> & { prefetch?: boolean }) => (
    <a href={String(href)} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => mocks.translations?.[key] ?? key,
}));

vi.mock("../hooks/use-unread-notification-count", () => ({
  useUnreadNotificationCount: () => ({ count: 12, isLoading: false }),
}));

describe("MobileTabBar", () => {
  beforeEach(() => {
    pathname = "/";
    mocks.aiState = "enabled";
    mocks.translations = null;
  });

  it("keeps the independent day page outside the Calendar tab bar", () => {
    pathname = "/day/2026-12-05";
    render(<MobileTabBar />);
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("removes the coach destination when AI is disabled", () => {
    mocks.aiState = "disabled";
    render(<MobileTabBar />);
    expect(
      screen.getAllByRole("link").map((link) => link.getAttribute("href")),
    ).toEqual(["/", "/calendar", "/me"]);
  });

  it("renders the four mobile destinations without the retired Plan tab", () => {
    render(<MobileTabBar />);
    expect(
      screen.getAllByRole("link").map((link) => link.getAttribute("href")),
    ).toEqual(["/", "/ai-coach", "/calendar", "/me"]);
  });

  it("maps secondary routes to Me and caps the unread badge", () => {
    pathname = "/activities";
    render(<MobileTabBar />);
    expect(screen.getByRole("link", { name: /me/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByText("9+")).toBeVisible();
  });

  it("keeps the tab bar on metric subpages and marks Overview active", () => {
    pathname = "/metrics/power";
    render(<MobileTabBar />);
    expect(screen.getAllByRole("link")).toHaveLength(4);
    expect(screen.getByRole("link", { name: /today/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("aligns the first tab label with desktop sidebar.home across all 10 locales", () => {
    for (const locale of ALL_LOCALES) {
      const catalog = JSON.parse(
        fs.readFileSync(
          path.join(CLIENT_CORE_MESSAGES_DIR, `${locale}.json`),
          "utf8",
        ),
      ) as {
        sidebar?: { home?: string };
        MobileApp?: { tabs?: { today?: string } };
      };
      expect(catalog.sidebar?.home, `${locale} sidebar.home`).toBeTruthy();
      expect(
        catalog.MobileApp?.tabs?.today,
        `${locale} MobileApp.tabs.today should match sidebar.home`,
      ).toBe(catalog.sidebar?.home);
    }

    const zhCatalog = JSON.parse(
      fs.readFileSync(path.join(CLIENT_CORE_MESSAGES_DIR, "zh.json"), "utf8"),
    ) as { MobileApp: { tabs: Record<string, string> } };
    mocks.translations = zhCatalog.MobileApp.tabs;
    render(<MobileTabBar />);
    const overviewLink = screen.getByRole("link", { name: "概览" });
    expect(overviewLink).toHaveAttribute("href", "/");
    expect(overviewLink).toHaveAttribute("aria-current", "page");
  });

  it("renders Hugeicons for all four tabs with heavier active stroke width and no Lucide icons", () => {
    pathname = "/ai-coach";
    render(<MobileTabBar />);

    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(4);
    for (const link of links) {
      const svg = link.querySelector("svg");
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute("class") ?? "").not.toContain("lucide");
      expect(svg).toHaveAttribute(
        "stroke-width",
        link.getAttribute("href") === "/ai-coach" ? "2.1" : "1.75",
      );
    }
  });
});
