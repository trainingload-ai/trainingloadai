import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../../../../packages/messages/client-core/en.json";
import type { V2ActivitiesFeedQuery, V2ActivitiesFeedResponse, V2ActivityListItem } from "@/api/v2-activities";

const navState = {
  searchParams: new URLSearchParams("sportType=RUN"),
  push: vi.fn(),
};
const viewerState: {
  data: { user: { id: string } } | null;
  isPending: boolean;
} = {
  data: { user: { id: "user-A" } },
  isPending: false,
};
const feedMock = vi.fn();

vi.mock("next/navigation", () => ({
  useSearchParams: () => navState.searchParams,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
  useRouter: () => ({ push: navState.push }),
}));
vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => viewerState,
}));
vi.mock("@/hooks/useSetPageTitle", () => ({
  useSetPageTitle: () => {},
}));
vi.mock("@/hooks/use-mobile", () => ({
  MOBILE_MEDIA_QUERY: "(max-width: 767px)",
  useIsMobile: () => true,
}));
vi.mock("@/api/sports", () => ({
  useSportCatalog: () => ({ data: [] }),
}));
vi.mock("@/api/v2-activities", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/v2-activities")>();
  return {
    ...actual,
    getV2ActivitiesFeed: (...args: unknown[]) => feedMock(...args),
  };
});
vi.mock("../components/ActivityFeedCard", () => ({
  ActivityFeedCard: ({
    activity,
    onDeleted,
  }: {
    activity: V2ActivityListItem;
    onDeleted?: (hashId: string) => void;
  }) => (
    <div data-testid={`card-${activity.hashId}`}>
      <span>{activity.title}</span>
      <button
        type="button"
        onClick={() => onDeleted?.(activity.hashId)}
      >
        delete-{activity.hashId}
      </button>
    </div>
  ),
}));

import { ActivitiesSearchPageClient } from "./search-page-client";

function makeItem(id: number, title: string, sportType: "RUN" | "CYCLING" = "RUN"): V2ActivityListItem {
  return {
    id,
    hashId: `h-${id}`,
    title,
    sportType,
    startTime: "2026-12-10T08:00:00Z",
    duration: 1800,
    distance: 5000,
    load: 40,
    status: "READY",
    note: null,
    providers: ["manual"],
    primaryProvider: "manual",
    thirdPartyMappings: [],
  };
}

function renderPage() {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <ActivitiesSearchPageClient />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  Object.defineProperty(document.documentElement, "scrollHeight", {
    configurable: true,
    value: 2000,
  });
  Object.defineProperty(document.documentElement, "clientHeight", {
    configurable: true,
    value: 500,
  });
  Object.defineProperty(document.documentElement, "scrollTop", {
    configurable: true,
    value: 0,
    writable: true,
  });
});

afterEach(() => {
  vi.clearAllMocks();
  navState.searchParams = new URLSearchParams("sportType=RUN");
  viewerState.data = { user: { id: "user-A" } };
  viewerState.isPending = false;
});

