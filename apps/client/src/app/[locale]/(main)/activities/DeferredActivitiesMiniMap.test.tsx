import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  miniMapRendered: vi.fn(),
  shouldThrow: false,
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("next/dynamic", () => ({
  default: () => {
    const MockMiniMap = () => {
      mocks.miniMapRendered();
      if (mocks.shouldThrow) {
        throw new Error("Failed to initialize WebGL.");
      }
      return <div data-testid="mock-activities-minimap">Loaded Map</div>;
    };
    return MockMiniMap;
  },
}));

import {
  ACTIVITIES_MINIMAP_IDLE_DELAY_MS,
  ACTIVITIES_MINIMAP_IDLE_FALLBACK_MS,
  ACTIVITIES_MINIMAP_IDLE_TIMEOUT_MS,
  DeferredActivitiesMiniMap,
} from "./DeferredActivitiesMiniMap";

type ObserverInstance = {
  callback: IntersectionObserverCallback;
  observe: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  unobserve: ReturnType<typeof vi.fn>;
  trigger: (isIntersecting: boolean) => void;
};

function installMockIntersectionObserver() {
  const instances: ObserverInstance[] = [];

  class MockIntersectionObserver implements IntersectionObserver {
    readonly root: Element | Document | null = null;
    readonly rootMargin: string;
    readonly thresholds: ReadonlyArray<number> = [0];
    private readonly record: ObserverInstance;

    constructor(
      callback: IntersectionObserverCallback,
      options?: IntersectionObserverInit,
    ) {
      this.rootMargin = options?.rootMargin ?? "0px";
      const observe = vi.fn();
      const disconnect = vi.fn();
      const unobserve = vi.fn();
      this.record = {
        callback,
        observe,
        disconnect,
        unobserve,
        trigger: (isIntersecting: boolean) => {
          callback(
            [{ isIntersecting } as IntersectionObserverEntry],
            this,
          );
        },
      };
      instances.push(this.record);
    }

    observe(target: Element) {
      this.record.observe(target);
    }

    disconnect() {
      this.record.disconnect();
    }

    unobserve(target: Element) {
      this.record.unobserve(target);
    }

    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }

  vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
  return instances;
}

