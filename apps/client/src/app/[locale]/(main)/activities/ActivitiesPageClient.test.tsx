import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import zhMessages from "../../../../../../../packages/messages/client-core/zh.json";
import { clearActivityFeedCaches, type ActivityTimelineItem } from "@/api/v2-activities";
import { ActivitiesPageClient } from "./ActivitiesPageClient";

const mocks = vi.hoisted(() => ({
  routerPrefetch: vi.fn(),
  getActivityTimeline: vi.fn(),
  warmV2ActivitiesFeed: vi.fn(),
  virtualizerMeasure: vi.fn(),
  lastVirtualizerOptions: null as Record<string, any> | null,
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({
    prefetch: mocks.routerPrefetch,
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

vi.mock("@/api/v2-activities", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/v2-activities")>();
  return {
    ...actual,
    getActivityTimeline: (...args: unknown[]) =>
      mocks.getActivityTimeline(...args),
    warmV2ActivitiesFeed: (...args: unknown[]) =>
      mocks.warmV2ActivitiesFeed(...args),
  };
});

vi.mock("@/api/charts", () => ({
  useActivityMetricSummary: (_metric: string, _params: unknown, opts: any) => ({
    data: opts?.initialData ?? { rows: [] },
    refetch: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock("@/api/sports", () => ({
  useSportCatalog: () => ({ data: [] }),
}));

vi.mock("@/hooks/useSetPageTitle", () => ({
  useSetPageTitle: vi.fn(),
}));

vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => false,
  usePcViewport: () => true,
}));

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: (options: {
    count: number;
    estimateSize?: (index: number) => number;
    gap?: number;
    getItemKey?: (index: number) => string | number;
  }) => {
    mocks.lastVirtualizerOptions = options;
    const gap = options.gap ?? 0;
    let cursor = 0;
    const items = Array.from({ length: options.count }, (_, index) => {
      const size = options.estimateSize ? options.estimateSize(index) : 112;
      const start = cursor;
      cursor += size + gap;
      return {
        index,
        key: options.getItemKey ? options.getItemKey(index) : index,
        start,
        size,
      };
    });
    const totalSize = items.length > 0 ? cursor - gap : 0;
    return {
      getVirtualItems: () => items,
      getTotalSize: () => totalSize,
      measure: mocks.virtualizerMeasure,
      measureElement: vi.fn(),
    };
  },
}));

vi.mock("./components/ActivityFeedCard", () => ({
  ActivityFeedCard: ({ activity }: { activity: { title: string } }) => (
    <div data-testid="activity-card">{activity.title}</div>
  ),
}));

vi.mock("./components/ExternalActivityMirrorCard", () => ({
  ExternalActivityMirrorCard: () => null,
}));

vi.mock("./components/ActivitiesStats/ActivityStatsPreviewCard", () => ({
  ActivityStatsPreviewCard: () => <div data-testid="stats-preview" />,
}));

vi.mock("@/components/activities/ActivityUploadCard", () => ({
  ActivityUploadCard: () => <div data-testid="upload-card" />,
}));

vi.mock("./DeferredActivitiesMiniMap", () => ({
  DeferredActivitiesMiniMap: ({ title }: { title?: string }) => (
    <div data-testid="mock-deferred-minimap" aria-label={title} />
  ),
}));

function makeItems(count: number): ActivityTimelineItem[] {
  return Array.from({ length: count }, (_, index) => ({
    kind: "activity" as const,
    activity: {
      id: index + 1,
      hashId: `hash-${index + 1}`,
      title: `Activity ${index + 1}`,
      sportType: "RUN" as const,
      startTime: "2026-12-10T07:00:00.000Z",
      duration: 2400,
      distance: 8000,
      load: 50,
      status: "READY" as const,
      note: null,
      providers: [],
      primaryProvider: "manual",
      thirdPartyMappings: [],
    },
  }));
}

describe("ActivitiesPageClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getActivityTimeline.mockResolvedValue({
      items: [],
      nextCursor: null,
      totalActivities: 10,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("does not fire redundant page-1 warmV2ActivitiesFeed or eager page-2 timeline fetches on mount", async () => {
    const items = makeItems(10);
    const { container } = render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <ActivitiesPageClient
          initialItems={items}
          initialNextCursor="cursor-page-2"
          initialStatsPreview={{ rows: [] } as any}
          statsPreviewRange={{ start: "2026-11-01", end: "2026-12-14" }}
        />
      </NextIntlClientProvider>,
    );

    // Wait a tick to ensure no mount effects fire redundant API calls.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(mocks.warmV2ActivitiesFeed).not.toHaveBeenCalled();
    expect(mocks.getActivityTimeline).not.toHaveBeenCalled();

    // Hovering the search bar only prefetches the route, never calling warmV2ActivitiesFeed.
    const searchLink = screen.getByRole("link", {
      name: zhMessages.V2ActivitiesPage.searchEntry,
    });
    fireEvent.mouseEnter(searchLink);
    expect(mocks.routerPrefetch).toHaveBeenCalledWith("/activities/search");
    expect(mocks.warmV2ActivitiesFeed).not.toHaveBeenCalled();

    // Map card keeps /map link separate from the interactive mini-map slot (valid HTML).
    const miniMapSlot = screen.getByTestId("mock-deferred-minimap");
    expect(miniMapSlot.closest("a")).toBeNull();
    expect(container.querySelector('a[href="/map"]')).not.toBeNull();

    // Right-rail manual strength log card renders the upgraded strength sport icon with semantic tinting.
    const strengthRailIcon = container.querySelector('svg[data-sport-visual="strength"]');
    expect(strengthRailIcon).not.toBeNull();
    expect(strengthRailIcon?.getAttribute("class") ?? "").toContain("text-warning/80");
  });

  it("loads the next timeline page only when the user scrolls near the bottom", async () => {
    const items = makeItems(10);
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <ActivitiesPageClient
          initialItems={items}
          initialNextCursor="cursor-page-2"
          initialStatsPreview={{ rows: [] } as any}
          statsPreviewRange={{ start: "2026-11-01", end: "2026-12-14" }}
        />
      </NextIntlClientProvider>,
    );

    expect(mocks.getActivityTimeline).not.toHaveBeenCalled();

    const feedRegion = screen.getByRole("region", {
      name: zhMessages.V2ActivitiesPage.feed.title,
    });
    Object.defineProperty(feedRegion, "scrollHeight", {
      configurable: true,
      value: 1600,
    });
    Object.defineProperty(feedRegion, "clientHeight", {
      configurable: true,
      value: 600,
    });
    Object.defineProperty(feedRegion, "scrollTop", {
      configurable: true,
      value: 900,
    });

    fireEvent.scroll(feedRegion);

    await waitFor(() =>
      expect(mocks.getActivityTimeline).toHaveBeenCalledWith({
        cursor: "cursor-page-2",
        limit: 10,
      }),
    );
  });

  it("configures useVirtualizer with a 12px gap, stable item keys, accurate estimates, and never wipes caches via measure()", () => {
    const items: ActivityTimelineItem[] = [
      {
        kind: "external_activity_mirror",
        mirror: {
          id: "mirror-1",
          kind: "external_activity_mirror",
          title: "Shadow Run",
          startTime: "2026-12-10T07:00:00.000Z",
          discoveredVia: "intervals_icu",
          originProvider: "garmin",
          status: "BLOCKED",
          reason: "ORIGIN_CONNECTION_REQUIRED",
          action: "MANAGE_CONNECTION",
        },
      },
      ...makeItems(3),
    ];

    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <ActivitiesPageClient
          initialItems={items}
          initialNextCursor={null}
          initialStatsPreview={{ rows: [] } as any}
          statsPreviewRange={{ start: "2026-11-01", end: "2026-12-14" }}
        />
      </NextIntlClientProvider>,
    );

    expect(mocks.virtualizerMeasure).not.toHaveBeenCalled();
    expect(mocks.lastVirtualizerOptions?.gap).toBe(12);
    expect(mocks.lastVirtualizerOptions?.estimateSize(0)).toBe(148);
    expect(mocks.lastVirtualizerOptions?.estimateSize(1)).toBe(112);
    expect(mocks.lastVirtualizerOptions?.getItemKey(0)).toBe("mirror:mirror-1");
    expect(mocks.lastVirtualizerOptions?.getItemKey(1)).toBe("activity:1:hash-1");
  });

  it("refreshes retained and remounted server items after a title change", async () => {
    const initialItems = makeItems(1);
    const updated = makeItems(1);
    if (updated[0].kind === "activity") updated[0].activity.title = "Updated run";
    mocks.getActivityTimeline.mockResolvedValue({ items: updated, nextCursor: null });
    const page = (
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <ActivitiesPageClient initialItems={initialItems} initialNextCursor={null}
          initialStatsPreview={{ rows: [] } as never}
          statsPreviewRange={{ start: "2026-11-01", end: "2026-12-14" }} />
      </NextIntlClientProvider>
    );
    const view = render(page);
    expect(screen.getByText("Activity 1")).toBeVisible();
    act(() => clearActivityFeedCaches({ titlesChanged: true }));
    expect(await screen.findByText("Updated run")).toBeVisible();
    view.unmount();
    render(page);
    expect(await screen.findByText("Updated run")).toBeVisible();
  });
});
