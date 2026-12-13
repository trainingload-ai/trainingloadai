import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  miniMapRendered: vi.fn(),
}));

vi.mock("next/dynamic", () => ({
  default: () => {
    const MockMiniMap = () => {
      mocks.miniMapRendered();
      return <div data-testid="mock-activities-minimap">Loaded Map</div>;
    };
    return MockMiniMap;
  },
}));

import { DeferredActivitiesMiniMap } from "./DeferredActivitiesMiniMap";

describe("DeferredActivitiesMiniMap", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("renders a zero-WebGL static preview and never auto-mounts Mapbox GL on mount or idle timers", () => {
    const { container } = render(
      <DeferredActivitiesMiniMap
        ready
        title="活动地图"
        actionLabel="打开活动地图"
        routeSummary="当前视图 10 次活动"
      />,
    );

    // Preserves fixed slot height for zero CLS.
    const slot = container.firstElementChild;
    expect(slot?.className).toContain("h-[200px]");
    expect(slot?.className).toContain("pc:h-[144px]");

    expect(screen.getByTestId("activities-minimap-placeholder")).toBeTruthy();
    expect(screen.getByText("当前视图 10 次活动")).toBeTruthy();
    expect(screen.queryByTestId("mock-activities-minimap")).toBeNull();
    expect(mocks.miniMapRendered).not.toHaveBeenCalled();

    // Advancing well past the old 300ms idle auto-mount window must NOT load Mapbox GL.
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(screen.queryByTestId("mock-activities-minimap")).toBeNull();
    expect(mocks.miniMapRendered).not.toHaveBeenCalled();
  });

  it("mounts the interactive mini-map only on explicit user click once ready", () => {
    const { rerender } = render(
      <DeferredActivitiesMiniMap ready={false} actionLabel="打开活动地图" />,
    );

    const activateButton = screen.getByTestId("activities-minimap-activate");
    expect(activateButton).toBeDisabled();
    fireEvent.click(activateButton);
    expect(screen.queryByTestId("mock-activities-minimap")).toBeNull();
    expect(mocks.miniMapRendered).not.toHaveBeenCalled();

    rerender(<DeferredActivitiesMiniMap ready actionLabel="打开活动地图" />);
    expect(activateButton).not.toBeDisabled();

    fireEvent.click(activateButton);
    expect(screen.getByTestId("mock-activities-minimap")).toBeTruthy();
    expect(mocks.miniMapRendered).toHaveBeenCalledTimes(1);
  });
});
