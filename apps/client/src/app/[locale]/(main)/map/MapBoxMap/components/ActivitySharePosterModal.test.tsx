import React from "react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ActivitySharePosterModal } from "./ActivitySharePosterModal";

const state = vi.hoisted(() => ({
  webglSupported: true,
  throwOnConstruct: null as Error | null,
  mapConstructCount: 0,
  markMapWebGLUnavailable: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: {
      hashId: "act-1",
      sportType: "RUN",
      activityName: "Morning Run",
      startTime: "2026-12-30T08:00:00Z",
      duration: 3600,
      averageSpeed: 3.2,
    },
    isLoading: false,
  }),
}));

vi.mock("@/api/useActivityLayer", () => ({
  useActivityLayer: () => ({
    data: {
      maps: [{ hashId: "act-1", polyline: "_p~iF~ps|U_ulLnnqC_mqNvxq`@" }],
    },
    isLoading: false,
  }),
}));

vi.mock("@/api/useActivityMetric", () => ({
  useActivityMetricSeries: () => ({ data: { rows: [] } }),
}));

vi.mock("@/api/runtime-capabilities", () => ({
  useRuntimeMapConfiguration: () => ({
    config: {
      provider: "mapbox",
      styleUrl: null,
      tileUrl: null,
      attribution: null,
      maxZoom: 18,
      publicToken: "pk.test-token",
      tilePolicy: { browserOnly: true, bulkDownloadAllowed: false },
    },
    isLoading: false,
  }),
}));

vi.mock("@/lib/map/webgl-support", () => ({
  isMapWebGLSupported: () => state.webglSupported,
  markMapWebGLUnavailable: () => {
    state.webglSupported = false;
    state.markMapWebGLUnavailable();
  },
}));

vi.mock("@deployment/map-engine", () => ({
  Map: class {
    constructor() {
      state.mapConstructCount += 1;
      if (state.throwOnConstruct) {
        throw state.throwOnConstruct;
      }
    }
    on = vi.fn();
    off = vi.fn();
    once = vi.fn();
    remove = vi.fn();
    setStyle = vi.fn();
    isStyleLoaded = vi.fn(() => false);
  },
  LngLatBounds: class {
    extend() {
      return this;
    }
  },
  canInitializeMapEngine: vi.fn(() => true),
  configureMapEngine: vi.fn(),
  getMapCanvasExportOptions: () => ({ preserveDrawingBuffer: true }),
}));

vi.mock("@/components/ui/responsive-modal", () => ({
  ResponsiveModal: ({
    open,
    children,
  }: {
    open: boolean;
    children: React.ReactNode;
  }) => (open ? <div data-testid="poster-modal">{children}</div> : null),
  ResponsiveModalContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  ResponsiveModalHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  ResponsiveModalFooter: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  ResponsiveModalTitle: ({ children }: { children: React.ReactNode }) => (
    <h2>{children}</h2>
  ),
}));

describe("ActivitySharePosterModal", () => {
  beforeEach(() => {
    state.webglSupported = true;
    state.throwOnConstruct = null;
    state.mapConstructCount = 0;
    state.markMapWebGLUnavailable.mockReset();
  });

  it("skips instantiating the map, shows localized fallback, and disables export when WebGL2 is unavailable", () => {
    state.webglSupported = false;

    render(
      <ActivitySharePosterModal
        open
        onOpenChange={vi.fn()}
        activityId="act-1"
        theme="light"
      />,
    );

    expect(state.mapConstructCount).toBe(0);
    expect(screen.getByTestId("map-webgl-unavailable-card")).toBeVisible();
    expect(screen.getByText("webglUnavailableTitle")).toBeVisible();
    expect(screen.getByText("webglUnavailableDescription")).toBeVisible();

    const shareButtons = screen.getAllByRole("button", {
      name: "actions.share",
    });
    expect(shareButtons.length).toBeGreaterThan(0);
    for (const button of shareButtons) {
      expect(button).toBeDisabled();
    }
  });

  it("catches synchronous Map constructor failures without crashing the modal and disables export", () => {
    state.throwOnConstruct = new Error("Failed to initialize WebGL.");

    render(
      <ActivitySharePosterModal
        open
        onOpenChange={vi.fn()}
        activityId="act-1"
        theme="dark"
      />,
    );

    expect(state.mapConstructCount).toBe(1);
    expect(state.markMapWebGLUnavailable).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("map-webgl-unavailable-card")).toBeVisible();
    expect(screen.getByText("webglUnavailableTitle")).toBeVisible();

    const shareButtons = screen.getAllByRole("button", {
      name: "actions.share",
    });
    for (const button of shareButtons) {
      expect(button).toBeDisabled();
    }
  });
});
