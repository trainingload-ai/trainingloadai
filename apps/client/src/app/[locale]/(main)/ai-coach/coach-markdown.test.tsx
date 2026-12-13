import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CoachMarkdown,
  classifyCoachMarkdownHref,
  needsRichStreamdown,
  parseCoachMarkdownEntityTarget,
} from "./coach-markdown";
import { CoachInternalLinkContext } from "./coach-preview-panel";
import { CoachCourseDialogContext } from "@/components/coach-panel/CoachCourseChangeTarget";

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
    expect(window.open).toHaveBeenCalledWith(
      url,
      "_blank",
      "noopener,noreferrer",
    );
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
        "https://app.example.com/zh/calendar?date=2026-12-10",
        "https://app.example.com",
      ),
    ).toEqual({
      kind: "internal",
      appHref: "/calendar?date=2026-12-10",
      rawHref: "https://app.example.com/zh/calendar?date=2026-12-10",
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

  it("parses workout and activity deep links cleanly and ignores plain calendar or stats routes", () => {
    expect(
      parseCoachMarkdownEntityTarget(
        "/calendar?date=2026-12-08&workoutId=wk_showcase_142_01",
      ),
    ).toEqual({
      kind: "workout",
      workoutId: "wk_showcase_142_01",
      date: "2026-12-08",
      side: "after",
      appHref: "/calendar?date=2026-12-08&workoutId=wk_showcase_142_01",
    });
    expect(parseCoachMarkdownEntityTarget("/calendar?date=2026-12-08")).toBeNull();
    expect(
      parseCoachMarkdownEntityTarget("/activities/act-99?section=timeline"),
    ).toEqual({
      kind: "activity",
      hashId: "act-99",
      section: "timeline",
      appHref: "/activities/act-99?section=timeline",
    });
    expect(parseCoachMarkdownEntityTarget("/activities/stats")).toBeNull();
  });

  it("makes workout and activity table rows clickable without double-firing on inline links or firing during text selection", () => {
    mocks.desktop = false;
    const openCourseDialog = vi.fn();
    const navigateInternal = vi.fn();

    const { container } = render(
      <CoachInternalLinkContext.Provider value={navigateInternal}>
        <CoachCourseDialogContext.Provider value={openCourseDialog}>
          <CoachMarkdown>
            {[
              "| 日期 | 课表名称 | 状态 |",
              "| --- | --- | --- |",
              "| 2026-12-08 | [阈值巡航间歇 3×10min](/calendar?date=2026-12-08&workoutId=wk_1) | 已完成 |",
              "| 2026-12-09 | [滨江轻松跑](/activities/act_2) | 已完成 |",
              "| 2026-12-10 | 休息日 | 无链接 |",
            ].join("\n")}
          </CoachMarkdown>
        </CoachCourseDialogContext.Provider>
      </CoachInternalLinkContext.Provider>,
    );

    const headerRow = container.querySelector("thead tr");
    expect(headerRow).not.toHaveAttribute("data-coach-clickable-row");

    const bodyRows = container.querySelectorAll("tbody tr");
    expect(bodyRows.length).toBe(3);
    expect(bodyRows[0]).toHaveAttribute("data-coach-clickable-row", "workout");
    expect(bodyRows[0]?.className).toContain("cursor-pointer");
    expect(bodyRows[1]).toHaveAttribute("data-coach-clickable-row", "activity");
    expect(bodyRows[1]?.className).toContain("cursor-pointer");
    expect(bodyRows[2]).not.toHaveAttribute("data-coach-clickable-row");
    expect(bodyRows[2]?.className).not.toContain("cursor-pointer");

    // Clicking a non-link cell in workout row opens the shared workout dialog
    fireEvent.click(screen.getByText("2026-12-08"));
    expect(openCourseDialog).toHaveBeenCalledTimes(1);
    expect(openCourseDialog).toHaveBeenCalledWith({
      id: "wk_1",
      date: "2026-12-08",
      side: "after",
    });

    // Clicking the inline workout link fires openCourseDialog exactly once (no double trigger)
    openCourseDialog.mockClear();
    fireEvent.click(screen.getByRole("link", { name: "阈值巡航间歇 3×10min" }));
    expect(openCourseDialog).toHaveBeenCalledTimes(1);
    expect(navigateInternal).not.toHaveBeenCalled();

    // Clicking a non-link cell in an activity-only row routes via navigateInternal
    fireEvent.click(screen.getByText("2026-12-09"));
    expect(navigateInternal).toHaveBeenCalledTimes(1);
    expect(navigateInternal).toHaveBeenCalledWith("/activities/act_2");

    // Clicking while user has an active text selection does not trigger row click
    openCourseDialog.mockClear();
    const selSpy = vi
      .spyOn(window, "getSelection")
      .mockReturnValue({ isCollapsed: false } as Selection);
    fireEvent.click(screen.getByText("2026-12-08"));
    expect(openCourseDialog).not.toHaveBeenCalled();
    selSpy.mockRestore();
  });

  it("sanitizes historical DSML tool-call leaks in display layer without harming normal markdown", () => {
    const { rerender, container } = render(
      <CoachMarkdown>
        {'< | DSML | | calls>< | DSML | | invoke name="plan_calendar_edit">< | DSML | | parameter name="edits">[]</ | DSML | | parameter></ | DSML | | invoke></ | DSML | | calls>'}
      </CoachMarkdown>,
    );
    expect(container.textContent).not.toContain("DSML");
    expect(container.textContent).not.toContain("plan_calendar_edit");
    expect(container.textContent).toContain("unsafeOutput");

    rerender(
      <CoachMarkdown>
        {'已查看本周课表。\n<｜DSML｜function_calls><｜DSML｜invoke name="plan_calendar_edit"></｜DSML｜invoke></｜DSML｜function_calls>'}
      </CoachMarkdown>,
    );
    expect(container.textContent).toContain("已查看本周课表。");
    expect(container.textContent).toContain("unsafeOutput");
    expect(container.textContent).not.toContain("DSML");

    rerender(
      <CoachMarkdown streaming>
        {"正在分析本周训练。< | DS"}
      </CoachMarkdown>,
    );
    expect(container.textContent).toContain("正在分析本周训练。");
    expect(container.textContent).not.toContain("< | DS");

    rerender(
      <CoachMarkdown>
        {"配速建议 Z2 | 5:30/km，心率区间 1 < 2，恢复良好。"}
      </CoachMarkdown>,
    );
    expect(container.textContent).toContain(
      "配速建议 Z2 | 5:30/km，心率区间 1 < 2，恢复良好。",
    );
  });

  it("renders static prose and tables with the lightweight markdown path and reserves Streamdown for streaming, code fences, mermaid, or math", () => {
    expect(needsRichStreamdown("本周总跑量 52km，状态稳定。", false)).toBe(
      false,
    );
    expect(
      needsRichStreamdown("| 日期 | 距离 |\n| --- | --- |\n| 周一 | 10km |", false),
    ).toBe(false);
    expect(needsRichStreamdown("正在流式输出...", true)).toBe(true);
    expect(needsRichStreamdown("```ts\nconst x = 1;\n```", false)).toBe(true);
    expect(needsRichStreamdown("```mermaid\ngraph TD; A-->B;\n```", false)).toBe(
      true,
    );
    expect(needsRichStreamdown("公式：$$TSS = \\frac{IF^2 \\times t}{36}$$", false)).toBe(
      true,
    );

    const { container } = render(
      <CoachMarkdown>{"本周恢复良好，继续保持 **有氧基础**。"}</CoachMarkdown>,
    );
    expect(container.querySelector("[data-coach-markdown-light]")).not.toBeNull();
    expect(container.textContent).toContain("有氧基础");
  });
});
