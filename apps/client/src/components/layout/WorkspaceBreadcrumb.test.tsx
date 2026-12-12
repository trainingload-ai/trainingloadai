import React from "react";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceBreadcrumb } from "./WorkspaceBreadcrumb";

const mocks = vi.hoisted(() => ({
  pathname: "/competitions",
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    ...props
  }: React.ComponentProps<"a"> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  usePathname: () => mocks.pathname,
}));

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    const dict: Record<string, Record<string, string>> = {
      sidebar: {
        home: "概览",
        calendar: "日历",
        activities: "活动",
        competitions: "赛事",
        pmc: "体能管理",
        power: "功率",
        heartRate: "心率",
        pace: "配速",
        bestDistance: "最佳距离",
      },
      desktopChrome: {
        breadcrumbLabel: "面包屑导航",
        "breadcrumbs.health": "健康",
        "breadcrumbs.notifications": "通知",
        "breadcrumbs.stats": "统计",
        "breadcrumbs.activityDetail": "活动详情",
        "breadcrumbs.fitnessMetric": "体能指标",
      },
    };
    return (key: string) => dict[namespace]?.[key] ?? `${namespace}:${key}`;
  },
}));

describe("WorkspaceBreadcrumb", () => {
  beforeEach(() => {
    mocks.pathname = "/competitions";
  });

  it("returns null on primary root pages", () => {
    mocks.pathname = "/";
    const { container, rerender } = render(<WorkspaceBreadcrumb />);
    expect(container).toBeEmptyDOMElement();

    mocks.pathname = "/calendar";
    rerender(<WorkspaceBreadcrumb />);
    expect(container).toBeEmptyDOMElement();

    mocks.pathname = "/activities";
    rerender(<WorkspaceBreadcrumb />);
    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    ["/competitions", "日历", "/calendar", "赛事"],
    ["/health", "概览", "/", "健康"],
    ["/notifications", "概览", "/", "通知"],
    ["/activities/stats", "活动", "/activities", "统计"],
    ["/activities/act-42", "活动", "/activities", "活动详情"],
    ["/dashboard/fitness-metric", "概览", "/", "体能指标"],
    ["/metrics/pmc", "概览", "/", "体能管理"],
  ])(
    "renders accessible breadcrumb trail for %s",
    (pathname, parentLabel, parentHref, currentLabel) => {
      mocks.pathname = pathname;
      render(<WorkspaceBreadcrumb />);

      const nav = screen.getByRole("navigation", { name: "面包屑导航" });
      const list = within(nav).getByRole("list");
      expect(list.tagName).toBe("OL");

      const links = within(list).getAllByRole("link");
      expect(links).toHaveLength(2);

      expect(links[0]).toHaveTextContent(parentLabel);
      expect(links[0]).toHaveAttribute("href", parentHref);
      expect(links[0]).not.toHaveAttribute("aria-current");

      expect(links[1]).toHaveTextContent(currentLabel);
      expect(links[1]).toHaveAttribute("href", pathname);
      expect(links[1]).toHaveAttribute("aria-current", "page");
    },
  );
});
