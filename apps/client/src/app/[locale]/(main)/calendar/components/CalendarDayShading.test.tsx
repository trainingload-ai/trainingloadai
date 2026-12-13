import dayjs from "dayjs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { SUPPORTED_LOCALES } from "@/i18n/locales";
import { CalendarStage } from "./CalendarStage";
import { CalendarDayButton } from "./CalendarDayButton";
import DayCell from "./DayCell";
import { calendarMonthFirstDayLabel } from "./calendar-weekday-labels";

let activeLocale = "zh";
let activeToday = "2026-12-09";

vi.mock("next-intl", () => ({
  useLocale: () => activeLocale,
  useTranslations: () => (key: string) => key,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...props}>{children}</a>
  ),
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
    calendarToday: () => activeToday,
  };
});
vi.mock(
  "@/components/calendar/calendar-schedule-model",
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import("@/components/calendar/calendar-schedule-model")
      >();
    return {
      ...original,
      calendarToday: () => activeToday,
    };
  },
);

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

beforeEach(() => {
  activeLocale = "zh";
  activeToday = "2026-12-09";
});

afterEach(cleanup);

function buildWeek(startYmd: string) {
  return Array.from({ length: 7 }, (_, index) =>
    dayjs(startYmd).add(index, "day"),
  );
}

function renderStage(
  overrides: Partial<React.ComponentProps<typeof CalendarStage>> = {},
) {
  const week = buildWeek("2026-12-07");
  const queryClient = new QueryClient({
    defaultOptions: { queries: { enabled: false } },
  });
  const props: React.ComponentProps<typeof CalendarStage> = {
    currentMonth: dayjs("2026-12-01"),
    visibleMonth: dayjs("2026-12-01"),
    weeks: [week],
    selectedWeek: week,
    selectedDate: dayjs("2026-12-09"),
    displayMode: "month",
    navigationDirection: 1,
    onSelectDate: vi.fn(),
    onPrev: vi.fn(),
    onNext: vi.fn(),
    activitiesByDate: {},
    workoutsByDate: {},
    competitionEventsByDate: {},
    tssByDate: {},
    ...overrides,
  };
  return render(
    <QueryClientProvider client={queryClient}>
      <CalendarStage {...props} />
    </QueryClientProvider>,
  );
}

