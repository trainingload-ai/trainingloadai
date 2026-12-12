import { act, cleanup, render, screen } from "@testing-library/react";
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
  const originalIntersectionObserver = globalThis.IntersectionObserver;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    globalThis.IntersectionObserver = originalIntersectionObserver;
  });

  it("defers loading the mini-map until visible and idle while preserving fixed slot dimensions", () => {
    let intersectCallback: IntersectionObserverCallback | null = null;
    const disconnect = vi.fn();
    class MockIntersectionObserver {
      constructor(cb: IntersectionObserverCallback) {
        intersectCallback = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {
        disconnect();
      }
    }
    globalThis.IntersectionObserver =
      MockIntersectionObserver as unknown as typeof IntersectionObserver;

    const { rerender } = render(<DeferredActivitiesMiniMap ready={false} />);

    // Fixed-height placeholder prevents CLS and does not mount map yet.
    expect(screen.getByTestId("activities-minimap-placeholder")).toBeTruthy();
    expect(screen.queryByTestId("mock-activities-minimap")).toBeNull();
    expect(mocks.miniMapRendered).not.toHaveBeenCalled();

    // Even after container intersects, stay deferred until main list is ready.
    act(() => {
      intersectCallback?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
      vi.advanceTimersByTime(500);
    });
    expect(disconnect).toHaveBeenCalled();
    expect(screen.queryByTestId("mock-activities-minimap")).toBeNull();

    // Once ready, mount after idle/defer tick.
    rerender(<DeferredActivitiesMiniMap ready />);
    expect(screen.queryByTestId("mock-activities-minimap")).toBeNull();

    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(screen.getByTestId("mock-activities-minimap")).toBeTruthy();
    expect(mocks.miniMapRendered).toHaveBeenCalledTimes(1);
  });
});
