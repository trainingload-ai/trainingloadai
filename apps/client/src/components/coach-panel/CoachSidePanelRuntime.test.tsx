import { useContext } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CoachActivityPreviewContext } from "@/app/[locale]/(main)/ai-coach/coach-preview-panel";
import CoachSidePanelRuntime, {
  resolveSidePanelEntityHref,
} from "./CoachSidePanelRuntime";

const routerPush = vi.hoisted(() => vi.fn());

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: routerPush }),
}));
vi.mock("@/api/ai-coach", () => ({
  fetchCoachSessionMessages: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/app/[locale]/(main)/ai-coach/coach-rows-to-ui-messages", () => ({
  coachRowsToUiMessages: () => [],
}));
vi.mock("@/app/[locale]/(main)/ai-coach/coach-runtime-provider", () => ({
  CoachRuntimeProvider: () => {
    const openActivity = useContext(CoachActivityPreviewContext);
    return (
      <div>
        <button
          type="button"
          onClick={() =>
            openActivity?.(
              {
                kind: "activity_detail",
                hashId: "act-hash/123",
                section: "overview",
              },
              "Morning Run",
            )
          }
        >
          Open activity overview
        </button>
        <button
          type="button"
          onClick={() =>
            openActivity?.(
              {
                kind: "activity_detail",
                hashId: "act-hash-456",
                section: "timeline",
              },
              "Intervals",
            )
          }
        >
          Open activity timeline
        </button>
        <button
          type="button"
          onClick={() =>
            openActivity?.({ kind: "athlete_overview" }, "Dashboard")
          }
        >
          Open overview
        </button>
      </div>
    );
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("CoachSidePanelRuntime entity routing (G5)", () => {
  it("resolves activity_detail by encoded hashId with optional section instead of falling back to home", () => {
    expect(
      resolveSidePanelEntityHref({
        kind: "activity_detail",
        hashId: "abc/123",
        section: "overview",
      }),
    ).toBe("/activities/abc%2F123");

    expect(
      resolveSidePanelEntityHref({
        kind: "activity_detail",
        hashId: "xyz-99",
        section: "timeline",
      }),
    ).toBe("/activities/xyz-99?section=timeline");

    expect(
      resolveSidePanelEntityHref({
        kind: "plan_detail",
        planId: "p1",
        title: "Primary",
      }),
    ).toBe("/plan");

    expect(resolveSidePanelEntityHref({ kind: "athlete_overview" })).toBe(
      "/dashboard",
    );
  });

  it("routes clicked activity cards from side panel to /activities/:hashId", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <CoachSidePanelRuntime sid="sid-1" onPersistSid={vi.fn()} />
      </QueryClientProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Open activity overview" }),
    );
    expect(routerPush).toHaveBeenCalledWith("/activities/act-hash%2F123");

    fireEvent.click(
      screen.getByRole("button", { name: "Open activity timeline" }),
    );
    expect(routerPush).toHaveBeenCalledWith(
      "/activities/act-hash-456?section=timeline",
    );

    fireEvent.click(screen.getByRole("button", { name: "Open overview" }));
    expect(routerPush).toHaveBeenCalledWith("/dashboard");
  });
});
