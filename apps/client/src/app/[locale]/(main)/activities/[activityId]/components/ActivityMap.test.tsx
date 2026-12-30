import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ActivityMap from "./ActivityMap";

const layerState = vi.hoisted(() => ({
  value: {
    data: undefined as undefined | { maps: Array<{ polyline: string }> },
    isLoading: false,
  },
}));

const activityState = vi.hoisted(() => ({
  value: {
    data: undefined as
      | undefined
      | {
          mapThumbnailUrl?: string | null;
          mapThumbnailDarkUrl?: string | null;
        },
  },
}));

const mapMockState = vi.hoisted(() => ({
  unavailable: false,
  shouldThrow: false,
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/hooks/useActivityId", () => ({
  useActivityId: () => "run-one",
}));

vi.mock("@/hooks/useActivities", () => ({
  useGetActivity: () => activityState.value,
}));

vi.mock("@/api/useActivityLayer", () => ({
  useActivityLayer: () => layerState.value,
}));

vi.mock("@/components/activities/map-thumbnail", () => ({
  MapThumbnail: ({
    lightUrl,
    darkUrl,
  }: {
    lightUrl?: string | null;
    darkUrl?: string | null;
  }) => (
    <div
      data-testid="activity-map-thumbnail"
      data-light-url={lightUrl ?? ""}
      data-dark-url={darkUrl ?? ""}
    />
  ),
}));

vi.mock("@/components/MapBoxMap/MapBoxMap", () => ({
  default: ({
    className,
    interactive,
    lockedFitBoundsPadding,
    fitBoundsMaxZoom,
    showInteractionOverlay,
    onMapUnavailable,
    fallback,
  }: {
    className: string;
    interactive: boolean;
    lockedFitBoundsPadding: unknown;
    fitBoundsMaxZoom: number;
    showInteractionOverlay: boolean;
    onMapUnavailable?: () => void;
    fallback?: React.ReactNode;
  }) => {
    React.useEffect(() => {
      if (mapMockState.unavailable) {
        onMapUnavailable?.();
      }
    }, [onMapUnavailable]);

    if (mapMockState.shouldThrow) {
      throw new Error("Unexpected map crash");
    }

    if (mapMockState.unavailable) {
      return <div data-testid="map-webgl-unavailable">{fallback}</div>;
    }

    return (
      <div
        data-testid="route-map"
        data-class-name={className}
        data-interactive={String(interactive)}
        data-padding={JSON.stringify(lockedFitBoundsPadding)}
        data-max-zoom={fitBoundsMaxZoom}
        data-show-overlay={String(showInteractionOverlay)}
      />
    );
  },
}));

vi.mock("@/components/ui/ThemeLogo", () => ({
  default: () => <div data-testid="theme-logo" />,
}));

describe("ActivityMap", () => {
  beforeEach(() => {
    layerState.value = { data: undefined, isLoading: false };
    activityState.value = { data: undefined };
    mapMockState.unavailable = false;
    mapMockState.shouldThrow = false;
  });

  it("does not reserve a map section when the activity has no route", () => {
    const { container } = render(<ActivityMap />);

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByTestId("route-map")).not.toBeInTheDocument();
  });

  it("renders a locked map and allows enabling interaction", () => {
    layerState.value = {
      data: { maps: [{ polyline: "route" }] },
      isLoading: false,
    };

    render(<ActivityMap />);

    expect(screen.getByTestId("route-map")).toHaveAttribute(
      "data-interactive",
      "false",
    );
    expect(screen.getByTestId("route-map")).toHaveAttribute(
      "data-show-overlay",
      "false",
    );
    expect(screen.getByTestId("route-map")).toHaveAttribute(
      "data-max-zoom",
      "17",
    );
    expect(screen.getByTestId("route-map")).toHaveAttribute(
      "data-padding",
      JSON.stringify({ top: 32, bottom: 32, left: 64, right: 64 }),
    );
    expect(screen.getByTestId("route-map")).toHaveAttribute(
      "data-class-name",
      expect.stringContaining("h-[clamp(220px,22vw,310px)]"),
    );

    fireEvent.click(screen.getByRole("button", { name: "locked" }));

    expect(screen.getByTestId("route-map")).toHaveAttribute(
      "data-interactive",
      "true",
    );
    expect(screen.getByRole("button", { name: "unlocked" })).toBeVisible();
  });

  it("falls back to MapThumbnail and hides the lock toggle when WebGL2 is unavailable and a thumbnail exists", () => {
    layerState.value = {
      data: { maps: [{ polyline: "route" }] },
      isLoading: false,
    };
    activityState.value = {
      data: {
        mapThumbnailUrl: "https://example.test/thumb-light.png",
        mapThumbnailDarkUrl: "https://example.test/thumb-dark.png",
      },
    };
    mapMockState.unavailable = true;

    render(<ActivityMap />);

    expect(screen.getByTestId("activity-map-thumbnail")).toHaveAttribute(
      "data-light-url",
      "https://example.test/thumb-light.png",
    );
    expect(screen.queryByRole("button", { name: "locked" })).toBeNull();
    expect(screen.queryByRole("button", { name: "unlocked" })).toBeNull();
  });

  it("renders a localized WebGL unavailable card and hides the lock toggle when no thumbnail exists", () => {
    layerState.value = {
      data: { maps: [{ polyline: "route" }] },
      isLoading: false,
    };
    mapMockState.unavailable = true;

    render(<ActivityMap />);

    expect(screen.getByTestId("map-webgl-unavailable-card")).toBeVisible();
    expect(screen.getByText("webglUnavailableTitle")).toBeVisible();
    expect(screen.getByText("webglUnavailableDescription")).toBeVisible();
    expect(screen.queryByRole("button", { name: "locked" })).toBeNull();
  });

  it("isolates unexpected map render errors inside its local ErrorBoundary without crashing the detail page", () => {
    layerState.value = {
      data: { maps: [{ polyline: "route" }] },
      isLoading: false,
    };
    activityState.value = {
      data: { mapThumbnailUrl: "https://example.test/thumb-light.png" },
    };
    mapMockState.shouldThrow = true;
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    try {
      render(
        <div>
          <div data-testid="activity-metrics">Metrics still visible</div>
          <ActivityMap />
        </div>,
      );

      expect(screen.getByTestId("activity-metrics")).toBeVisible();
      expect(screen.getByTestId("activity-map-thumbnail")).toBeVisible();
      expect(screen.queryByRole("button", { name: "locked" })).toBeNull();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });
});
