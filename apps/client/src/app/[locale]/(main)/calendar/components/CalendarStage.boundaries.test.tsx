import dayjs from "dayjs";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CalendarStage } from "./CalendarStage";

vi.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (key: string) => key }));
vi.mock("@/lib/calendar-week-start", () => ({ useCalendarWeekStartsOn: () => 1 }));
afterEach(cleanup);

const week = Array.from({ length: 7 }, (_, index) => dayjs("2026-11-30").add(index, "day"));
const props = {
  currentMonth: dayjs("2026-12-01"), weeks: [week], selectedWeek: week,
  selectedDate: dayjs("2026-12-05"), displayMode: "month" as const, navigationDirection: 1 as const,
  onSelectDate: vi.fn(), onPrev: vi.fn(), onNext: vi.fn(),
  activitiesByDate: {}, workoutsByDate: {}, competitionEventsByDate: {},
};

describe("calendar plan boundaries", () => {
  it("announces both boundaries for a one-day fixed plan", () => {
    const date = dayjs("2026-12-05");
    render(<CalendarStage {...props} range={{ startOfWeek: date, end: date }} planEndDate={date} />);
    expect(screen.getByRole("button", { name: "2026-12-05", exact: true }))
      .toHaveAccessibleDescription("planStart · planEnd");
  });

  it("does not call a generated range boundary the end of a plan", () => {
    render(<CalendarStage {...props} range={{ startOfWeek: dayjs("2026-12-01"), end: dayjs("2026-12-06") }} />);
    expect(screen.getByRole("button", { name: "2026-12-06", exact: true }))
      .not.toHaveAccessibleDescription();
    expect(screen.queryByText("planEnd")).not.toBeInTheDocument();
  });
});