describe("CalendarStage & CalendarDayButton past/today/future shading", () => {
  it("applies distinct three-state shading and date typography for past, today, and future cells", () => {
    const { container } = renderStage();

    const pastCell = container.querySelector('[data-calendar-date="2026-12-08"]');
    const todayCell = container.querySelector('[data-calendar-date="2026-12-09"]');
    const futureCell = container.querySelector('[data-calendar-date="2026-12-10"]');

    expect(pastCell).toHaveAttribute("data-calendar-period", "past");
    expect(pastCell).toHaveClass("bg-background", "dark:bg-card/55");
    expect(pastCell).not.toHaveClass("bg-card");
    const pastLabel = pastCell?.querySelector("[data-calendar-date-label]");
    expect(pastLabel).toHaveTextContent("8");
    expect(pastLabel).toHaveClass("text-muted-foreground", "font-medium");

    expect(todayCell).toHaveAttribute("data-calendar-period", "today");
    expect(todayCell).toHaveClass("bg-brand-soft/30", "dark:bg-brand-soft/20");
    const todayLabel = todayCell?.querySelector("[data-calendar-date-label]");
    expect(todayLabel).toHaveTextContent("今天");
    expect(todayLabel).toHaveClass("font-semibold", "text-foreground");
    expect(
      todayCell?.querySelector('[data-calendar-marker="today"]'),
    ).toBeInTheDocument();

    expect(futureCell).toHaveAttribute("data-calendar-period", "future");
    expect(futureCell).toHaveClass("bg-card");
    expect(futureCell).not.toHaveClass("bg-background");
    const futureLabel = futureCell?.querySelector("[data-calendar-date-label]");
    expect(futureLabel).toHaveTextContent("10");
    expect(futureLabel).toHaveClass("text-foreground", "font-medium");
  });

  it("keeps cell background and date typography completely invariant when visibleMonth changes across months", () => {
    const crossMonthWeeks = [
      buildWeek("2026-11-30"),
      buildWeek("2026-12-07"),
      buildWeek("2026-12-28"),
    ];
    const queryClient = new QueryClient({
      defaultOptions: { queries: { enabled: false } },
    });
    const baseProps: React.ComponentProps<typeof CalendarStage> = {
      currentMonth: dayjs("2026-12-01"),
      visibleMonth: dayjs("2026-12-01"),
      weeks: crossMonthWeeks,
      selectedWeek: crossMonthWeeks[1],
      selectedDate: dayjs("2026-12-09"),
      displayMode: "month",
      navigationDirection: 1,
      onSelectDate: vi.fn(),
      onPrev: vi.fn(),
      onNext: vi.fn(),
      activitiesByDate: {},
      workoutsByDate: {},
      competitionEventsByDate: {},
      tssByDate: {},
    };

    const { container, rerender } = render(
      <QueryClientProvider client={queryClient}>
        <CalendarStage {...baseProps} visibleMonth={dayjs("2026-12-01")} />
      </QueryClientProvider>,
    );

    const snapshotDates = [
      "2026-11-30",
      "2026-12-01",
      "2026-12-08",
      "2026-12-09",
      "2026-12-31",
      "2027-01-01",
      "2027-01-03",
    ];
    const capture = () =>
      Object.fromEntries(
        snapshotDates.map((dateKey) => {
          const cell = container.querySelector(
            `[data-calendar-date="${dateKey}"]`,
          );
          const label = cell?.querySelector("[data-calendar-date-label]");
          return [
            dateKey,
            {
              cellClass: cell?.className,
              labelClass: label?.className,
              labelText: label?.textContent,
              period: cell?.getAttribute("data-calendar-period"),
            },
          ];
        }),
      );

    const decVisibleSnapshot = capture();

    // Simulate scrolling into January 2027
    rerender(
      <QueryClientProvider client={queryClient}>
        <CalendarStage {...baseProps} visibleMonth={dayjs("2027-01-01")} />
      </QueryClientProvider>,
    );
    expect(capture()).toEqual(decVisibleSnapshot);

    // Simulate scrolling back into November 2026
    rerender(
      <QueryClientProvider client={queryClient}>
        <CalendarStage {...baseProps} visibleMonth={dayjs("2026-11-01")} />
      </QueryClientProvider>,
    );
    expect(capture()).toEqual(decVisibleSnapshot);

    // Both Dec 31 and Jan 1 are in the future relative to 2026-12-09, so both share future shading
    expect(decVisibleSnapshot["2026-12-31"].period).toBe("future");
    expect(decVisibleSnapshot["2027-01-01"].period).toBe("future");
    expect(decVisibleSnapshot["2026-12-31"].cellClass).toBe(
      decVisibleSnapshot["2027-01-01"].cellClass,
    );
  });

  it("renders concise localized month prefixes on the 1st of each month in zh, zh-hant, and en", () => {
    const crossMonthWeeks = [buildWeek("2026-11-30"), buildWeek("2026-12-28")];

    activeLocale = "zh";
    const zhRender = renderStage({ weeks: crossMonthWeeks });
    const zhDec1 = zhRender.container.querySelector(
      '[data-calendar-date="2026-12-01"] [data-calendar-date-label]',
    );
    const zhJan1 = zhRender.container.querySelector(
      '[data-calendar-date="2027-01-01"] [data-calendar-date-label]',
    );
    expect(zhDec1).toHaveTextContent("12月1日");
    expect(zhDec1).toHaveClass("font-semibold", "text-muted-foreground");
    expect(zhJan1).toHaveTextContent("1月1日");
    expect(zhJan1).toHaveClass("font-semibold", "text-foreground");
    zhRender.unmount();

    activeLocale = "zh-hant";
    const zhHantRender = renderStage({ weeks: crossMonthWeeks });
    expect(
      zhHantRender.container.querySelector(
        '[data-calendar-date="2027-01-01"] [data-calendar-date-label]',
      ),
    ).toHaveTextContent("1月1日");
    zhHantRender.unmount();

    activeLocale = "en";
    const enRender = renderStage({ weeks: crossMonthWeeks });
    expect(
      enRender.container.querySelector(
        '[data-calendar-date="2026-12-01"] [data-calendar-date-label]',
      ),
    ).toHaveTextContent("Dec 1");
    expect(
      enRender.container.querySelector(
        '[data-calendar-date="2027-01-01"] [data-calendar-date-label]',
      ),
    ).toHaveTextContent("Jan 1");
  });

  it("preserves the Today badge when the 1st of a month is today", () => {
    activeToday = "2027-01-01";
    activeLocale = "zh";

    const { container } = render(
      <CalendarDayButton
        date={dayjs("2027-01-01")}
        isPast={false}
        isToday
        isSelected={false}
        onSelect={vi.fn()}
      />,
    );

    const label = container.querySelector("[data-calendar-date-label]");
    expect(label).toHaveTextContent("今天");
    expect(
      container.querySelector('[data-calendar-marker="today"]'),
    ).toBeInTheDocument();
  });

  it("keeps comfortable Plan A vertical breathing room around the weekday header without altering scroll container internals", () => {
    const { container } = renderStage({ onScrollMonth: vi.fn() });
    const stageSection = container.querySelector("section");
    const header = container.querySelector("[data-calendar-weekday-header]");

    expect(stageSection).toHaveClass("pt-2");
    expect(stageSection).not.toHaveClass("pt-0");
    expect(header).toHaveClass("h-6", "py-0", "mb-2");
    expect(header).not.toHaveClass("mb-1");
  });

  it("formats 1st-of-month labels across all 10 supported locales without falling back to a bare day number", () => {
    for (const locale of SUPPORTED_LOCALES) {
      const label = calendarMonthFirstDayLabel("2027-01-01", locale);
      expect(label.trim().length).toBeGreaterThan(2);
      expect(label).not.toBe("1");
    }
  });
});

