import dayjs from "dayjs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { CalendarStage } from "./CalendarStage";

const TODAY_KEY = "2026-12-09";

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string) => key,
}));
vi.mock("@/lib/calendar-week-start", () => ({
  useCalendarWeekStartsOn: () => 1,
}));
vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  useCoachPanel: () => ({ openWithPrompt: vi.fn() }),
}));
vi.mock("@/api/useCalendarMarkers", () => ({
  useCalendarDayMarkers: () => ({ data: [] }),
  useBatchUpsertCalendarDayMarkers: () => ({ mutate: vi.fn() }),
}));
vi.mock("./calendar-move-model", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("./calendar-move-model")>();
  return {
    ...original,
    calendarToday: () => TODAY_KEY,
  };
});
vi.mock("@/components/calendar/calendar-schedule-model", async (importOriginal) => {
  const original =
    await importOriginal<
      typeof import("@/components/calendar/calendar-schedule-model")
    >();
  return {
    ...original,
    calendarToday: () => TODAY_KEY,
  };
});

const originalResizeObserver = globalThis.ResizeObserver;

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterAll(() => {
  globalThis.ResizeObserver = originalResizeObserver;
});

afterEach(cleanup);

const week = Array.from({ length: 7 }, (_, index) =>
  dayjs("2026-12-07").add(index, "day"),
);

function renderCalendar(
  overrides: Partial<React.ComponentProps<typeof CalendarStage>> = {},
) {
  const onSelectDate = vi.fn();
  const onCreateOnDate = vi.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { enabled: false } },
  });
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <CalendarStage
        currentMonth={dayjs("2026-12-01")}
        weeks={[week]}
        selectedWeek={week}
        selectedDate={dayjs(TODAY_KEY)}
        displayMode="month"
        navigationDirection={1}
        showWeekSummary
        onSelectDate={onSelectDate}
        onCreateOnDate={onCreateOnDate}
        onPrev={vi.fn()}
        onNext={vi.fn()}
        activitiesByDate={{}}
        workoutsByDate={{}}
        competitionEventsByDate={{}}
        {...overrides}
      />
    </QueryClientProvider>,
  );
  return { ...utils, onSelectDate, onCreateOnDate };
}

async function expectDateMenuOpen() {
  expect(await screen.findByText("添加到日历")).toBeInTheDocument();
  expect(screen.getByText("createWorkoutButton")).toBeInTheDocument();
  expect(screen.getByText("日程安排")).toBeInTheDocument();
  expect(screen.getByText("休息日")).toBeInTheDocument();
  expect(screen.getByText("自定义卡片视图")).toBeInTheDocument();
}