describe("ActivitiesSearchPageClient (Standards:S07 & AD07)", () => {
  it("resets local items and refetches when the signed-in account switches (S07)", async () => {
    feedMock
      .mockResolvedValueOnce({
        items: [makeItem(1, "Account A Morning Run")],
        externalActivityMirrors: [],
        nextPage: null,
        summary: { count: 1, totalDistance: 5000, totalLoad: 40 },
      } satisfies V2ActivitiesFeedResponse)
      .mockResolvedValueOnce({
        items: [makeItem(2, "Account B Tempo Run")],
        externalActivityMirrors: [],
        nextPage: null,
        summary: { count: 1, totalDistance: 8000, totalLoad: 60 },
      } satisfies V2ActivitiesFeedResponse);

    const { rerender } = renderPage();
    expect(await screen.findByText("Account A Morning Run")).toBeInTheDocument();

    viewerState.data = { user: { id: "user-B" } };
    rerender(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <ActivitiesSearchPageClient />
      </NextIntlClientProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByText("Account A Morning Run")).not.toBeInTheDocument();
      expect(screen.getByText("Account B Tempo Run")).toBeInTheDocument();
    });
  });

  it("clears stale filter items, blocks page 2 scroll, and allows retry when new filter page 1 fails (AD07)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    feedMock
      .mockResolvedValueOnce({
        items: [makeItem(1, "Run 1"), makeItem(2, "Run 2")],
        externalActivityMirrors: [],
        nextPage: 2,
        summary: { count: 12, totalDistance: 10000, totalLoad: 80 },
      } satisfies V2ActivitiesFeedResponse)
      .mockRejectedValueOnce(new Error("503 Service Unavailable"))
      .mockResolvedValueOnce({
        items: [makeItem(101, "Cycling 1", "CYCLING")],
        externalActivityMirrors: [],
        nextPage: null,
        summary: { count: 1, totalDistance: 20000, totalLoad: 90 },
      } satisfies V2ActivitiesFeedResponse);

    const { rerender } = renderPage();
    expect(await screen.findByText("Run 1")).toBeInTheDocument();

    // Switch filter to CYCLING — page 1 fails with 503.
    navState.searchParams = new URLSearchParams("sportType=CYCLING");
    rerender(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <ActivitiesSearchPageClient />
      </NextIntlClientProvider>,
    );

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("Run 1")).not.toBeInTheDocument();
    // Never issued a CYCLING page 2 request after page 1 failed.
    expect(
      feedMock.mock.calls.some(
        (call) => (call[0] as V2ActivitiesFeedQuery)?.page === 2,
      ),
    ).toBe(false);

    // Clicking retry reloads CYCLING page 1 cleanly.
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Cycling 1")).toBeInTheDocument();
  });

  it("reconciles loaded pages after deletion so offset shifts never drop item 11 (AD07)", async () => {
    let serverRows = Array.from({ length: 21 }, (_, idx) =>
      makeItem(21 - idx, `r${21 - idx}`),
    );
    feedMock.mockImplementation(async (query: V2ActivitiesFeedQuery) => {
      const page = query.page ?? 1;
      const perPage = query.perPage ?? 10;
      const start = (page - 1) * perPage;
      const slice = serverRows.slice(start, start + perPage);
      const hasMore = start + perPage < serverRows.length;
      return {
        items: slice,
        externalActivityMirrors: [],
        nextPage: hasMore ? page + 1 : null,
        summary: { count: serverRows.length, totalDistance: 0, totalLoad: 0 },
      } satisfies V2ActivitiesFeedResponse;
    });

    // Prevent automatic infinite scroll from firing before we delete r21.
    Object.defineProperty(document.documentElement, "scrollHeight", {
      configurable: true,
      value: 2000,
    });
    Object.defineProperty(document.documentElement, "clientHeight", {
      configurable: true,
      value: 500,
    });
    Object.defineProperty(document.documentElement, "scrollTop", {
      configurable: true,
      value: 0,
      writable: true,
    });

    renderPage();
    expect(await screen.findByText("r21")).toBeInTheDocument();
    expect(screen.getByText("r12")).toBeInTheDocument();
    expect(screen.queryByText("r11")).not.toBeInTheDocument();

    // Delete r21 on the server and trigger onDeleted callback.
    serverRows = serverRows.filter((row) => row.hashId !== "h-21");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "delete-h-21" }));
    });

    // Reconciled page 1 must now include r11 (no offset skip) and total = 20.
    expect(await screen.findByText("r11")).toBeInTheDocument();
    expect(screen.queryByText("r21")).not.toBeInTheDocument();
    expect(screen.getByText("20 total")).toBeInTheDocument();
  });

  it("halts loadMore retry loop on page-2 failure and succeeds on manual retry click", async () => {
    feedMock
      .mockResolvedValueOnce({
        items: [makeItem(1, "Run 1"), makeItem(2, "Run 2")],
        externalActivityMirrors: [],
        nextPage: 2,
        summary: { count: 12, totalDistance: 10000, totalLoad: 80 },
      } satisfies V2ActivitiesFeedResponse)
      .mockRejectedValueOnce(new Error("HTTP 502 API server is unavailable"))
      .mockResolvedValueOnce({
        items: [makeItem(3, "Run 3")],
        externalActivityMirrors: [],
        nextPage: null,
        summary: { count: 12, totalDistance: 15000, totalLoad: 120 },
      } satisfies V2ActivitiesFeedResponse);

    renderPage();
    expect(await screen.findByText("Run 1")).toBeInTheDocument();

    // Scroll to the bottom to trigger page 2 load (which fails).
    Object.defineProperty(document.documentElement, "scrollTop", {
      configurable: true,
      value: 1500,
      writable: true,
    });
    fireEvent.scroll(document.documentElement);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(enMessages.ErrorBoundary.loadFailed);
    expect(feedMock).toHaveBeenCalledTimes(2);

    // Additional scroll events must NOT re-trigger automatic page 2 retries.
    fireEvent.scroll(document.documentElement);
    fireEvent.scroll(document.documentElement);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(feedMock).toHaveBeenCalledTimes(2);

    // Manual retry loads page 2 and clears the error banner.
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Run 3")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(feedMock).toHaveBeenCalledTimes(3);
  });
});
