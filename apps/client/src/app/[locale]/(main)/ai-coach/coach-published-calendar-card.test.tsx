import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readCoachPlanCalendar } from "@shared/ai-coach-schema";
import messages from "../../../../../../../packages/messages/client-core/zh.json";
import {
  latestPublishedCalendarId,
  readCoachPublishedCalendar,
  readCoachPublishedCalendars,
} from "./coach-calendar-artifact";
import type { CoachMessageView } from "./coach-chat-provider";
import { CoachPublishedCalendarCard } from "./coach-published-calendar-card";

const workingDraftMock = vi.hoisted(() => ({
  value: { data: null as { edits: unknown[] } | null, isPending: false, isError: false },
}));

vi.mock("@/api/usePlans", () => ({
  usePlanDetail: () => ({ data: undefined }),
}));
vi.mock("../calendar/components/use-calendar-working-draft", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../calendar/components/use-calendar-working-draft")
  >()),
  useCalendarWorkingDraftQuery: () => workingDraftMock.value,
  calendarWorkingDraftKey: (id: string) => ["calendar-working-draft", id],
}));
vi.mock("@/lib/calendar-week-start", () => ({
  useCalendarWeekStartsOn: () => 1,
}));

beforeEach(() => {
  workingDraftMock.value = { data: null, isPending: false, isError: false };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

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

it("tracks the latest published calendar per plan across messages", () => {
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

it("keeps historical calendar cards clickable without an expired disabled state and forwards initialDate", () => {
  const open = vi.fn();
  const client = new QueryClient();
  const calendar = readCoachPublishedCalendar(message("old"))!;
  render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CoachPublishedCalendarCard calendar={calendar} onOpen={open} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  const card = screen.getByRole("button", { name: /Plan/ });
  expect(card).not.toBeDisabled();
  expect(screen.queryByText(/已过期/)).toBeNull();
  fireEvent.click(card);
  expect(open).toHaveBeenCalledWith("2099-12-01");
});

it("preserves the 7-day week view while working draft query is pending or errored, and shows pending badge only when edits exist", () => {
  const open = vi.fn();
  const client = new QueryClient();
  const calendar = readCoachPublishedCalendar(message("pending-check"))!;

  workingDraftMock.value = { data: null, isPending: true, isError: false };
  const pendingView = render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CoachPublishedCalendarCard calendar={calendar} onOpen={open} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  expect(pendingView.container.querySelectorAll("ol > li")).toHaveLength(7);
  expect(
    pendingView.container.querySelector("[data-calendar-working-status]"),
  ).toBeNull();
  pendingView.unmount();

  workingDraftMock.value = { data: null, isPending: false, isError: true };
  const errorView = render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CoachPublishedCalendarCard calendar={calendar} onOpen={open} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  expect(errorView.container.querySelectorAll("ol > li")).toHaveLength(7);
  errorView.unmount();

  workingDraftMock.value = {
    data: { edits: [{ kind: "ADD" }, { kind: "MOVE" }] },
    isPending: false,
    isError: false,
  };
  const draftView = render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CoachPublishedCalendarCard calendar={calendar} onOpen={open} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  expect(draftView.container.querySelectorAll("ol > li")).toHaveLength(7);
  expect(
    draftView.container.querySelector("[data-calendar-working-status]"),
  ).toHaveTextContent("待确认变更 (2)");
});

it("falls back to a default title when plan title is blank in readCoachPlanCalendar", () => {
  expect(
    readCoachPlanCalendar({
      planId: "plan-1",
      title: "   ",
      initialDate: "2026-12-11",
    }),
  ).toEqual({
    planId: "plan-1",
    title: "Training Plan",
    initialDate: "2026-12-11",
  });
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

it("marks the stretched card trigger with data-tap-feedback=false and forwards clicked day dates", () => {
  const open = vi.fn();
  const client = new QueryClient();
  const calendar = readCoachPublishedCalendar(message("day-click"))!;
  const { container } = render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CoachPublishedCalendarCard calendar={calendar} onOpen={open} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );

  const cardArticle = container.querySelector("article");
  expect(cardArticle?.className).toContain("tap-feedback");

  const headerButton = screen.getByRole("button", { name: /Plan/ });
  expect(headerButton).toHaveAttribute("data-tap-feedback", "false");
  fireEvent.click(headerButton);
  expect(open).toHaveBeenLastCalledWith("2099-12-01");

  const dayButton = container.querySelector<HTMLButtonElement>(
    'button[data-calendar-day="2099-12-03"]',
  );
  expect(dayButton).not.toBeNull();
  fireEvent.click(dayButton!);
  expect(open).toHaveBeenLastCalledWith("2099-12-03");
});
