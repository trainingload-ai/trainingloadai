import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider, useTranslations } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import zhMessages from "../../../../../../../../packages/messages/client-core/zh.json";
import type { V2ActivityListItem } from "@/api/v2-activities";
import { ActivityFeedCard } from "./ActivityFeedCard";

const mocks = vi.hoisted(() => ({
  deleteActivity: vi.fn(),
  exportActivityByHashId: vi.fn(),
  removeActivityAnalysisCaches: vi.fn(),
  invalidateActivityDerivedCaches: vi.fn(),
  invalidateActivePlanAndPlanDetails: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => mocks.toastSuccess(...args),
    error: (...args: unknown[]) => mocks.toastError(...args),
  },
}));

vi.mock("@/api/activity", () => ({
  deleteActivity: (...args: unknown[]) => mocks.deleteActivity(...args),
  exportActivityByHashId: (...args: unknown[]) =>
    mocks.exportActivityByHashId(...args),
}));

vi.mock("@/lib/activity-analysis-cache", () => ({
  removeActivityAnalysisCaches: (...args: unknown[]) =>
    mocks.removeActivityAnalysisCaches(...args),
}));

vi.mock("@/lib/query-invalidation", () => ({
  invalidateActivityDerivedCaches: (...args: unknown[]) =>
    mocks.invalidateActivityDerivedCaches(...args),
  invalidateActivePlanAndPlanDetails: (...args: unknown[]) =>
    mocks.invalidateActivePlanAndPlanDetails(...args),
}));

vi.mock("@/hooks/useUserProfile", () => ({
  useUserProfile: () => ({ data: { timezone: "Asia/Shanghai" } }),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    prefetch: _prefetch,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    prefetch?: boolean;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/activities/activity-card-footer", () => ({
  ActivityCardFooter: () => null,
}));

vi.mock("@/components/activities/map-thumbnail", () => ({
  MapThumbnail: () => null,
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false }),
}));

vi.mock("@deployment/managed-ui", () => ({
  useGuestAccessText: () => (key: string) => key,
  ManagedActivityExportMenuItems: () => null,
}));

// Simplify dropdown portal/focus machinery so delete menu selection is deterministic in jsdom.
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuTrigger: ({
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => (
    <div role="menu">{children}</div>
  ),
  DropdownMenuItem: ({
    children,
    onSelect,
    disabled,
    asChild,
  }: {
    children: React.ReactNode;
    onSelect?: (event: { preventDefault: () => void }) => void;
    disabled?: boolean;
    asChild?: boolean;
  }) =>
    asChild ? (
      <>{children}</>
    ) : (
      <button
        type="button"
        role="menuitem"
        disabled={disabled}
        onClick={() => onSelect?.({ preventDefault: () => undefined })}
      >
        {children}
      </button>
    ),
  DropdownMenuSeparator: () => <hr />,
}));

const sampleActivity: V2ActivityListItem = {
  id: 101,
  hashId: "act-hash-101",
  title: "Morning Run",
  sportType: "RUN",
  subSportType: null,
  startTime: "2026-12-10T07:00:00Z",
  timezone: "Asia/Shanghai",
  duration: 2400,
  distance: 8000,
  load: 52,
  status: "READY",
  note: null,
  providers: ["manual"],
  primaryProvider: "manual",
  thirdPartyMappings: [],
};

function Harness({
  onDeleted,
}: {
  onDeleted?: (hashId: string) => void;
}) {
  const t = useTranslations("V2ActivitiesPage");
  return (
    <ActivityFeedCard
      activity={sampleActivity}
      t={t}
      onDeleted={onDeleted}
      sportCatalog={[]}
    />
  );
}

function renderCard(onDeleted = vi.fn()) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const result = render(
    <QueryClientProvider client={queryClient}>
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <Harness onDeleted={onDeleted} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { ...result, onDeleted };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.removeActivityAnalysisCaches.mockResolvedValue(undefined);
  mocks.invalidateActivityDerivedCaches.mockResolvedValue(undefined);
  mocks.invalidateActivePlanAndPlanDetails.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
});

describe("ActivityFeedCard delete toast feedback", () => {
  it("shows a success toast and notifies parent when deleting an activity succeeds", async () => {
    mocks.deleteActivity.mockResolvedValue(true);
    const { onDeleted } = renderCard();

    fireEvent.click(screen.getByRole("menuitem", { name: "删除" }));
    fireEvent.click(screen.getByRole("button", { name: "确认" }));

    await waitFor(() => {
      expect(mocks.deleteActivity).toHaveBeenCalledWith("act-hash-101");
      expect(mocks.toastSuccess).toHaveBeenCalledWith("活动已删除");
      expect(onDeleted).toHaveBeenCalledWith("act-hash-101");
    });
    expect(mocks.toastSuccess).toHaveBeenCalledTimes(1);
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it("shows an error toast and does not invoke onDeleted when deletion throws", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    mocks.deleteActivity.mockRejectedValue(new Error("Network error"));
    const { onDeleted } = renderCard();

    try {
      fireEvent.click(screen.getByRole("menuitem", { name: "删除" }));
      fireEvent.click(screen.getByRole("button", { name: "确认" }));

      await waitFor(() => {
        expect(mocks.toastError).toHaveBeenCalledWith("删除活动失败");
      });
      expect(mocks.toastSuccess).not.toHaveBeenCalled();
      expect(onDeleted).not.toHaveBeenCalled();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it("shows an error toast when deleteActivity resolves falsy", async () => {
    mocks.deleteActivity.mockResolvedValue(false);
    const { onDeleted } = renderCard();

    fireEvent.click(screen.getByRole("menuitem", { name: "删除" }));
    fireEvent.click(screen.getByRole("button", { name: "确认" }));

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith("删除活动失败");
    });
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
  });
});
