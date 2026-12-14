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
import type { ActivityTimelineItem } from "@/api/v2-activities";
import { ActivitiesPageClient } from "./ActivitiesPageClient";

const mocks = vi.hoisted(() => ({
  getActivityTimeline: vi.fn(),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({
    prefetch: vi.fn(),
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

vi.mock("./components/ActivityFeedCard", () => ({
  ActivityFeedCard: ({
    activity,
    onDeleted,
  }: {
    activity: { hashId: string; title: string; load?: number | null };
    onDeleted?: (hashId: string) => void;
  }) => (
    <article
      data-testid={`activity-card-${activity.hashId}`}
      data-height={activity.load === 99 ? "132" : "112"}
    >
      <h2>{activity.title}</h2>
      <button type="button" onClick={() => onDeleted?.(activity.hashId)}>
        delete-{activity.hashId}
      </button>
    </article>
  ),
}));

vi.mock("./components/ExternalActivityMirrorCard", () => ({
  ExternalActivityMirrorCard: ({
    mirror,
  }: {
    mirror: { id: string; title?: string | null };
  }) => (
    <article data-testid={`mirror-card-${mirror.id}`} data-height="144">
      <h2>{mirror.title}</h2>
    </article>
  ),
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

type ObserverRecord = {
  callback: ResizeObserverCallback;
  targets: Set<Element>;
};

let observerRecords: ObserverRecord[] = [];
let mainContentWidth = 1920;

class MockResizeObserver {
  private record: ObserverRecord;

  constructor(callback: ResizeObserverCallback) {
    this.record = { callback, targets: new Set() };
    observerRecords.push(this.record);
  }

  observe(target: Element) {
    const isNew = !this.record.targets.has(target);
    this.record.targets.add(target);
    if (isNew && target.hasAttribute("data-index")) {
      queueMicrotask(() => {
        if (!this.record.targets.has(target) || !target.isConnected) return;
        const height = target.getBoundingClientRect().height;
        this.record.callback(
          [
            {
              target,
              borderBoxSize: [{ inlineSize: 816, blockSize: height }],
            } as unknown as ResizeObserverEntry,
          ],
          this as unknown as ResizeObserver,
        );
      });
    }
  }

  unobserve(target: Element) {
    this.record.targets.delete(target);
  }

  disconnect() {
    this.record.targets.clear();
  }
}

function makeActivity(id: number, overrides: Partial<any> = {}): ActivityTimelineItem {
  return {
    kind: "activity",
    activity: {
      id,
      hashId: `hash-${id}`,
      title: `Activity ${id}`,
      sportType: "RUN",
      startTime: "2026-12-10T07:00:00.000Z",
      duration: 2400,
      distance: 8000,
      load: 50,
      status: "READY",
      note: null,
      providers: [],
      primaryProvider: "manual",
      thirdPartyMappings: [],
      ...overrides,
    },
  };
}

function makeMirror(id: string): ActivityTimelineItem {
  return {
    kind: "external_activity_mirror",
    mirror: {
      id,
      kind: "external_activity_mirror",
      title: `Mirror ${id}`,
      startTime: "2026-12-10T07:00:00.000Z",
      discoveredVia: "intervals_icu",
      originProvider: "garmin",
      status: "BLOCKED",
      reason: "ORIGIN_CONNECTION_REQUIRED",
      action: "MANAGE_CONNECTION",
    },
  };
}

function parseTranslateY(el: Element): number {
  const match = (el as HTMLElement).style.transform.match(/translateY\(([-\d.]+)px\)/);
  return match ? Number(match[1]) : Number.NaN;
}

function readMeasuredGaps(container: HTMLElement) {
  const rows = Array.from(container.querySelectorAll<HTMLElement>("[data-index]"))
    .map((el) => {
      const article = el.querySelector<HTMLElement>("article");
      const height = Number(article?.getAttribute("data-height") ?? "112");
      return {
        index: Number(el.getAttribute("data-index")),
        top: parseTranslateY(el),
        height,
      };
    })
    .sort((a, b) => a.index - b.index);

  const gaps: Array<{ from: number; to: number; gap: number }> = [];
  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1];
    const curr = rows[i];
    if (curr.index === prev.index + 1) {
      gaps.push({
        from: prev.index,
        to: curr.index,
        gap: curr.top - (prev.top + prev.height),
      });
    }
  }
  return { rows, gaps };
}

describe("ActivitiesPageClient real virtualizer spacing", () => {
  const originalResizeObserver = globalThis.ResizeObserver;
  const originalGetBoundingClientRect = Element.prototype.getBoundingClientRect;
  const originalOffsetHeight = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "offsetHeight",
  );
  const originalOffsetWidth = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "offsetWidth",
  );

  beforeEach(() => {
    vi.clearAllMocks();
    observerRecords = [];
    mainContentWidth = 1920;

    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

    Element.prototype.getBoundingClientRect = function mockRect(this: Element) {
      if (this.id === "main-content") {
        return {
          width: mainContentWidth,
          height: 900,
          top: 0,
          left: 0,
          right: mainContentWidth,
          bottom: 900,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        } as DOMRect;
      }
      if (this.hasAttribute("data-index")) {
        const article = this.querySelector("article");
        const h = Number(article?.getAttribute("data-height") ?? "0");
        return {
          width: 816,
          height: h,
          top: 0,
          left: 0,
          right: 816,
          bottom: h,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        } as DOMRect;
      }
      return {
        width: 816,
        height: 800,
        top: 0,
        left: 0,
        right: 816,
        bottom: 800,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect;
    };

    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get(this: HTMLElement) {
        if (this.getAttribute("role") === "region") return 800;
        if (this.hasAttribute("data-index")) {
          const article = this.querySelector("article");
          return Number(article?.getAttribute("data-height") ?? "112");
        }
        return 800;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get() {
        return 816;
      },
    });
  });

  afterEach(() => {
    cleanup();
    globalThis.ResizeObserver = originalResizeObserver;
    Element.prototype.getBoundingClientRect = originalGetBoundingClientRect;
    if (originalOffsetHeight) {
      Object.defineProperty(HTMLElement.prototype, "offsetHeight", originalOffsetHeight);
    }
    if (originalOffsetWidth) {
      Object.defineProperty(HTMLElement.prototype, "offsetWidth", originalOffsetWidth);
    }
  });

  it("keeps exact 12px gaps across mixed card heights and after #main-content width changes above max-w-6xl", async () => {
    const page1: ActivityTimelineItem[] = [
      makeMirror("m-0"),
      makeActivity(1, { load: 99 }), // 132px multi-badge / taller card
      ...Array.from({ length: 8 }, (_, idx) => makeActivity(idx + 2)),
    ];
    const page2: ActivityTimelineItem[] = [
      makeActivity(10),
      makeMirror("m-11"),
      ...Array.from({ length: 8 }, (_, idx) => makeActivity(idx + 12)),
    ];
    mocks.getActivityTimeline.mockResolvedValueOnce({
      items: page2,
      nextCursor: null,
      totalActivities: 20,
    });

    const { container } = render(
      <div id="main-content">
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <ActivitiesPageClient
            initialItems={page1}
            initialNextCursor="cursor-2"
            initialStatsPreview={{ rows: [] } as any}
            statsPreviewRange={{ start: "2026-11-01", end: "2026-12-14" }}
          />
        </NextIntlClientProvider>
      </div>,
    );

    await waitFor(() => {
      const { gaps } = readMeasuredGaps(container);
      expect(gaps.length).toBeGreaterThanOrEqual(8);
      for (const entry of gaps) {
        expect(entry.gap).toBe(12);
      }
    });

    // Regression: resizing #main-content above max-w-6xl (1920 -> 1700) does not
    // resize mounted cards, so ResizeObserver does not re-fire for cards.
    // Measured heights must be preserved and never fall back to inflated gaps.
    const mainContent = container.querySelector("#main-content")!;
    mainContentWidth = 1700;
    act(() => {
      for (const rec of observerRecords) {
        if (rec.targets.has(mainContent)) {
          rec.callback(
            [{ target: mainContent } as ResizeObserverEntry],
            {} as ResizeObserver,
          );
        }
      }
    });

    const afterResize = readMeasuredGaps(container);
    expect(afterResize.gaps.length).toBeGreaterThanOrEqual(8);
    for (const entry of afterResize.gaps) {
      expect(entry.gap).toBe(12);
    }

    // Trigger page 2 load near bottom and verify newly appended regular + mirror cards keep 12px gaps.
    const region = screen.getByRole("region", {
      name: zhMessages.V2ActivitiesPage.feed.title,
    });
    Object.defineProperty(region, "scrollHeight", { configurable: true, value: 1300 });
    Object.defineProperty(region, "clientHeight", { configurable: true, value: 800 });
    Object.defineProperty(region, "scrollTop", { configurable: true, value: 450 });
    fireEvent.scroll(region);

    await waitFor(() => {
      expect(mocks.getActivityTimeline).toHaveBeenCalledTimes(1);
    });

    await waitFor(() => {
      const { rows, gaps } = readMeasuredGaps(container);
      expect(rows.some((r) => r.index >= 11)).toBe(true);
      for (const entry of gaps) {
        expect(entry.gap).toBe(12);
      }
    });
  });

  it("preserves per-item measured heights via stable getItemKey when an activity is deleted", async () => {
    const items: ActivityTimelineItem[] = [
      makeActivity(1, { load: 99 }), // 132px
      makeActivity(2), // 112px
      makeMirror("m-3"), // 144px
      makeActivity(4), // 112px
    ];

    const { container } = render(
      <div id="main-content">
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <ActivitiesPageClient
            initialItems={items}
            initialNextCursor={null}
            initialStatsPreview={{ rows: [] } as any}
            statsPreviewRange={{ start: "2026-11-01", end: "2026-12-14" }}
          />
        </NextIntlClientProvider>
      </div>,
    );

    await waitFor(() => {
      const { gaps } = readMeasuredGaps(container);
      expect(gaps).toHaveLength(3);
      for (const entry of gaps) {
        expect(entry.gap).toBe(12);
      }
    });

    // Delete the 132px first card so the 112px card shifts into index 0.
    // Without stable getItemKey, index 0 would inherit the deleted 132px size (32px gap).
    fireEvent.click(screen.getByText("delete-hash-1"));

    await waitFor(() => {
      const { rows, gaps } = readMeasuredGaps(container);
      expect(rows).toHaveLength(3);
      expect(gaps).toHaveLength(2);
      for (const entry of gaps) {
        expect(entry.gap).toBe(12);
      }
    });
  });

  it("ignores 0px layout reads so hidden elements never collapse card height and cause overlap", async () => {
    const items: ActivityTimelineItem[] = [makeActivity(1), makeActivity(2)];
    const prevGetRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function zeroCardRect(this: Element) {
      if (this.hasAttribute("data-index")) {
        return {
          width: 0,
          height: 0,
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        } as DOMRect;
      }
      return prevGetRect.call(this);
    };

    const { container } = render(
      <div id="main-content">
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <ActivitiesPageClient
            initialItems={items}
            initialNextCursor={null}
            initialStatsPreview={{ rows: [] } as any}
            statsPreviewRange={{ start: "2026-11-01", end: "2026-12-14" }}
          />
        </NextIntlClientProvider>
      </div>,
    );

    await waitFor(() => {
      const rows = Array.from(container.querySelectorAll<HTMLElement>("[data-index]"))
        .map((el) => ({
          index: Number(el.getAttribute("data-index")),
          top: parseTranslateY(el),
        }))
        .sort((a, b) => a.index - b.index);
      expect(rows).toHaveLength(2);
      // Falls back to estimateSize (112px) + 12px gap = 124px stride (never 12px / overlap).
      expect(rows[1].top - rows[0].top).toBe(124);
    });
  });
});
