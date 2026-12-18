import dayjs from "dayjs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CalendarStage } from "./CalendarStage";
import { CALENDAR_MARKER_QUERY_KEY } from "@/api/calendar-markers";
import { apiFetch } from "@/lib/api";

vi.mock("@/lib/api", async (load) => ({
  ...(await load<typeof import("@/lib/api")>()),
  apiFetch: vi.fn(async () => ({ markers: [] })),
}));

vi.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (key: string) => key }));
vi.mock("@/lib/calendar-week-start", () => ({ useCalendarWeekStartsOn: () => 1 }));
vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({ useCoachPanel: () => ({ openWithPrompt: vi.fn() }) }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.mocked(apiFetch).mockReset();
});

const week = Array.from({ length: 7 }, (_, index) => dayjs("2026-11-30").add(index, "day"));
const props = {
  currentMonth: dayjs("2026-12-01"), weeks: [week], selectedWeek: week,
  selectedDate: dayjs("2026-12-05"), displayMode: "month" as const, navigationDirection: 1 as const,
  onSelectDate: vi.fn(), onPrev: vi.fn(), onNext: vi.fn(),
  activitiesByDate: {}, workoutsByDate: {}, competitionEventsByDate: {},
};

describe("calendar plan boundaries", () => {
  it("does not show lifecycle boundaries for the persistent training plan", () => {
    const date = dayjs("2026-12-05");
    render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{enabled:false}}})}><CalendarStage {...props} range={{ startOfWeek: date, end: date }} planEndDate={date} /></QueryClientProvider>);
    expect(screen.getByRole("button", { name: "2026-12-05" }))
      .not.toHaveAccessibleDescription();
    expect(screen.queryByText("planStart")).not.toBeInTheDocument();
    expect(screen.queryByText("planEnd")).not.toBeInTheDocument();
  });

  it("does not call a generated range boundary the end of a plan", () => {
    render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{enabled:false}}})}><CalendarStage {...props} range={{ startOfWeek: dayjs("2026-12-01"), end: dayjs("2026-12-06") }} /></QueryClientProvider>);
    expect(screen.getByRole("button", { name: "2026-12-06" }))
      .not.toHaveAccessibleDescription();
    expect(screen.queryByText("planEnd")).not.toBeInTheDocument();
  });
});

it("loads only uncovered marker dates for a continuing span or a newly visible edge", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const observed = new Map<Element, () => void>();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(target: Element) {
        observed.set(target, () =>
          this.callback(
            [{ target, isIntersecting: true } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          ),
        );
      }
      disconnect() {}
    },
  );
  const client = new QueryClient();
  const start = "2026-11-25";
  const end = "2027-01-11";
  client.setQueryData(
    [...CALENDAR_MARKER_QUERY_KEY, start, end],
    [{ id: "rest", type: "REST", date: start, note: "Rest week" }],
  );
  vi.mocked(apiFetch).mockImplementation(async (path) => ({
    markers: path.includes("start=2027-01-12")
      ? [{ id: "new", type: "NOTE", date: "2027-01-12", note: "Race prep" }]
      : [],
  }));
  render(
    <QueryClientProvider client={client}>
      <CalendarStage
        {...props}
        onScrollMonth={vi.fn()}
        initialMarkerWindow={{ start, end }}
      />
    </QueryClientProvider>,
  );
  const paths = () => vi.mocked(apiFetch).mock.calls.map(([path]) => path);
  await waitFor(() =>
    expect(paths()).toEqual([
      "/plans/calendar/day-markers?start=2026-09-08&end=2026-11-24",
    ]),
  );
  const edge = document.querySelector('[data-calendar-date="2027-01-12"]')!;
  expect(observed.has(edge)).toBe(true);
  act(() => observed.get(edge)!());
  await waitFor(() =>
    expect(
      document.querySelector('[data-calendar-date="2027-01-12"]'),
    ).toHaveTextContent("Race prep"),
  );
  expect(paths()).toHaveLength(2);
  expect(paths()[1]).toBe(
    "/plans/calendar/day-markers?start=2027-01-12&end=2027-04-08",
  );
  expect(
    document.querySelector('[data-calendar-date="2026-11-25"]'),
  ).toHaveTextContent("Rest week");
  client.clear();
}, 15_000);
