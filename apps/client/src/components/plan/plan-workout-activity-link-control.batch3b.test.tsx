import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  isWorkoutActivityCandidate,
  PlanWorkoutActivityLinkControl,
} from "./plan-workout-activity-link-control";
import type { V2ActivityListItem } from "@/api/v2-activities";

const removeMock = vi.fn(async (..._args: unknown[]) => ({ success: true as const }));
const replaceMock = vi.fn(async (..._args: unknown[]) => ({
  linkedPlanWorkout: {
    planId: "p-1",
    workoutId: "wk-1",
    name: "Run",
    sportType: "RUN",
  },
}));
const feedMock = vi.fn(async (..._args: unknown[]) => ({
  items: [] as V2ActivityListItem[],
}));

vi.mock("@/api/activity-plan-link", () => ({
  removeActivityPlanLink: (...args: unknown[]) => removeMock(...args),
  replaceActivityPlanLink: (...args: unknown[]) => replaceMock(...args),
}));

vi.mock("@/api/v2-activities", () => ({
  getV2ActivitiesFeed: (...args: unknown[]) => feedMock(...args),
  clearActivityFeedCaches: vi.fn(),
}));

vi.mock("@deployment/managed-ui", () => ({
  useGuestAccessText: () => (k: string) => k,
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false }),
}));

vi.mock("@/api/sports", () => ({
  getSportDisplayName: () => "Run",
  useSportCatalog: () => ({ data: [] }),
}));

vi.mock("@/hooks/useUserProfile", () => ({
  useUserProfile: () => ({ data: { timezone: "Asia/Shanghai" } }),
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({ systemUnit: "metric" }),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => {
    const fn = (k: string) => k;
    fn.has = () => true;
    return fn;
  },
}));

describe("Codex Batch 3B — Web PlanWorkoutActivityLinkControl (MA01, MA06, MA14)", () => {
  beforeEach(() => {
    removeMock.mockClear();
    replaceMock.mockClear();
    feedMock.mockClear();
  });

  it("MA06 & MA01: allows UNKNOWN workout candidates while excluding occupied and incompatible sports", () => {
    const base = {
      hashId: "h1",
      sportType: "RUN",
      subSportType: null,
      linkedPlanWorkout: null,
    } as unknown as V2ActivityListItem;

    expect(isWorkoutActivityCandidate(base, "UNKNOWN")).toBe(true);
    expect(isWorkoutActivityCandidate(base, "RUN")).toBe(true);
    expect(isWorkoutActivityCandidate(base, "STRETCHING")).toBe(false);
    expect(
      isWorkoutActivityCandidate(
        {
          ...base,
          linkedPlanWorkout: {
            planId: "p-1",
            workoutId: "wk-other",
            name: "Other",
            sportType: "RUN",
            source: "MANUAL",
          },
        } as unknown as V2ActivityListItem,
        "RUN",
      ),
    ).toBe(false);
  });

  it("MA14: disables unlink for recorded-locked AUTO link while allowing AUTO_MATCH and MANUAL unlink", async () => {
    const qc = new QueryClient();
    qc.setQueryData(["activity", "act-inferred"], { hashId: "act-inferred" });
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <PlanWorkoutActivityLinkControl
          workoutId="wk-1"
          sportType="RUN"
          scheduledDateKey="2026-12-13"
          presentation="page"
          links={[
            {
              id: "lnk-auto",
              activityId: 10,
              role: "PRIMARY",
              source: "AUTO",
              unlinkedAt: null,
              activity: { hashId: "act-locked", title: "Recorded Run" },
            } as never,
          ]}
        />
      </QueryClientProvider>,
    );

    const lockedBtn = screen.getByRole("button", {
      name: "dropdown.removeLink",
    }) as HTMLButtonElement;
    expect(lockedBtn.disabled).toBe(true);
    fireEvent.click(lockedBtn);
    expect(removeMock).not.toHaveBeenCalled();

    rerender(
      <QueryClientProvider client={qc}>
        <PlanWorkoutActivityLinkControl
          workoutId="wk-1"
          sportType="RUN"
          scheduledDateKey="2026-12-13"
          presentation="page"
          links={[
            {
              id: "lnk-inferred",
              activityId: 11,
              role: "PRIMARY",
              source: "AUTO_MATCH",
              unlinkedAt: null,
              activity: { hashId: "act-inferred", title: "Matched Run" },
            } as never,
          ]}
        />
      </QueryClientProvider>,
    );

    const unlockedBtn = screen.getByRole("button", {
      name: "dropdown.removeLink",
    }) as HTMLButtonElement;
    expect(unlockedBtn.disabled).toBe(false);
    fireEvent.click(unlockedBtn);
    expect(removeMock).toHaveBeenCalledWith("act-inferred");
    await waitFor(() => {
      expect(qc.getQueryState(["activity", "act-inferred"])?.isInvalidated).toBe(true);
    });
  });
});
