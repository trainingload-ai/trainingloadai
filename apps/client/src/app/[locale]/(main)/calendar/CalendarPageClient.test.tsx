import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import dayjs from "dayjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MobileNavigationProvider,
  useRegisteredMobileNavigation,
} from "@/components/mobile-app/components/MobileNavigationProvider";

const { mockSearchParams, mockSetSelectedDate, mockUsePcViewport } = vi.hoisted(
  () => ({
    mockSearchParams: { value: new URLSearchParams() },
    mockSetSelectedDate: vi.fn(),
    mockUsePcViewport: { value: false as boolean | undefined },
  }),
);

vi.mock("next/navigation", () => ({
  useSearchParams: () => mockSearchParams.value,
}));

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/calendar",
}));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/hooks/use-mobile", () => ({
  usePcViewport: () => mockUsePcViewport.value,
}));

vi.mock("@/hooks/useSetPageTitle", () => ({
  useSetPageTitle: () => {},
}));

vi.mock("@/components/mobile-app/hooks/use-mobile-edge-swipe", () => ({
  useMobileEdgeSwipe: () => {},
}));

vi.mock("@/components/mobile-app/components/MobileSidePage", () => ({
  MobileSidePage: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock("@/components/mobile-app/components/MobileSidePageTrigger", () => ({
  MobileSidePageTrigger: ({
    children,
    onToggle,
    openLabel,
  }: {
    children?: React.ReactNode;
    onToggle?: () => void;
    openLabel?: string;
  }) => (
    <button type="button" aria-label={openLabel} onClick={onToggle}>
      {children}
    </button>
  ),
}));

vi.mock("@/api/calendar-markers", () => ({
  useCalendarDayMarkers: () => ({ data: [] }),
}));

vi.mock("@/lib/calendar-week-start", () => ({
  useCalendarWeekStartsOn: () => 1,
}));

vi.mock("./components/useCalendarViewModel", () => ({
  useCalendarViewModel: (
    _currentMonth: dayjs.Dayjs,
    _range: unknown,
    _displayedMonth: dayjs.Dayjs,
    _isPc: boolean,
    initialDate: dayjs.Dayjs,
  ) => ({
    weeks: [],
    selectedDate: initialDate,
    setSelectedDate: mockSetSelectedDate,
    selectedWeek: [],
    selectedActivities: [],
    selectedCompetitionEvents: [],
    activePlanId: null,
    activePlan: null,
    activitiesByDate: {},
    workoutsByDate: {},
    competitionEventsByDate: {},
    tssByDate: {},
    range: null,
  }),
}));

vi.mock("./components/use-calendar-working-draft", () => ({
  useCalendarWorkingDraftQuery: () => ({ data: undefined }),
}));

vi.mock("./components/calendar-editing", () => ({
  CalendarEditingDialogs: () => null,
  useCalendarEditing: () => ({
    moveWorkout: vi.fn(),
    createOnDate: vi.fn(),
    requestMove: vi.fn(),
  }),
}));

vi.mock("next/dynamic", () => ({
  default: () => () => null,
}));

import { CalendarPageClient } from "./CalendarPageClient";

function MobileHeaderHarness() {
  const nav = useRegisteredMobileNavigation();
  return <header data-testid="mobile-nav-trailing">{nav?.trailing}</header>;
}

describe("CalendarPageClient narrow-screen Today button badge (ST-5)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T10:00:00"));
    mockUsePcViewport.value = false;
    mockSearchParams.value = new URLSearchParams("date=2026-12-25");
    mockSetSelectedDate.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("displays today's local day-of-month instead of the ?date= deep-link day and jumps to today on click", () => {
    render(
      <MobileNavigationProvider>
        <MobileHeaderHarness />
        <CalendarPageClient initialAnchorDate="2026-12-25" />
      </MobileNavigationProvider>,
    );

    const todayButton = screen.getByRole("button", { name: "today" });
    expect(todayButton).toHaveTextContent("14");
    expect(todayButton).not.toHaveTextContent("25");

    mockSetSelectedDate.mockClear();
    fireEvent.click(todayButton);
    expect(mockSetSelectedDate).toHaveBeenCalledTimes(1);
    const jumpedTo = mockSetSelectedDate.mock.calls[0]?.[0] as dayjs.Dayjs;
    expect(jumpedTo.format("YYYY-MM-DD")).toBe("2026-12-14");
  });

  it("hydrates cleanly without SSR/CSR text mismatch when opened via ?date= deep link", () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const tree = (
      <MobileNavigationProvider>
        <MobileHeaderHarness />
        <CalendarPageClient initialAnchorDate="2026-12-25" />
      </MobileNavigationProvider>
    );

    const html = renderToString(tree);
    const container = document.createElement("div");
    container.innerHTML = html;
    document.body.appendChild(container);

    let root: ReturnType<typeof hydrateRoot> | null = null;
    try {
      act(() => {
        root = hydrateRoot(container, tree);
      });
      const todayButton = screen.getByRole("button", { name: "today" });
      expect(todayButton).toHaveTextContent("14");
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      if (root) {
        act(() => {
          root?.unmount();
        });
      }
      container.remove();
      consoleErrorSpy.mockRestore();
    }
  });
});
