import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MobileActivityMapHero } from "./MobileActivityMapHero";

const layerState = vi.hoisted(() => ({
  value: {
    data: undefined as undefined | { center: [number, number]; maps: Array<{ polyline: string }> },
    isLoading: false,
  },
}));
const useActivityLayerMock = vi.hoisted(() => vi.fn());

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

const mapBehavior = vi.hoisted(() => ({
  unavailable: false,
}));

vi.mock("next/dynamic", () => ({
  default: () =>
    function MockMap({
      containerId,
      onRouteReady,
      onMapUnavailable,
    }: {
      containerId: string;
      onRouteReady: () => void;
      onMapUnavailable?: () => void;
    }) {
      React.useEffect(() => {
        if (mapBehavior.unavailable) {
          onMapUnavailable?.();
        }
      }, [onMapUnavailable]);
      return (
        <div onClick={onRouteReady} data-testid="pc-route-map" data-container-id={containerId} />
      );
    },
}));

vi.mock("@/api/useActivityLayer", () => ({
  useActivityLayer: (...args: unknown[]) => {
    useActivityLayerMock(...args);
    return layerState.value;
  },
}));

vi.mock("@/components/activities/map-thumbnail", () => ({
  MapThumbnail: () => <div data-testid="map-thumbnail" />,
}));

const activity = {
  id: 1,
  hashId: "run-one",
  activityName: "Evening Run",
  sportType: "RUN",
};

