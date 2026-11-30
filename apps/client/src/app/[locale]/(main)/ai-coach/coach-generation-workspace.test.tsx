import { act, renderHook, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { CoachMessageView } from "./coach-chat-provider";
import {
  useCoachCalendarArtifacts,
  useCoachCalendarTabs,
} from "./coach-calendar-artifact";

const source = vi.hoisted(() => ({ messages: [] as CoachMessageView[] }));
vi.mock("./coach-chat-provider", () => ({
  useCoachThread: (select: any) => select(source),
}));
afterEach(() => {
  cleanup();
  source.messages = [];
});
const draft = {
  title: "Plan",
  periodWeeks: 44,
  workouts: [
    {
      weekIndex: 1,
      dayIndex: 1,
      name: "Accepted course",
      sportType: "RUN",
      text: "work 30m",
    },
  ],
};
function message(
  completed: number,
  status = "running",
  final = false,
  attemptId = "attempt-1",
): CoachMessageView {
  return {
    id: "message-1",
    role: "assistant",
    content: [],
    status: { type: "running" },
    ui: {
      id: "message-1",
      role: "assistant",
      parts: [
        { type: "data-coach-run", data: { runId: "run-1", status, attemptId } },
        {
          type: "data-coach-plan-generation",
          id: "run-1:calendar",
          data: {
            version: 1,
            assessmentId: "a",
            startDate: "2026-11-30",
            periodWeeks: 44,
            completedThroughWeek: completed,
            draft: { ...draft, workouts: completed ? draft.workouts : [] },
          },
        },
        ...(final
          ? [
              {
                type: "data-coach-tool",
                data: {
                  name: "PresentCoachPlanDraft",
                  toolCallId: "draft",
                  input: draft,
                },
              },
            ]
          : []),
      ],
    },
  } as CoachMessageView;
}
function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderHook(() => useCoachCalendarTabs(useCoachCalendarArtifacts()), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}
it("opens the sidebar before any course exists, then updates the same tab as weeks arrive", async () => {
  source.messages = [message(0)];
  const { result, rerender } = mount();
  await waitFor(() => expect(result.current.visible).toBe(true));
  expect(result.current.active).toMatchObject({
    kind: "plan-generation-calendar",
    generation: { completedThroughWeek: 0 },
  });
  expect(result.current.openedIds).toHaveLength(1);
  source.messages = [message(1)];
  rerender();
  expect(result.current.active).toMatchObject({
    generation: {
      completedThroughWeek: 1,
      draft: { workouts: [{ name: "Accepted course" }] },
    },
  });
  expect(result.current.openedIds).toHaveLength(1);
});
it("keeps a manually closed sidebar closed across updates and allows reopening after interruption", async () => {
  source.messages = [message(1)];
  const { result, rerender } = mount();
  await waitFor(() => expect(result.current.visible).toBe(true));
  act(() => result.current.close());
  source.messages = [message(2, "failed")];
  rerender();
  expect(result.current.visible).toBe(false);
  act(() => result.current.openFromCard("plan-generation-calendar", "run-1"));
  expect(result.current.visible).toBe(true);
  expect(result.current.active).toMatchObject({
    status: "failed",
    generation: { completedThroughWeek: 2 },
  });
});
it("hands the preview to the final draft without leaving duplicate generation tabs", async () => {
  source.messages = [message(1)];
  const { result, rerender } = mount();
  await waitFor(() => expect(result.current.visible).toBe(true));
  source.messages = [message(44, "completed", true)];
  rerender();
  await waitFor(() =>
    expect(result.current.active?.kind).toBe("plan-draft-calendar"),
  );
  expect(result.current.tabs).toHaveLength(1);
  expect(result.current.tabs[0].kind).toBe("plan-draft-calendar");
});

it("reopens the same calendar for a new retry attempt before its first week is accepted", async () => {
  source.messages = [message(1, "failed")];
  const { result, rerender } = mount();
  await waitFor(() => expect(result.current.visible).toBe(true));
  act(() => result.current.close());
  source.messages = [message(1, "running", false, "attempt-2")];
  rerender();
  await waitFor(() => expect(result.current.visible).toBe(true));
  expect(result.current.tabs).toHaveLength(1);
  expect(result.current.active).toMatchObject({
    attemptId: "attempt-2",
    generation: { completedThroughWeek: 1 },
  });
});

it("keeps a new conversation empty when another conversation has a retained calendar draft", () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { result, rerender } = renderHook(
    ({ id }) =>
      useCoachCalendarTabs([
        {
          kind: "published-calendar",
          id,
          planId: "plan",
          title: "Plan",
          initialDate: "2026-12-01",
          workingDraft: true,
        },
      ]),
    {
      initialProps: { id: "working:plan" },
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  expect(result.current.visible).toBe(false);
  expect(result.current.tabs).toHaveLength(0);
  rerender({ id: "current-message:calendar" });
  expect(result.current.visible).toBe(true);
});