describe("CalendarStage day cell hover add button and right-click context menu", () => {
  it("does not open the date menu on blank left-click, and opens it via the + button or right-click in week view", async () => {
    const user = userEvent.setup();
    const { container, onCreateOnDate, onSelectDate } = renderCalendar({
      displayMode: "week",
    });

    // Regular day — blank left-click selects the day without abruptly opening a menu
    const regularBtn = screen.getByRole("button", { name: "2026-12-08" });
    fireEvent.click(regularBtn, { clientX: 140, clientY: 220 });
    expect(onSelectDate).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("添加到日历")).not.toBeInTheDocument();

    // Explicit click on the day header + button opens the date menu
    const regularAddBtn = container.querySelector(
      '[data-calendar-date-add="2026-12-08"]',
    ) as HTMLButtonElement;
    expect(regularAddBtn).toBeTruthy();
    await user.click(regularAddBtn);
    await expectDateMenuOpen();

    // Selecting "Add workout" invokes onCreateOnDate for that day
    await user.click(screen.getByText("createWorkoutButton"));
    expect(onCreateOnDate).toHaveBeenCalledTimes(1);
    expect(onCreateOnDate.mock.calls[0]?.[0]).toBe("workout");
    expect(onCreateOnDate.mock.calls[0]?.[1].format("YYYY-MM-DD")).toBe(
      "2026-12-08",
    );
    await waitFor(() => {
      expect(screen.queryByText("添加到日历")).not.toBeInTheDocument();
    });

    // Regular day — right-click opens the context menu
    fireEvent.contextMenu(regularBtn, { clientX: 160, clientY: 240 });
    await expectDateMenuOpen();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByText("添加到日历")).not.toBeInTheDocument();
    });

    // Today column — blank left-click stays quiet; + button and right-click open menu
    const todayBtn = screen.getByRole("button", { name: TODAY_KEY });
    expect(todayBtn).toHaveAttribute("aria-current", "date");
    fireEvent.click(todayBtn, { clientX: 280, clientY: 220 });
    expect(screen.queryByText("添加到日历")).not.toBeInTheDocument();

    const todayAddBtn = container.querySelector(
      `[data-calendar-date-add="${TODAY_KEY}"]`,
    ) as HTMLButtonElement;
    await user.click(todayAddBtn);
    await expectDateMenuOpen();
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByText("添加到日历")).not.toBeInTheDocument();
    });

    fireEvent.contextMenu(todayBtn, { clientX: 280, clientY: 240 });
    await expectDateMenuOpen();
  });

  it("opens the date menu via + button and right-click in month view with desktop scroll without left-click popups", async () => {
    const user = userEvent.setup();
    const { container } = renderCalendar({
      displayMode: "month",
      onScrollMonth: vi.fn(),
      scrollMaxHeight: "100%",
    });

    const regularBtn = screen.getByRole("button", { name: "2026-12-10" });
    fireEvent.click(regularBtn, { clientX: 320, clientY: 220 });
    expect(screen.queryByText("添加到日历")).not.toBeInTheDocument();

    const regularAddBtn = container.querySelector(
      '[data-calendar-date-add="2026-12-10"]',
    ) as HTMLButtonElement;
    await user.click(regularAddBtn);
    await expectDateMenuOpen();
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByText("添加到日历")).not.toBeInTheDocument();
    });

    fireEvent.contextMenu(regularBtn, { clientX: 320, clientY: 240 });
    await expectDateMenuOpen();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByText("添加到日历")).not.toBeInTheDocument();
    });

    const todayBtn = screen.getByRole("button", { name: TODAY_KEY });
    expect(todayBtn).toHaveAttribute("aria-current", "date");
    fireEvent.click(todayBtn, { clientX: 240, clientY: 220 });
    expect(screen.queryByText("添加到日历")).not.toBeInTheDocument();

    fireEvent.contextMenu(todayBtn, { clientX: 240, clientY: 240 });
    await expectDateMenuOpen();
  }, 15_000);

  it("keeps schedule status and card view menu accessible via + button and right-click when onCreateOnDate is omitted", async () => {
    const user = userEvent.setup();
    const { container } = renderCalendar({
      displayMode: "month",
      onCreateOnDate: undefined,
    });

    const todayBtn = screen.getByRole("button", { name: TODAY_KEY });
    fireEvent.click(todayBtn, { clientX: 240, clientY: 220 });
    expect(screen.queryByText("日程安排")).not.toBeInTheDocument();

    const todayAddBtn = container.querySelector(
      `[data-calendar-date-add="${TODAY_KEY}"]`,
    ) as HTMLButtonElement;
    await user.click(todayAddBtn);
    expect(await screen.findByText("日程安排")).toBeInTheDocument();
    expect(screen.getByText("自定义卡片视图")).toBeInTheDocument();
    expect(screen.queryByText("添加到日历")).not.toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByText("日程安排")).not.toBeInTheDocument();
    });

    fireEvent.contextMenu(todayBtn, { clientX: 240, clientY: 240 });
    expect(await screen.findByText("日程安排")).toBeInTheDocument();
    expect(screen.getByText("自定义卡片视图")).toBeInTheDocument();
  });

  it("does not open the menu on the trailing click after multi-day drag selection", () => {
    const { container } = renderCalendar({ displayMode: "week" });
    const monCell = container.querySelector('[data-calendar-date="2026-12-07"]')!;
    const tueCell = container.querySelector('[data-calendar-date="2026-12-08"]')!;
    const tueBtn = screen.getByRole("button", { name: "2026-12-08" });

    fireEvent(
      monCell,
      new MouseEvent("pointerdown", { bubbles: true, button: 0 }),
    );
    fireEvent(tueCell, new MouseEvent("pointerover", { bubbles: true }));
    fireEvent(window, new MouseEvent("pointerup", { bubbles: true, button: 0 }));
    fireEvent.click(tueBtn, { clientX: 160, clientY: 220 });

    expect(screen.queryByText("添加到日历")).not.toBeInTheDocument();
  });

  it("vertically centers weekday and weekly summary header labels inside the 24px row in week and month views", () => {
    for (const displayMode of ["week", "month"] as const) {
      const { container, unmount } = renderCalendar({ displayMode });
      const header = container.querySelector("[data-calendar-weekday-header]");
      expect(header).toHaveClass("h-6", "py-0");
      expect(header).not.toHaveClass("py-1");

      const summaryLabel = screen.getByText(
        "dashboard.overview.groups.weeklySummary",
      );
      expect(summaryLabel).toHaveClass(
        "h-full",
        "items-center",
        "justify-center",
        "leading-none",
      );
      unmount();
    }
  });
});
