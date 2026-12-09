import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { expect, it, vi } from "vitest";
import messages from "../../../../../../../packages/messages/client-core/zh.json";
import {
  useCoachCalendarArtifacts,
  latestPublishedCalendarId,
  readCoachPublishedCalendar,
  readCoachPublishedCalendars,
} from "./coach-calendar-artifact";
import { useCoachThread } from "./coach-chat-provider";
import { invalidateAfterPlanMutation } from "@/lib/query-invalidation";
import type { CoachMessageView } from "./coach-chat-provider";
import { CoachPublishedCalendarCard } from "./coach-published-calendar-card";
vi.mock("./coach-chat-provider", () => ({ useCoachThread: vi.fn() }));
vi.mock("@/api/calendar-working-draft", () => ({listCalendarWorkingDrafts: async () => []}));
vi.mock("@/lib/query-invalidation", () => ({invalidateAfterPlanMutation: vi.fn()}));
vi.mock("@/api/usePlans", () => ({
  usePlanDetail: () => ({ data: undefined }),
}));
vi.mock("../calendar/components/use-calendar-working-draft", async (importOriginal) => ({
  ...await importOriginal<typeof import("../calendar/components/use-calendar-working-draft")>(),
  useCalendarWorkingDraftQuery: () => ({ data: null }),
  calendarWorkingDraftKey: (id: string) => ["calendar-working-draft",id],
}));
vi.mock("@/lib/calendar-week-start", () => ({
  useCalendarWeekStartsOn: () => 1,
}));
const message = (id: string, planId = "plan", activity = false) =>
  ({
    id,
    role: "assistant",
    content: [],
    status: { type: "complete" },
    ui: {
      id,
      role: "assistant",
      parts: [
        activity
          ? {
              type: "data-coach-activity",
              data: {
                runId: `run-${id}`,
                calendarEdit: {
                  planId,
                  title: "Plan",
                  initialDate: "2099-12-01",
                },
              },
            }
          : {
              type: "data-coach-tool",
              data: {
                name: "PlanCalendarView",
                toolCallId: "calendar",
                input: { planId, title: "Plan", initialDate: "2099-12-01" },
              },
            },
      ],
    },
  }) as CoachMessageView;
it("expires only an older card for the same plan, including new live edits", () => {
  const old = message("old"),
    newer = message("new"),
    other = message("other", "other-plan");
  expect(latestPublishedCalendarId([old, newer, other], "plan")).toBe(
    readCoachPublishedCalendar(newer)?.id,
  );
  const live = message("live", "plan", true);
  expect(latestPublishedCalendarId([old, newer, live], "plan")).toBe(
    "live:working:plan",
  );
});
it("makes the historical card visibly expired and prevents pointer and keyboard activation", () => {
  const open = vi.fn();
  const client = new QueryClient();
  const calendar = readCoachPublishedCalendar(message("old"))!;
  render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CoachPublishedCalendarCard calendar={calendar} onOpen={open} expired />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  const card = screen.getByRole("button", { name: /Plan/ });
  expect(card).toBeDisabled();
  expect(screen.getByText(/已过期/)).toBeVisible();
  fireEvent.click(card);
  fireEvent.keyDown(card, { key: "Enter" });
  expect(open).not.toHaveBeenCalled();
});

it("tracks every plan in a multi-calendar reply", () => {
  const old = message("old"),
    both = message("both");
  both.ui.parts.push(...message("other", "other-plan").ui.parts);
  expect(readCoachPublishedCalendars(both).map((c) => c.planId)).toEqual([
    "plan",
    "other-plan",
  ]);
  expect(latestPublishedCalendarId([old, both], "plan")).toBe(
    "both:tool:calendar",
  );
});
it("preserves an interrupted working draft's visible entry while failed read cards do not expire the prior entry", () => {
  const old = message("old"),
    failed = message("failed"),
    working = message("working", "plan", true);
  failed.content = [
    {
      type: "data",
      name: "coach-turn-error",
      data: { code: "model_unavailable" },
    },
  ];
  working.content = failed.content;
  expect(readCoachPublishedCalendars(failed)).toEqual([]);
  expect(latestPublishedCalendarId([old, failed], "plan")).toBe(
    readCoachPublishedCalendar(old)?.id,
  );
  expect(readCoachPublishedCalendars(working)[0]).toMatchObject({
    workingDraft: true,
  });
  expect(latestPublishedCalendarId([old, working], "plan")).toBe(
    "working:working:plan",
  );
});

it("refreshes the published schedule once after a conversational application receipt", async () => {
  const receipt = message("applied");
  receipt.ui.parts = [{type:"data-coach-tool",data:{name:"PlanCalendarEdit",toolCallId:"confirm",input:{id:"draft",planId:"plan",revision:8,stage:"APPLIED"}}}];
  vi.mocked(useCoachThread).mockImplementation((select:any) => select({messages:[receipt]}));
  const client = new QueryClient();
  const invalidate = vi.spyOn(client,"invalidateQueries");
  const {rerender,unmount} = renderHook(() => useCoachCalendarArtifacts(),{wrapper:({children})=><QueryClientProvider client={client}>{children}</QueryClientProvider>});
  await waitFor(()=>expect(invalidateAfterPlanMutation).toHaveBeenCalledWith(client,{planId:"plan"}));
  expect(invalidate).toHaveBeenCalledWith({queryKey:["calendar-working-draft","plan"]});
  rerender();
  expect(invalidateAfterPlanMutation).toHaveBeenCalledTimes(1);
  unmount();
});
