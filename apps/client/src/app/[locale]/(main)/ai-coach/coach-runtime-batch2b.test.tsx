import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { CoachUiMessage } from "@/lib/ai-coach-ui-parts";
import { shouldReleaseEmptyCoachSid } from "./coach-sid-model";
import {
  clearCoachSidExpandingKeepalives,
  consumeCoachSidExpandingKeepalive,
  markCoachSidExpandingToFullPage,
} from "@/components/coach-panel/coach-handoff-keepalive";
import {
  findActiveRunningCoachRun,
  hasRunningCoachRun,
  hasServerTranscriptChanged,
} from "./coach-runtime-recovery";
import {
  CoachChatProvider,
  useCoachActions,
  useCoachThread,
} from "./coach-chat-provider";
import { selectCoachRunDeliveryMessageIndexes } from "./coach-run-view-model";
import { useCoachPageState } from "./use-coach-page-state";
import { aiCoachMessagesQueryKey } from "@/api/ai-coach";

const {
  mockFetchMessages,
  mockDeleteSession,
  mockCancelCoachRun,
  mockApplySid,
  mockClearCoachSidFromUrl,
} = vi.hoisted(() => ({
  mockFetchMessages: vi.fn(),
  mockDeleteSession: vi.fn(),
  mockCancelCoachRun: vi.fn(),
  mockApplySid: vi.fn(),
  mockClearCoachSidFromUrl: vi.fn(),
}));

vi.mock("@/api/ai-coach", () => ({
  aiCoachMessagesQueryKey: (sid: string) => ["ai-coach", "messages", sid],
  fetchCoachSessionMessages: (...args: unknown[]) => mockFetchMessages(...args),
  deleteCoachSession: (...args: unknown[]) => mockDeleteSession(...args),
  cancelCoachRun: (...args: unknown[]) => mockCancelCoachRun(...args),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("sid=sid-handoff-1"),
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({ data: { user: { id: "user-1" } }, isPending: false }),
}));

vi.mock("./use-coach-sid", () => ({
  useCoachSid: () => ({
    sid: "sid-handoff-1",
    applySid: mockApplySid,
    clearCoachSidFromUrl: mockClearCoachSidFromUrl,
  }),
}));

function makeRunMessage(args: {
  id: string;
  runId: string;
  attemptId: string;
  status: "running" | "completed" | "failed" | "cancelled" | "awaiting_input";
  revision?: number;
  text?: string;
}): CoachUiMessage {
  return {
    id: args.id,
    role: "assistant",
    metadata: { runId: args.runId, attemptId: args.attemptId },
    parts: [
      {
        type: "data-coach-run",
        id: `${args.runId}:${args.attemptId}`,
        data: {
          runId: args.runId,
          attemptId: args.attemptId,
          messageId: args.id,
          revision: args.revision ?? 1,
          status: args.status,
          startedAt: "2026-12-13T00:00:00.000Z",
          previousExecutionMs: 0,
          executionMs: 100,
        },
      },
      ...(args.text ? [{ type: "text" as const, text: args.text }] : []),
    ],
  };
}

