import type { PropsWithChildren } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { listCalendarWorkingDrafts } from "@/api/calendar-working-draft";
import {
  calendarArtifactKey,
  useCoachCalendarArtifacts,
  useCoachCalendarTabs,
  type CoachPublishedCalendarArtifact,
} from "./coach-calendar-artifact";

vi.mock("./coach-chat-provider", () => ({
  useCoachThread: (selector: (state: { messages: [] }) => unknown) =>
    selector({ messages: [] }),
}));

type WorkingDrafts = Awaited<ReturnType<typeof listCalendarWorkingDrafts>>;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderArtifacts(working: WorkingDrafts) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity, gcTime: Infinity },
    },
  });
  client.setQueryData(["calendar-working-drafts"], working);
  function Wrapper({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  }
  return {
    ...renderHook(() => useCoachCalendarArtifacts(), { wrapper: Wrapper }),
    client,
  };
}

const workingDrafts = (): WorkingDrafts => [
  {
    id: "draft-new",
    planId: "plan-new",
    title: "New plan",
    stage: "EDITING",
    revision: 2,
    updatedAt: "2026-12-03T08:00:00.000Z",
  },
  {
    id: "draft-old",
    planId: "plan-old",
    title: "Old plan",
    stage: "EDITING",
    revision: 1,
    updatedAt: "2026-12-02T08:00:00.000Z",
  },
];

describe("Coach calendar artifacts", () => {
  it.each([false, true])(
    "renders working drafts when toReversed is unavailable (populated: %s)",
    (populated) => {
      const descriptor = Object.getOwnPropertyDescriptor(
        Array.prototype,
        "toReversed",
      );
      Object.defineProperty(Array.prototype, "toReversed", {
        value: undefined,
        configurable: true,
        writable: true,
      });
      try {
        const { result } = renderArtifacts(populated ? workingDrafts() : []);
        expect(result.current.map((artifact) => artifact.id)).toEqual(
          populated ? ["working:plan-old", "working:plan-new"] : [],
        );
      } finally {
        if (descriptor)
          Object.defineProperty(Array.prototype, "toReversed", descriptor);
        else Reflect.deleteProperty(Array.prototype, "toReversed");
      }
    },
  );

  it("reverses draft presentation without changing the shared query cache", () => {
    const working = workingDrafts();
    const original = structuredClone(working);
    Object.freeze(working);
    const { result, client, rerender } = renderArtifacts(working);

    expect(result.current.map((artifact) => artifact.id)).toEqual([
      "working:plan-old",
      "working:plan-new",
    ]);
    rerender();
    expect(result.current.map((artifact) => artifact.id)).toEqual([
      "working:plan-old",
      "working:plan-new",
    ]);
    expect(client.getQueryData(["calendar-working-drafts"])).toBe(working);
    expect(working).toEqual(original);
  });

  it("matches deduplicated historical calendar cards by planId, forwards initialDate, and clears tabs on panel close without ghost resurrection", () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const latestArtifact: CoachPublishedCalendarArtifact = {
      kind: "published-calendar",
      id: "msg-2:tool:cal-2",
      planId: "plan-primary",
      title: "Primary Plan",
      initialDate: "2026-12-20",
      explicitOpen: true,
      isRunning: false,
    };
    const key = calendarArtifactKey(latestArtifact);
    const { result } = renderHook(() => useCoachCalendarTabs([latestArtifact]), {
      wrapper: ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });

    // Click an older message's calendar card whose id was deduplicated out of artifacts.
    act(() => {
      result.current.openFromCard("published-calendar", "msg-1:tool:cal-1", {
        planId: "plan-primary",
        initialDate: "2026-12-08",
      });
    });
    expect(result.current.visible).toBe(true);
    expect(result.current.openedIds).toEqual([key]);
    expect(result.current.selection).toBe(key);
    expect(result.current.focusDates[key]?.date).toBe("2026-12-08");

    // Panel-level close must clear openedIds and selection so opening a different tab
    // later does NOT ghost-resurrect the closed calendar tab.
    act(() => {
      result.current.close();
    });
    expect(result.current.visible).toBe(false);
    expect(result.current.openedIds).toEqual([]);
    expect(result.current.selection).toBeNull();

    // Opening an activity read tab now should contain ONLY that read tab, not the closed calendar.
    act(() => {
      result.current.openTab("activity:hash-1");
    });
    expect(result.current.visible).toBe(true);
    expect(result.current.openedIds).toEqual(["activity:hash-1"]);
    expect(result.current.selection).toBe("activity:hash-1");

    // Reopening the calendar later still works via card click or top-bar button.
    act(() => {
      result.current.openFromCard("published-calendar", "msg-1:tool:cal-1", {
        planId: "plan-primary",
        initialDate: "2026-12-01",
      });
    });
    expect(result.current.openedIds).toEqual(["activity:hash-1", key]);
    expect(result.current.selection).toBe(key);
    expect(result.current.focusDates[key]?.date).toBe("2026-12-01");
  });
});
