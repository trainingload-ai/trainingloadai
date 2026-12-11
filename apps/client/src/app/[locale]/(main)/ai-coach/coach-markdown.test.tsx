import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CoachMarkdown, classifyCoachMarkdownHref } from "./coach-markdown";
import { CoachInternalLinkContext } from "./coach-preview-panel";

const mocks = vi.hoisted(() => ({
  desktop: true,
  open: vi.fn(),
  copy: vi.fn(),
}));
const url = "https://m.bilibili.com/space/2266021";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock("@/hooks/use-runtime-environment", () => ({
  useRuntimeEnvironment: () => ({
    isDesktopSelfHost: mocks.desktop,
    desktop: { openExternalLink: mocks.open },
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.desktop = true;
  mocks.open.mockResolvedValue(undefined);
  mocks.copy.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: mocks.copy },
  });
  vi.spyOn(window, "open").mockReturnValue(null);
});

function clickExternalLink() {
  render(<CoachMarkdown>{`[B站](${url})`}</CoachMarkdown>);
  fireEvent.click(screen.getByRole("button", { name: "B站" }));
}

describe("Coach Markdown external links", () => {
  it("waits for confirmation, then hands the exact URL to the desktop browser bridge", async () => {
    clickExternalLink();
    expect(await screen.findByRole("heading", { name: "title" })).toBeInTheDocument();
    expect(screen.getByText(url)).toBeInTheDocument();
    expect(mocks.open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "openInBrowser" }));
    await waitFor(() => expect(mocks.open).toHaveBeenCalledWith(url));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(window.open).not.toHaveBeenCalled();
  });

  it("keeps the dialog open and offers copying when browser handoff fails", async () => {
    mocks.open.mockRejectedValueOnce(new Error("OS browser unavailable"));
    clickExternalLink();
    fireEvent.click(await screen.findByRole("button", { name: "openInBrowser" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("openFailed");
    fireEvent.click(screen.getByRole("button", { name: "copy" }));
    await waitFor(() => expect(mocks.copy).toHaveBeenCalledWith(url));
    expect(await screen.findByRole("button", { name: "copied" })).toBeInTheDocument();
  });

  it("reports clipboard failures", async () => {
    mocks.copy.mockRejectedValueOnce(new Error("Clipboard denied"));
    clickExternalLink();
    fireEvent.click(await screen.findByRole("button", { name: "copy" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("copyFailed");
    expect(mocks.open).not.toHaveBeenCalled();
  });

  it("does not open a browser when the user closes the dialog", async () => {
    clickExternalLink();
    fireEvent.click(await screen.findByRole("button", { name: "close" }));
    expect(mocks.open).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("localizes the existing web confirmation and preserves browser opening behavior", async () => {
    mocks.desktop = false;
    clickExternalLink();
    expect(await screen.findByText("webDescription")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "open" }));
    expect(window.open).toHaveBeenCalledWith(url, "_blank", "noreferrer");
    expect(mocks.open).not.toHaveBeenCalled();
  });

  it("intercepts relative and same-origin in-app links without opening an external safety dialog", () => {
    mocks.desktop = false;
    const navigateInternal = vi.fn();
    const origin = window.location.origin;

    render(
      <CoachInternalLinkContext.Provider value={navigateInternal}>
        <CoachMarkdown>
          {`[查看日历](/zh/calendar?date=2026-12-12) · [查看活动](${origin}/en/activities/act-123?section=timeline)`}
        </CoachMarkdown>
      </CoachInternalLinkContext.Provider>,
    );

    const calendarLink = screen.getByRole("link", { name: "查看日历" });
    fireEvent.click(calendarLink);
    expect(navigateInternal).toHaveBeenCalledWith("/calendar?date=2026-12-12");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const activityLink = screen.getByRole("link", { name: "查看活动" });
    fireEvent.click(activityLink);
    expect(navigateInternal).toHaveBeenCalledWith(
      "/activities/act-123?section=timeline",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(window.open).not.toHaveBeenCalled();
  });

  it("rejects protocol-relative and unsafe schemes while classifying external hosts safely", () => {
    expect(
      classifyCoachMarkdownHref("//evil.example/calendar", "https://app.example.com"),
    ).toEqual({ kind: "unsafe" });
    expect(
      classifyCoachMarkdownHref("javascript:alert(1)", "https://app.example.com"),
    ).toEqual({ kind: "unsafe" });
    expect(
      classifyCoachMarkdownHref(
        "https://app.example.com.evil.com/calendar",
        "https://app.example.com",
      ),
    ).toEqual({
      kind: "external",
      url: "https://app.example.com.evil.com/calendar",
    });
    expect(
      classifyCoachMarkdownHref(
        "https://app.example.com/zh/health?date=2026-12-10",
        "https://app.example.com",
      ),
    ).toEqual({
      kind: "internal",
      appHref: "/health?date=2026-12-10",
      rawHref: "https://app.example.com/zh/health?date=2026-12-10",
    });
  });

  it("renders Markdown tables in a scrollable card surface with nowrap headers and tabular cells", () => {
    mocks.desktop = false;
    const { container } = render(
      <CoachMarkdown>
        {[
          "| 日期 | 课表名称 | 状态 | 距离 (km) |",
          "| --- | --- | --- | ---: |",
          "| 2026-12-08 | 阈值巡航间歇 3×10min | 已完成 | 12.6 |",
        ].join("\n")}
      </CoachMarkdown>,
    );

    const wrapper = container.querySelector("[data-coach-markdown-table-wrapper]");
    expect(wrapper).not.toBeNull();
    expect(wrapper).toHaveAttribute("role", "region");
    expect(wrapper).toHaveAttribute("tabindex", "0");
    expect(wrapper?.className).toContain("overflow-x-auto");
    expect(wrapper?.className).toContain("rounded-card");
    expect(wrapper?.className).toContain("bg-card");
    expect(wrapper?.className).toContain("shadow-card");
    expect(wrapper?.className).toContain("not-prose");

    const table = container.querySelector("[data-coach-markdown-table]");
    expect(table?.className).toContain("border-collapse");

    const thead = table?.querySelector("thead");
    expect(thead?.className).toContain("bg-surface");
    expect(thead?.className).toContain("border-b");
    expect(thead?.className).toContain("border-divider");

    const tbody = table?.querySelector("tbody");
    expect(tbody?.className).toContain("divide-y");
    expect(tbody?.className).toContain("divide-divider");

    const headers = table?.querySelectorAll("th") ?? [];
    expect(headers.length).toBe(4);
    for (const th of headers) {
      expect(th.className).toContain("whitespace-nowrap");
    }

    const cells = table?.querySelectorAll("td") ?? [];
    expect(cells.length).toBe(4);
    for (const td of cells) {
      expect(td.className).toContain("whitespace-nowrap");
      expect(td.className).toContain("tabular-nums");
    }
  });
});