describe("DayCell past/today/future shading and first-of-month label", () => {
  it("applies three-state shading and localized 1st-of-month labels", () => {
    activeLocale = "zh";
    const { rerender } = render(
      <DayCell date={dayjs("2026-12-01")} isPast isToday={false} />,
    );

    const pastCell = screen.getByRole("button");
    expect(pastCell).toHaveAttribute("data-calendar-period", "past");
    expect(pastCell).toHaveClass("bg-background", "dark:bg-surface");
    const pastLabel = pastCell.querySelector("[data-calendar-date-label]");
    expect(pastLabel).toHaveTextContent("12月1日");
    expect(pastLabel).toHaveClass("font-semibold", "text-muted-foreground");

    rerender(<DayCell date={dayjs("2026-12-09")} isPast={false} isToday />);
    const todayCell = screen.getByRole("button");
    expect(todayCell).toHaveAttribute("data-calendar-period", "today");
    expect(todayCell).toHaveClass("bg-brand-soft/40");
    expect(
      todayCell.querySelector("[data-calendar-date-label]"),
    ).toHaveTextContent("09");

    activeLocale = "en";
    rerender(
      <DayCell date={dayjs("2027-01-01")} isPast={false} isToday={false} />,
    );
    const futureCell = screen.getByRole("button");
    expect(futureCell).toHaveAttribute("data-calendar-period", "future");
    expect(futureCell).toHaveClass("bg-card", "dark:bg-surface-strong/85");
    const futureLabel = futureCell.querySelector("[data-calendar-date-label]");
    expect(futureLabel).toHaveTextContent("Jan 1");
    expect(futureLabel).toHaveClass("font-semibold", "text-foreground");
  });
});