describe("MobileActivityMapHero", () => {
  beforeEach(() => {
    layerState.value = { data: undefined, isLoading: false };
    mapBehavior.unavailable = false;
    useActivityLayerMock.mockClear();
  });

  it("disables route loading and ignores thumbnails for unsupported sports", () => {
    render(
      <MobileActivityMapHero
        activity={{ ...activity, mapThumbnailUrl: "https://example.test/map" }}
        activityId="other-one"
        metadata={{ date: "Jul 18", source: "Source · Garmin" }}
        sportLabel="Other"
        showMap={false}
        title="Generic workout"
      />,
    );

    expect(useActivityLayerMock).toHaveBeenCalledWith("other-one", false);
    expect(screen.getByTestId("mobile-activity-map-hero")).toHaveClass("h-[180px]");
    expect(screen.queryByTestId("map-thumbnail")).not.toBeInTheDocument();
  });

  it("uses the compact mobile hero when no route visual exists", () => {
    render(
      <MobileActivityMapHero
        activity={activity}
        activityId="run-one"
        metadata={{ date: "Jul 18", source: "Source · Garmin" }}
        sportLabel="Run"
        title="Evening Run"
      />,
    );

    expect(screen.getByTestId("mobile-activity-map-hero")).toHaveClass("h-[180px]");
    expect(screen.queryByTestId("pc-route-map")).not.toBeInTheDocument();
  });

  it("keeps the thumbnail until the route frame and resets on a different activity", () => {
    const hero = (id: string) => (
      <MobileActivityMapHero
        activity={{ ...activity, mapThumbnailUrl: "https://example.test/map" }}
        activityId={id}
        metadata={{ date: "Jul 18", source: "Garmin" }}
        sportLabel="Run"
        title="Run"
      />
    );
    layerState.value.isLoading = true;
    const { rerender } = render(hero("one"));
    expect(screen.getByTestId("map-thumbnail")).toBeVisible();
    layerState.value = { data: { center: [1, 2], maps: [{ polyline: "abc" }] }, isLoading: false };
    rerender(hero("one"));
    expect(screen.getByTestId("map-thumbnail")).toBeVisible();
    fireEvent.click(screen.getByTestId("pc-route-map"));
    expect(screen.queryByTestId("map-thumbnail")).toBeNull();
    rerender(hero("two"));
    expect(screen.getByTestId("map-thumbnail")).toBeVisible();
  });

  it("distinguishes a pending layer, an empty result and a failed request", () => {
    const hero = () => (
      <MobileActivityMapHero
        activity={activity}
        activityId="one"
        metadata={{ date: "Jul 18", source: "Garmin" }}
        sportLabel="Run"
        title="Run"
      />
    );
    layerState.value.isLoading = true;
    const { rerender } = render(hero());
    const section = screen.getByTestId("mobile-activity-map-hero");
    expect(section).toHaveAttribute("data-map-state", "loading");
    expect(section.querySelector('[data-slot="skeleton"]')).toBeVisible();
    layerState.value.isLoading = false;
    rerender(hero());
    expect(section).toHaveAttribute("data-map-state", "empty");
    expect(screen.getByText("map · noData")).toBeVisible();
    const refetch = vi.fn();
    Object.assign(layerState.value, { isError: true, refetch });
    rerender(hero());
    fireEvent.click(screen.getByRole("button", { name: /retry/ }));
    expect(refetch).toHaveBeenCalled();
  });

  it("offers a compact retry if the renderer never paints and can recover", () => {
    vi.useFakeTimers();
    try {
      layerState.value = {
        data: { center: [1, 2], maps: [{ polyline: "abc" }] },
        isLoading: false,
      };
      render(
        <MobileActivityMapHero
          activity={activity}
          activityId="run-one"
          metadata={{ date: "Jul 18", source: "Garmin" }}
          sportLabel="Run"
          title="Run"
        />,
      );
      const section = screen.getByTestId("mobile-activity-map-hero");
      act(() => { vi.advanceTimersByTime(15_000); });
      expect(section).toHaveClass("h-[180px]");
      fireEvent.click(screen.getByRole("button", { name: /retry/ }));
      fireEvent.click(screen.getByTestId("pc-route-map"));
      expect(section).toHaveAttribute("data-map-state", "ready");
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders the reusable PC route map in the tall mobile hero", () => {
    layerState.value = {
      data: {
        center: [-122.02, 37.32],
        maps: [{ polyline: "route" }],
      },
      isLoading: false,
    };

    render(
      <MobileActivityMapHero
        activity={activity}
        activityId="run-one"
        metadata={{ date: "Jul 18", source: "Source · Garmin" }}
        sportLabel="Run"
        title="Evening Run"
      />,
    );

    expect(screen.getByTestId("mobile-activity-map-hero")).toHaveClass(
      "h-[clamp(360px,44dvh,410px)]",
    );
    expect(screen.getByText("Source · Garmin")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Evening Run" })).toBeVisible();
    expect(screen.getByTestId("pc-route-map")).toHaveAttribute(
      "data-container-id",
      expect.stringMatching(/^calendar-/),
    );
  });

  it("silently stays on the static MapThumbnail without retry UI when WebGL2 is unavailable", () => {
    vi.useFakeTimers();
    try {
      mapBehavior.unavailable = true;
      layerState.value = {
        data: { center: [1, 2], maps: [{ polyline: "abc" }] },
        isLoading: false,
      };

      render(
        <MobileActivityMapHero
          activity={{ ...activity, mapThumbnailUrl: "https://example.test/map" }}
          activityId="run-one"
          metadata={{ date: "Jul 18", source: "Garmin" }}
          sportLabel="Run"
          title="Evening Run"
        />,
      );

      const section = screen.getByTestId("mobile-activity-map-hero");
      expect(section).toHaveAttribute("data-map-state", "unavailable");
      expect(screen.getByTestId("map-thumbnail")).toBeVisible();
      expect(screen.queryByTestId("pc-route-map")).toBeNull();
      expect(screen.queryByRole("button", { name: /retry/ })).toBeNull();
      expect(screen.queryByText(/loadFailed/)).toBeNull();

      // Advance past the 15s timeout: must never flip to error/retry.
      act(() => {
        vi.advanceTimersByTime(20_000);
      });
      expect(section).toHaveAttribute("data-map-state", "unavailable");
      expect(screen.getByTestId("map-thumbnail")).toBeVisible();
      expect(screen.queryByRole("button", { name: /retry/ })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

it("keeps an embedded activity header concise when no route exists", () => {
  layerState.value = { data: undefined, isLoading: false };
  render(
    <MobileActivityMapHero
      activity={activity}
      activityId="run-one"
      metadata={{ date: "Jul 18", source: "Source · Garmin" }}
      sportLabel="Run"
      title="Evening Run"
      compact
    />,
  );
  expect(screen.getByRole("heading", { name: "Evening Run" })).toBeVisible();
  expect(screen.getByTestId("mobile-activity-map-hero")).toHaveClass("h-[156px]", "bg-transparent");
  expect(screen.getByText("Source · Garmin")).toBeVisible();
  expect(screen.getByText("Jul 18")).toBeVisible();
});
