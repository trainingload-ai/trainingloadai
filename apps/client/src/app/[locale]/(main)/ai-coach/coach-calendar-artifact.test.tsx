import type { PropsWithChildren } from "react";
import { cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { listCalendarWorkingDrafts } from "@/api/calendar-working-draft";
import { useCoachCalendarArtifacts } from "./coach-calendar-artifact";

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
});