describe("DeferredActivitiesMiniMap", () => {
  const originalRequestIdleCallback = (
    window as Window & { requestIdleCallback?: unknown }
  ).requestIdleCallback;
  const originalCancelIdleCallback = (
    window as Window & { cancelIdleCallback?: unknown }
  ).cancelIdleCallback;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.shouldThrow = false;
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    if (originalRequestIdleCallback === undefined) {
      Reflect.deleteProperty(window, "requestIdleCallback");
    } else {
      Object.defineProperty(window, "requestIdleCallback", {
        configurable: true,
        writable: true,
        value: originalRequestIdleCallback,
      });
    }
    if (originalCancelIdleCallback === undefined) {
      Reflect.deleteProperty(window, "cancelIdleCallback");
    } else {
      Object.defineProperty(window, "cancelIdleCallback", {
        configurable: true,
        writable: true,
        value: originalCancelIdleCallback,
      });
    }
    vi.useRealTimers();
  });

  it("renders a clean borderless skeleton without SVG or activation button and auto-mounts after viewport intersection + delay + idle callback", () => {
    const observers = installMockIntersectionObserver();
    let idleCallback: IdleRequestCallback | null = null;
    const requestIdleCallback = vi.fn(
      (cb: IdleRequestCallback, _options?: IdleRequestOptions) => {
        idleCallback = cb;
        return 42;
      },
    );
    const cancelIdleCallback = vi.fn();
    Object.defineProperty(window, "requestIdleCallback", {
      configurable: true,
      writable: true,
      value: requestIdleCallback,
    });
    Object.defineProperty(window, "cancelIdleCallback", {
      configurable: true,
      writable: true,
      value: cancelIdleCallback,
    });

    const { container } = render(
      <DeferredActivitiesMiniMap ready title="活动地图" />,
    );

    const slot = screen.getByTestId("activities-minimap-slot");
    expect(slot.className).toContain("h-[200px]");
    expect(slot.className).toContain("pc:h-[144px]");
    expect(screen.getByTestId("activities-minimap-placeholder")).toBeTruthy();
    expect(container.querySelector("svg")).toBeNull();
    expect(screen.queryByTestId("activities-minimap-activate")).toBeNull();
    expect(screen.queryByTestId("mock-activities-minimap")).toBeNull();
    expect(mocks.miniMapRendered).not.toHaveBeenCalled();

    // Does not schedule idle work while offscreen.
    expect(observers).toHaveLength(1);
    act(() => {
      observers[0].trigger(false);
      vi.advanceTimersByTime(ACTIVITIES_MINIMAP_IDLE_DELAY_MS + 1_000);
    });
    expect(requestIdleCallback).not.toHaveBeenCalled();
    expect(mocks.miniMapRendered).not.toHaveBeenCalled();

    // Enters viewport: disconnects observer and waits for the 1000ms settle delay.
    act(() => {
      observers[0].trigger(true);
    });
    expect(observers[0].disconnect).toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(ACTIVITIES_MINIMAP_IDLE_DELAY_MS - 1);
    });
    expect(requestIdleCallback).not.toHaveBeenCalled();
    expect(mocks.miniMapRendered).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(requestIdleCallback).toHaveBeenCalledTimes(1);
    expect(requestIdleCallback).toHaveBeenCalledWith(expect.any(Function), {
      timeout: ACTIVITIES_MINIMAP_IDLE_TIMEOUT_MS,
    });
    expect(mocks.miniMapRendered).not.toHaveBeenCalled();

    // Idle callback runs -> mounts real ActivitiesMiniMap.
    act(() => {
      idleCallback?.({
        didTimeout: false,
        timeRemaining: () => 16,
      });
    });
    expect(screen.getByTestId("mock-activities-minimap")).toBeTruthy();
    expect(mocks.miniMapRendered).toHaveBeenCalledTimes(1);
  });

  it("falls back to setTimeout when requestIdleCallback is unavailable", () => {
    const observers = installMockIntersectionObserver();
    Reflect.deleteProperty(window, "requestIdleCallback");

    render(<DeferredActivitiesMiniMap ready title="活动地图" />);

    act(() => {
      observers[0].trigger(true);
    });
    act(() => {
      vi.advanceTimersByTime(ACTIVITIES_MINIMAP_IDLE_DELAY_MS);
    });
    expect(mocks.miniMapRendered).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(ACTIVITIES_MINIMAP_IDLE_FALLBACK_MS);
    });
    expect(screen.getByTestId("mock-activities-minimap")).toBeTruthy();
    expect(mocks.miniMapRendered).toHaveBeenCalledTimes(1);
  });

  it("activates immediately on pointer enter, click, or focus before the idle window", () => {
    installMockIntersectionObserver();

    // 1. Pointer enter activates immediately.
    render(<DeferredActivitiesMiniMap ready title="活动地图" />);
    fireEvent.pointerEnter(screen.getByTestId("activities-minimap-slot"));
    expect(screen.getByTestId("mock-activities-minimap")).toBeTruthy();
    expect(mocks.miniMapRendered).toHaveBeenCalledTimes(1);

    cleanup();
    vi.clearAllMocks();

    // 2. Click activates immediately only once ready.
    const { rerender } = render(
      <DeferredActivitiesMiniMap ready={false} title="活动地图" />,
    );
    fireEvent.click(screen.getByTestId("activities-minimap-slot"));
    expect(mocks.miniMapRendered).not.toHaveBeenCalled();

    rerender(<DeferredActivitiesMiniMap ready title="活动地图" />);
    fireEvent.click(screen.getByTestId("activities-minimap-slot"));
    expect(screen.getByTestId("mock-activities-minimap")).toBeTruthy();
    expect(mocks.miniMapRendered).toHaveBeenCalledTimes(1);

    cleanup();
    vi.clearAllMocks();

    // 3. Keyboard focus activates immediately.
    render(<DeferredActivitiesMiniMap ready title="活动地图" />);
    fireEvent.focus(screen.getByTestId("activities-minimap-slot"));
    expect(screen.getByTestId("mock-activities-minimap")).toBeTruthy();
    expect(mocks.miniMapRendered).toHaveBeenCalledTimes(1);
  });

  it("cleans up observer, timers, and pending idle callback on unmount", () => {
    const observers = installMockIntersectionObserver();
    const requestIdleCallback = vi.fn(() => 99);
    const cancelIdleCallback = vi.fn();
    Object.defineProperty(window, "requestIdleCallback", {
      configurable: true,
      writable: true,
      value: requestIdleCallback,
    });
    Object.defineProperty(window, "cancelIdleCallback", {
      configurable: true,
      writable: true,
      value: cancelIdleCallback,
    });

    // Case A: unmount before intersection disconnects observer.
    const first = render(<DeferredActivitiesMiniMap ready title="活动地图" />);
    first.unmount();
    expect(observers[0].disconnect).toHaveBeenCalledTimes(1);

    // Case B: unmount during the 1000ms settle delay cancels the delay timer.
    const second = render(<DeferredActivitiesMiniMap ready title="活动地图" />);
    act(() => {
      observers[1].trigger(true);
    });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    second.unmount();
    act(() => {
      vi.advanceTimersByTime(ACTIVITIES_MINIMAP_IDLE_DELAY_MS + 1_000);
    });
    expect(requestIdleCallback).not.toHaveBeenCalled();

    // Case C: unmount while idle callback is pending calls cancelIdleCallback.
    const third = render(<DeferredActivitiesMiniMap ready title="活动地图" />);
    act(() => {
      observers[2].trigger(true);
    });
    act(() => {
      vi.advanceTimersByTime(ACTIVITIES_MINIMAP_IDLE_DELAY_MS);
    });
    expect(requestIdleCallback).toHaveBeenCalledTimes(1);
    third.unmount();
    expect(cancelIdleCallback).toHaveBeenCalledWith(99);
    expect(mocks.miniMapRendered).not.toHaveBeenCalled();

    // Case D: unmount during setTimeout fallback cancels the fallback timer.
    Reflect.deleteProperty(window, "requestIdleCallback");
    const fourth = render(<DeferredActivitiesMiniMap ready title="活动地图" />);
    act(() => {
      observers[3].trigger(true);
    });
    act(() => {
      vi.advanceTimersByTime(ACTIVITIES_MINIMAP_IDLE_DELAY_MS);
    });
    fourth.unmount();
    act(() => {
      vi.advanceTimersByTime(ACTIVITIES_MINIMAP_IDLE_FALLBACK_MS + 500);
    });
    expect(mocks.miniMapRendered).not.toHaveBeenCalled();
  });

  it("isolates unexpected mini-map throws inside its local ErrorBoundary without crashing the page", () => {
    installMockIntersectionObserver();
    mocks.shouldThrow = true;
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    try {
      render(
        <div>
          <div data-testid="sibling-activity-feed">Activities Feed</div>
          <DeferredActivitiesMiniMap ready title="活动地图" />
        </div>,
      );

      fireEvent.click(screen.getByTestId("activities-minimap-slot"));

      expect(screen.getByTestId("sibling-activity-feed")).toBeVisible();
      expect(screen.getByTestId("map-webgl-unavailable-mini")).toBeVisible();
      expect(screen.getByText("webglUnavailableTitle")).toBeVisible();
      expect(screen.getByText("webglUnavailableDescription")).toBeVisible();
      expect(screen.queryByRole("button")).toBeNull();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });
});
