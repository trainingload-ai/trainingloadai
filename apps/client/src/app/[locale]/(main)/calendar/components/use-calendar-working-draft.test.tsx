import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import zhMessages from "../../../../../../../../packages/messages/client-core/zh.json";
import {
  classifyCalendarDraftError,
  type CalendarWorkingDraft,
} from "@shared/plan-calendar-draft";
import { ApiFetchError } from "@/lib/api";
import { toast } from "sonner";
import {
  useCalendarWorkingDraft,
  workingDraftErrorMessageKey,
} from "./use-calendar-working-draft";

const mocks = vi.hoisted(() => ({
  beginCalendarWorkingDraft: vi.fn(),
  listCalendarWorkingDrafts: vi.fn().mockResolvedValue([]),
  getCalendarWorkingDraft: vi.fn(),
  writeCalendarWorkingDraft: vi.fn(),
  invalidateAfterPlanMutation: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/api/calendar-working-draft", () => ({
  beginCalendarWorkingDraft: (...args: unknown[]) =>
    mocks.beginCalendarWorkingDraft(...args),
  listCalendarWorkingDrafts: () => mocks.listCalendarWorkingDrafts(),
  getCalendarWorkingDraft: (...args: unknown[]) =>
    mocks.getCalendarWorkingDraft(...args),
  writeCalendarWorkingDraft: (...args: unknown[]) =>
    mocks.writeCalendarWorkingDraft(...args),
}));

vi.mock("@/lib/query-invalidation", () => ({
  invalidateAfterPlanMutation: (...args: unknown[]) =>
    mocks.invalidateAfterPlanMutation(...args),
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const READY_DRAFT: CalendarWorkingDraft = {
  id: "draft-273",
  planId: "plan-273",
  title: "Primary Plan",
  revision: 2,
  stage: "READY",
  edits: [],
  workouts: {},
  progress: { completed: 1, total: 1 },
  review: {
    adjustmentId: "draft-273",
    versionId: "ver-2",
    revision: 2,
  },
  updatedAt: "2099-12-14T10:00:00.000Z",
};

describe("useCalendarWorkingDraft 422 PLAN_SCHEDULE_INVALID error handling", () => {
  it("classifies 422 PLAN_SCHEDULE_INVALID with issues and localized server messages as schedule_invalid", () => {
    expect(
      classifyCalendarDraftError({
        status: 422,
        errorCode: "PLAN_SCHEDULE_INVALID",
        message: "请检查计划排期，调整有冲突的课次。",
        data: { issues: [{ code: "DAILY_TIME_BUDGET", date: "2099-12-15" }] },
      }),
    ).toEqual({
      kind: "schedule_invalid",
      issues: [{ code: "DAILY_TIME_BUDGET", date: "2099-12-15" }],
      serverMessage: "请检查计划排期，调整有冲突的课次。",
    });

    expect(
      classifyCalendarDraftError({
        status: 422,
        errorCode: "PLAN_SCHEDULE_INVALID",
        message: "PLAN_SCHEDULE_INVALID: FIXED_REST_DAY@2099-12-20",
        data: { issues: [{ code: "FIXED_REST_DAY", date: "2099-12-20" }] },
      }),
    ).toEqual({
      kind: "schedule_invalid",
      issues: [{ code: "FIXED_REST_DAY", date: "2099-12-20" }],
    });

    expect(workingDraftErrorMessageKey("schedule_invalid")).toBe(
      "scheduleInvalid",
    );
  });

  it("shows the specific schedule conflict toast instead of generic failed copy when confirm returns 422 PLAN_SCHEDULE_INVALID", async () => {
    mocks.getCalendarWorkingDraft.mockResolvedValue(READY_DRAFT);
    mocks.writeCalendarWorkingDraft.mockRejectedValueOnce(
      new ApiFetchError(
        "请检查计划排期，调整有冲突的课次。",
        422,
        "PLAN_SCHEDULE_INVALID",
        { issues: [{ code: "DAILY_TIME_BUDGET", date: "2099-12-15" }] },
      ),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      </NextIntlClientProvider>
    );

    const { result } = renderHook(() => useCalendarWorkingDraft("plan-273"), {
      wrapper,
    });

    await waitFor(() => {
      expect(result.current.draft?.id).toBe("draft-273");
    });

    await act(async () => {
      result.current.mutation.mutate({ action: "confirm" });
    });

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        zhMessages.CalendarMove.workingDraft.issues.DAILY_TIME_BUDGET,
      );
    });
    expect(toast.error).not.toHaveBeenCalledWith(
      zhMessages.CalendarMove.workingDraft.failed,
    );
  });

  it("classifies 409 CALENDAR_CONCURRENT_CONFLICT as concurrent_conflict and shows a localized retryable toast without leaking the raw code", async () => {
    expect(
      classifyCalendarDraftError({
        status: 409,
        errorCode: "CALENDAR_CONCURRENT_CONFLICT",
      }),
    ).toEqual({ kind: "concurrent_conflict" });
    expect(workingDraftErrorMessageKey("concurrent_conflict")).toBe(
      "concurrentConflict",
    );

    mocks.getCalendarWorkingDraft.mockResolvedValue(READY_DRAFT);
    mocks.writeCalendarWorkingDraft.mockRejectedValueOnce(
      new ApiFetchError(
        "Your calendar was updated in the background. Please try confirming again.",
        409,
        "CALENDAR_CONCURRENT_CONFLICT",
      ),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      </NextIntlClientProvider>
    );

    const { result } = renderHook(() => useCalendarWorkingDraft("plan-273"), {
      wrapper,
    });

    await waitFor(() => {
      expect(result.current.draft?.id).toBe("draft-273");
    });

    await act(async () => {
      result.current.mutation.mutate({ action: "confirm" });
    });

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        zhMessages.CalendarMove.workingDraft.concurrentConflict,
      );
    });
    const shownMessage = String(vi.mocked(toast.error).mock.calls[0]?.[0] ?? "");
    expect(shownMessage).not.toContain("CALENDAR_CONCURRENT_CONFLICT");
    expect(shownMessage).not.toBe(zhMessages.CalendarMove.workingDraft.failed);
  });
});