describe("Coach runtime batch 2B (Web: CR01, CR04, CR05, CR07)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearCoachSidExpandingKeepalives();
  });

  describe("CR01: never auto-delete coach sessions on empty history read", () => {
    it("shouldReleaseEmptyCoachSid refuses stale or in-flight fetches", () => {
      expect(
        shouldReleaseEmptyCoachSid({
          sid: "sid-1",
          messagesStatus: "success",
          messageCount: 0,
          isFetchedAfterMount: false,
          isFetching: true,
        }),
      ).toBe(false);

      expect(
        shouldReleaseEmptyCoachSid({
          sid: "sid-1",
          messagesStatus: "success",
          messageCount: 0,
          isFetchedAfterMount: true,
          isFetching: false,
        }),
      ).toBe(true);
    });

    it("does not call deleteCoachSession when stale empty cache exists during expand to /ai-coach", async () => {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      // Simulate stale empty cache left over from opening side panel before turn completed.
      queryClient.setQueryData(aiCoachMessagesQueryKey("sid-handoff-1"), []);
      await queryClient.invalidateQueries({
        queryKey: aiCoachMessagesQueryKey("sid-handoff-1"),
        refetchType: "none",
      });

      mockFetchMessages.mockResolvedValue([
        { id: "m1", role: "user", content: "Keep this", createdAt: "2026-12-13T00:00:00.000Z" },
        { id: "m2", role: "assistant", content: "Saved reply", createdAt: "2026-12-13T00:00:01.000Z" },
      ]);

      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      );

      const { result } = renderHook(() => useCoachPageState(true), { wrapper });
      await waitFor(() => {
        expect(result.current.initialMessages).toHaveLength(2);
      });

      expect(mockDeleteSession).not.toHaveBeenCalled();
      expect(mockClearCoachSidFromUrl).not.toHaveBeenCalled();
    });

    it("only clears local URL selection without deleting when authoritative fetch returns empty", async () => {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      mockFetchMessages.mockResolvedValue([]);

      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      );

      renderHook(() => useCoachPageState(true), { wrapper });
      await waitFor(() => {
        expect(mockClearCoachSidFromUrl).toHaveBeenCalledTimes(1);
      });

      expect(mockDeleteSession).not.toHaveBeenCalled();
    });

    it("reuses SSR-hydrated messages within staleTime without triggering a duplicate GET or loading flash", async () => {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      // Simulate HydrationBoundary data hydrated 12s ago (typical slow 4G hydration delay).
      queryClient.setQueryData(
        aiCoachMessagesQueryKey("sid-handoff-1"),
        [
          {
            id: "m-ssr-1",
            role: "assistant",
            content: "Prefetched coach response",
            createdAt: "2026-12-14T00:00:00.000Z",
          },
        ],
        { updatedAt: Date.now() - 12_000 },
      );

      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      );

      const { result } = renderHook(() => useCoachPageState(true), { wrapper });
      expect(result.current.isLoading).toBe(false);
      expect(result.current.initialMessages).toHaveLength(1);
      await Promise.resolve();
      expect(mockFetchMessages).not.toHaveBeenCalled();
    });
  });

  describe("CR04: keepalive handoff when expanding side panel to full page", () => {
    it("consumes keepalive token once for matching SID and ignores other SIDs", () => {
      markCoachSidExpandingToFullPage("sid-live-1", 1000);
      expect(consumeCoachSidExpandingKeepalive("sid-other", 1005)).toBe(false);
      expect(consumeCoachSidExpandingKeepalive("sid-live-1", 1005)).toBe(true);
      expect(consumeCoachSidExpandingKeepalive("sid-live-1", 1010)).toBe(false);
    });
  });

  describe("CR05: restored running session exposes stop, blocks duplicate send, detects concurrent runs", () => {
    it("detects active running run even when a later run failed and compares all messages", () => {
      const runARunning = makeRunMessage({
        id: "m-a",
        runId: "run-a",
        attemptId: "att-a1",
        status: "running",
        revision: 1,
      });
      const runBFailed = makeRunMessage({
        id: "m-b",
        runId: "run-b",
        attemptId: "att-b1",
        status: "failed",
        revision: 2,
      });
      const runACompleted = makeRunMessage({
        id: "m-a",
        runId: "run-a",
        attemptId: "att-a1",
        status: "completed",
        revision: 3,
        text: "Finished A",
      });

      expect(hasRunningCoachRun([runARunning, runBFailed])).toBe(true);
      expect(findActiveRunningCoachRun([runARunning, runBFailed])).toEqual({
        runId: "run-a",
        attemptId: "att-a1",
      });
      expect(
        hasServerTranscriptChanged(
          [runARunning, runBFailed],
          [runACompleted, runBFailed],
        ),
      ).toBe(true);
      expect(hasRunningCoachRun([runACompleted, runBFailed])).toBe(false);
    });

    it("marks restored running thread as isRunning, blocks append, and cancels active run on stop", async () => {
      const sendMessage = vi.fn();
      const stopLocal = vi.fn();
      const onAfterCancel = vi.fn();
      mockCancelCoachRun.mockResolvedValue({ ok: true });

      const runningMsg = makeRunMessage({
        id: "m-a",
        runId: "run-a",
        attemptId: "att-a1",
        status: "running",
      });
      const failedMsg = makeRunMessage({
        id: "m-b",
        runId: "run-b",
        attemptId: "att-b1",
        status: "failed",
      });

      const fakeChat: any = {
        status: "ready",
        messages: [runningMsg, failedMsg],
        sendMessage,
        stop: stopLocal,
        setMessages: vi.fn(),
      };

      let observedIsRunning = false;
      let actionsRef: ReturnType<typeof useCoachActions> | null = null;
      function Probe() {
        observedIsRunning = useCoachThread((s) => s.isRunning);
        actionsRef = useCoachActions();
        return null;
      }

      render(
        <CoachChatProvider
          chat={fakeChat}
          onStopError={vi.fn()}
          onAfterCancel={onAfterCancel}
        >
          <Probe />
        </CoachChatProvider>,
      );

      expect(observedIsRunning).toBe(true);
      await act(async () => {
        await actionsRef?.append("Should be blocked");
      });
      expect(sendMessage).not.toHaveBeenCalled();

      await act(async () => {
        await actionsRef?.stop();
      });
      expect(mockCancelCoachRun).toHaveBeenCalledWith("run-a", "att-a1");
      expect(onAfterCancel).toHaveBeenCalledTimes(1);
      expect(stopLocal).not.toHaveBeenCalled();
    });
  });

  describe("CR07: consistent delivery row selection after regeneration", () => {
    it("hides superseded completed attempt on regeneration success, but preserves it on regeneration failure/cancel", () => {
      const completed1 = makeRunMessage({
        id: "a1",
        runId: "run-1",
        attemptId: "att-1",
        status: "completed",
        text: "Swim",
      });
      const completed2 = makeRunMessage({
        id: "a2",
        runId: "run-1",
        attemptId: "att-2",
        status: "completed",
        text: "Bike",
      });
      const failed2 = makeRunMessage({
        id: "a2-fail",
        runId: "run-1",
        attemptId: "att-2",
        status: "failed",
      });
      const cancelled2 = makeRunMessage({
        id: "a2-cancel",
        runId: "run-1",
        attemptId: "att-2",
        status: "cancelled",
      });

      expect([...selectCoachRunDeliveryMessageIndexes([completed1, completed2])]).toEqual([1]);
      expect(
        [...selectCoachRunDeliveryMessageIndexes([completed1, failed2])].sort(),
      ).toEqual([0, 1]);
      expect(
        [...selectCoachRunDeliveryMessageIndexes([completed1, cancelled2])].sort(),
      ).toEqual([0, 1]);
    });
  });
});
