import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { MobileDayPage } from "./mobile-day-page";

const state = vi.hoisted(() => ({
  failed: false,
  navigation: null as { title: ReactNode; trailing: ReactNode } | null,
  create: vi.fn(),
  retry: vi.fn(),
  replace: vi.fn(),
  search: "",
}));
vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string) => key,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(state.search),
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ replace: state.replace }),
}));
vi.mock("next/dynamic", () => ({
  default:
    () =>
    ({
      workoutId,
      planId,
      onOpenChange,
    }: {
      workoutId: string;
      planId?: string;
      onOpenChange: (open: boolean) => void;
    }) => (
      <div data-testid="detail">
        {workoutId}:{planId}
        <button onClick={() => onOpenChange(false)}>Close detail</button>
      </div>
    ),
}));
vi.mock("@/hooks/useSetPageTitle", () => ({ useSetPageTitle: vi.fn() }));
vi.mock("@/components/mobile-app/components/MobileNavigationProvider", () => ({
  useMobileNavigation: (config: typeof state.navigation) => {
    state.navigation = config;
  },
}));
vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false }),
}));
vi.mock("@tanstack/react-query", () => ({
  keepPreviousData: <T,>(previousData: T) => previousData,
  useQuery: () => ({
    data: [],
    isPending: false,
    isError: false,
    refetch: state.retry,
  }),
}));
vi.mock("@/hooks/useActivities", () => ({
  useMonthlyActivities: () => ({
    data: { activities: [] },
    isPending: false,
    isError: false,
    refetch: state.retry,
  }),
}));
vi.mock("../../calendar/components/useCalendarViewModel", () => ({
  useCalendarSchedule: () => ({
    activePlanId: "plan-a",
    scheduleQuery: {
      isPending: false,
      isError: state.failed,
      refetch: state.retry,
    },
    workoutsByDate: {
      "2026-12-05": [
        { id: "planned", planId: "plan-a", name: "Plan course" },
        { id: "independent", planId: null, name: "Independent course" },
      ],
    },
  }),
}));
vi.mock("../../calendar/components/MobileCalendarSessionCards", () => ({
  MobileCalendarDayContent: ({
    workouts,
    onWorkoutPress,
  }: {
    workouts: { id: string; name: string }[];
    onWorkoutPress: (item: unknown) => void;
  }) => (
    <>
      {workouts.map((item) => (
        <button key={item.id} onClick={() => onWorkoutPress(item)}>
          {item.name}
        </button>
      ))}
    </>
  ),
}));
vi.mock("../../calendar/components/calendar-editing", () => ({
  useCalendarEditing: () => ({ createOnDate: state.create }),
  CalendarEditingDialogs: () => null,
}));
vi.mock("../../calendar/components/MobileActivityDetailSheetContent", () => ({
  MobileActivityDetailSheetContent: () => null,
}));
vi.mock("@/components/mobile-app/components/MobileSheet", () => ({
  MobileSheet: () => null,
}));
vi.mock("@/components/competition/competition-event-dialog", () => ({
  CompetitionEventDetails: () => null,
}));
vi.mock("@/components/ui/load-error-state", () => ({
  LoadErrorState: ({ onRetry }: { onRetry: () => void }) => (
    <button onClick={onRetry}>Retry</button>
  ),
}));

describe("mobile day detail", () => {
  beforeEach(() => {
    state.failed = false;
    state.search = "";
    vi.clearAllMocks();
  });
  it("follows same-day deep links and clears a closed detail from the URL", () => {
    state.search = "workout=planned&planId=plan-a";
    const { rerender } = render(<MobileDayPage dateKey="2026-12-05" />);
    expect(screen.getByTestId("detail")).toHaveTextContent("planned:plan-a");
    state.search = "workout=independent";
    rerender(<MobileDayPage dateKey="2026-12-05" />);
    expect(screen.getByTestId("detail")).toHaveTextContent("independent:");
    fireEvent.click(screen.getByRole("button", { name: "Close detail" }));
    expect(state.replace).toHaveBeenCalledWith("/day/2026-12-05", {
      scroll: false,
    });
    expect(screen.queryByTestId("detail")).not.toBeInTheDocument();
  });
  it("shows every scheduled course and opens an independent course without a plan ID", () => {
    render(<MobileDayPage dateKey="2026-12-05" />);
    expect(
      screen.getByRole("button", { name: "Plan course" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Independent course" }));
    expect(screen.getByTestId("detail")).toHaveTextContent("independent:");
    expect(screen.queryByText("教练建议")).not.toBeInTheDocument();
  });
  it("uses the actual date and offers creation on that date", () => {
    render(<MobileDayPage dateKey="2026-12-05" />);
    render(
      <header>
        {state.navigation?.title}
        {state.navigation?.trailing}
      </header>,
    );
    expect(screen.getByText("2026年12月5日")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "createWorkoutButton" }),
    );
    expect(state.create.mock.calls[0][0]).toBe("workout");
    expect(state.create.mock.calls[0][1].format("YYYY-MM-DD")).toBe(
      "2026-12-05",
    );
  });
  it("offers retry while retaining cached courses on a failed refresh", () => {
    state.failed = true;
    render(<MobileDayPage dateKey="2026-12-05" />);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(state.retry).toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Independent course" }),
    ).toBeInTheDocument();
  });
});
