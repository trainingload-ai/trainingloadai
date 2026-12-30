import { act, renderHook } from "@testing-library/react";
import { encode } from "@mapbox/polyline";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMapInitialization } from "./useMapInitialization";
import type { RuntimeMapConfiguration } from "@/api/runtime-capabilities";

type SourceDouble = { data: unknown; setData: ReturnType<typeof vi.fn> };

type MapDouble = {
  sources: Map<string, SourceDouble>;
  layers: Map<string, unknown>;
  handlers: Map<string, Set<(...args: unknown[]) => void>>;
  ready: boolean;
  removed: boolean;
  fitBounds: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  resize: ReturnType<typeof vi.fn>;
  setStyle: ReturnType<typeof vi.fn>;
  addControl: ReturnType<typeof vi.fn>;
  triggerRepaint: ReturnType<typeof vi.fn>;
  fire: (event: string) => void;
};

const state = vi.hoisted(() => ({
  maps: [] as MapDouble[],
  ready: false,
  canInitialize: true,
  webglSupported: true,
  throwOnConstruct: null as Error | null,
  fireContextLostOnRemove: false,
  markMapWebGLUnavailable: vi.fn(),
  resizeCallbacks: [] as Array<() => void>,
  config: {
    provider: "mapbox",
    styleUrl: null,
    tileUrl: null,
    attribution: null,
    maxZoom: 18,
    publicToken: "pk.test-token",
    tilePolicy: { browserOnly: true, bulkDownloadAllowed: false },
  } as RuntimeMapConfiguration,
}));

vi.mock("@/lib/map/webgl-support", () => ({
  isMapWebGLSupported: () => state.webglSupported,
  markMapWebGLUnavailable: () => {
    state.webglSupported = false;
    state.markMapWebGLUnavailable();
  },
}));

vi.mock("@/api/runtime-capabilities", () => ({
  // Return a fresh object per render to ensure primitive memoization avoids
  // tearing down the map on unrelated re-renders.
  useRuntimeMapConfiguration: () => ({
    config: { ...state.config },
    isLoading: false,
  }),
}));

vi.mock("@deployment/map-engine", () => {
  class MockMap {
    sources = new globalThis.Map<string, SourceDouble>();
    layers = new globalThis.Map<string, unknown>();
    handlers = new globalThis.Map<string, Set<(...args: unknown[]) => void>>();
    ready = state.ready;
    removed = false;
    fitBounds = vi.fn();
    resize = vi.fn();
    addControl = vi.fn();
    setStyle = vi.fn();
    triggerRepaint = vi.fn();
    setLayoutProperty = vi.fn();
    setPaintProperty = vi.fn();
    setFeatureState = vi.fn();
    remove = vi.fn(() => {
      if (this.removed) {
        throw new Error("Map removed twice");
      }
      this.removed = true;
      if (state.fireContextLostOnRemove) {
        this.fire("webglcontextlost");
      }
    });

    constructor() {
      if (state.throwOnConstruct) {
        throw state.throwOnConstruct;
      }
      state.maps.push(this as unknown as MapDouble);
    }

    isStyleLoaded() {
      return this.ready;
    }

    getStyle() {
      return { layers: [] };
    }

    getCanvas() {
      return { style: { cursor: "" } };
    }

    on(event: string, handlerOrLayer: unknown, maybeHandler?: unknown) {
      const handler = (
        typeof handlerOrLayer === "function" ? handlerOrLayer : maybeHandler
      ) as ((...args: unknown[]) => void) | undefined;
      if (!handler) return;
      const set = this.handlers.get(event) ?? new Set();
      set.add(handler);
      this.handlers.set(event, set);
    }

    off(event: string, handlerOrLayer: unknown, maybeHandler?: unknown) {
      const handler = (
        typeof handlerOrLayer === "function" ? handlerOrLayer : maybeHandler
      ) as ((...args: unknown[]) => void) | undefined;
      if (!handler) return;
      this.handlers.get(event)?.delete(handler);
    }

    once(event: string, handler: (...args: unknown[]) => void) {
      const wrapper = (...args: unknown[]) => {
        this.off(event, wrapper);
        handler(...args);
      };
      // Store reference so off(event, handler) can remove the pending once listener.
      (wrapper as unknown as { __orig?: unknown }).__orig = handler;
      this.on(event, wrapper);
    }

    fire(event: string) {
      if (event === "style.load" || event === "load") {
        this.ready = true;
      }
      for (const handler of [...(this.handlers.get(event) ?? [])]) {
        handler();
      }
    }

    addSource(id: string, input: { data: unknown }) {
      const source: SourceDouble = {
        data: input.data,
        setData: vi.fn((next) => {
          source.data = next;
        }),
      };
      this.sources.set(id, source);
    }

    getSource(id: string) {
      return this.sources.get(id);
    }

    addLayer(layer: { id: string }) {
      this.layers.set(layer.id, layer);
    }

    getLayer(id: string) {
      return this.layers.get(id);
    }
  }

  // Allow off(event, originalHandler) to detach once(event, originalHandler) listeners,
  // matching Mapbox GL / MapLibre GL Evented#off behavior.
  const originalOff = MockMap.prototype.off;
  MockMap.prototype.off = function (
    event: string,
    handlerOrLayer: unknown,
    maybeHandler?: unknown,
  ) {
    originalOff.call(this, event, handlerOrLayer, maybeHandler);
    const target =
      typeof handlerOrLayer === "function" ? handlerOrLayer : maybeHandler;
    const set = this.handlers.get(event);
    if (!set || !target) return;
    for (const fn of [...set]) {
      if ((fn as unknown as { __orig?: unknown }).__orig === target) {
        set.delete(fn);
      }
    }
  };

  return {
    Map: MockMap,
    ScaleControl: class {},
    canInitializeMapEngine: vi.fn(() => state.canInitialize),
    configureMapEngine: vi.fn(),
    getMapAttributionOptions: () => ({}),
  };
});

const samplePolyline = encode([
  [30, 120],
  [30.01, 120.01],
]);

const sampleLayer = {
  maps: [{ hashId: "act-1", polyline: samplePolyline }],
  bounds: [
    [30, 120],
    [30.01, 120.01],
  ] as [[number, number], [number, number]],
};

describe("useMapInitialization lifecycle & teardown safety (Item 259)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    state.maps = [];
    state.ready = false;
    state.canInitialize = true;
    state.webglSupported = true;
    state.throwOnConstruct = null;
    state.fireContextLostOnRemove = false;
    state.markMapWebGLUnavailable.mockReset();
    state.resizeCallbacks = [];
    state.config = {
      provider: "mapbox",
      styleUrl: null,
      tileUrl: null,
      attribution: null,
      maxZoom: 18,
      publicToken: "pk.test-token",
      tilePolicy: { browserOnly: true, bulkDownloadAllowed: false },
    };

    const container = document.createElement("div");
    container.id = "mini-map-container";
    document.body.appendChild(container);

    vi.stubGlobal(
      "ResizeObserver",
      class {
        private cb: () => void;
        constructor(cb: () => void) {
          this.cb = cb;
          state.resizeCallbacks.push(cb);
        }
        observe() {}
        disconnect() {}
      },
    );
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("detaches listeners, cancels style fallback timer, and ignores late events after unmount before load", () => {
    const { unmount } = renderHook(
      ({ activitiesLayer }) =>
        useMapInitialization({
          theme: "light",
          containerId: "mini-map-container",
          activitiesLayer,
          mode: "mini",
        }),
      { initialProps: { activitiesLayer: sampleLayer } },
    );

    expect(state.maps).toHaveLength(1);
    const map = state.maps[0]!;
    expect(map.handlers.get("load")?.size ?? 0).toBeGreaterThan(0);
    expect(map.handlers.get("style.load")?.size ?? 0).toBe(1);

    // Leave /activities before style/tiles finish loading.
    unmount();

    expect(map.remove).toHaveBeenCalledTimes(1);
    expect(map.handlers.get("style.load")?.size ?? 0).toBe(0);
    expect(map.handlers.get("load")?.size ?? 0).toBe(0);
    expect(map.handlers.get("styledata")?.size ?? 0).toBe(0);

    // Advance past the 8s fallback timer and fire late events: 0 errors, no calls on removed map.
    act(() => {
      vi.advanceTimersByTime(10_000);
      map.fire("style.load");
      map.fire("load");
      map.fire("styledata");
    });

    expect(map.setStyle).not.toHaveBeenCalled();
    expect(map.sources.size).toBe(0);
    expect(map.resize).not.toHaveBeenCalled();
  });

  it("does not recreate the map when rerendered with an equivalent mapConfig snapshot", () => {
    const { rerender, unmount } = renderHook(
      ({ activitiesLayer }) =>
        useMapInitialization({
          theme: "light",
          containerId: "mini-map-container",
          activitiesLayer,
          mode: "mini",
        }),
      { initialProps: { activitiesLayer: undefined as typeof sampleLayer | undefined } },
    );

    expect(state.maps).toHaveLength(1);
    const map = state.maps[0]!;

    // Rerender when activitiesLayer resolves (with a fresh config object identity).
    rerender({ activitiesLayer: sampleLayer });

    expect(state.maps).toHaveLength(1);
    expect(map.remove).not.toHaveBeenCalled();

    // Load completes and resize fires; then unmount cleans up cleanly.
    act(() => {
      map.fire("style.load");
      map.fire("load");
    });
    expect(map.sources.has("activities-source")).toBe(true);

    unmount();
    expect(map.remove).toHaveBeenCalledTimes(1);

    // Late ResizeObserver callback after unmount must be a safe no-op.
    act(() => {
      for (const cb of state.resizeCallbacks) cb();
    });
    expect(map.resize).not.toHaveBeenCalled();
  });

  it("skips instantiating the map engine when credentials are unavailable", () => {
    state.canInitialize = false;
    state.config = {
      provider: "none",
      styleUrl: null,
      tileUrl: null,
      attribution: null,
      maxZoom: 18,
      publicToken: null,
      tilePolicy: { browserOnly: false, bulkDownloadAllowed: false },
    };

    const { unmount } = renderHook(() =>
      useMapInitialization({
        theme: "light",
        containerId: "mini-map-container",
        activitiesLayer: sampleLayer,
        mode: "mini",
      }),
    );

    expect(state.maps).toHaveLength(0);
    unmount();
  });

  it("short-circuits without instantiating the map engine when WebGL2 is unavailable", () => {
    state.webglSupported = false;

    const { result, unmount } = renderHook(() =>
      useMapInitialization({
        theme: "light",
        containerId: "mini-map-container",
        activitiesLayer: sampleLayer,
        mode: "mini",
      }),
    );

    expect(state.maps).toHaveLength(0);
    expect(result.current.isMapUnavailable).toBe(true);
    unmount();
  });

  it("catches synchronous Map constructor failures, marks WebGL unavailable, and does not throw", () => {
    state.throwOnConstruct = new Error("Failed to initialize WebGL.");

    const { result, unmount } = renderHook(() =>
      useMapInitialization({
        theme: "light",
        containerId: "mini-map-container",
        activitiesLayer: sampleLayer,
        mode: "mini",
      }),
    );

    expect(state.maps).toHaveLength(0);
    expect(state.markMapWebGLUnavailable).toHaveBeenCalledTimes(1);
    expect(result.current.isMapUnavailable).toBe(true);
    unmount();
  });

  it("does not mark WebGL unavailable when map.remove triggers webglcontextlost during normal unmount", () => {
    state.fireContextLostOnRemove = true;

    const { result, unmount } = renderHook(() =>
      useMapInitialization({
        theme: "light",
        containerId: "mini-map-container",
        activitiesLayer: sampleLayer,
        mode: "mini",
      }),
    );

    expect(state.maps).toHaveLength(1);
    expect(result.current.isMapUnavailable).toBe(false);

    unmount();

    expect(state.maps[0]!.remove).toHaveBeenCalledTimes(1);
    expect(state.markMapWebGLUnavailable).not.toHaveBeenCalled();
    expect(state.webglSupported).toBe(true);
  });

  it("marks WebGL unavailable when an active map emits webglcontextlost while mounted", () => {
    const { result, unmount } = renderHook(() =>
      useMapInitialization({
        theme: "light",
        containerId: "mini-map-container",
        activitiesLayer: sampleLayer,
        mode: "mini",
      }),
    );

    expect(state.maps).toHaveLength(1);
    act(() => {
      state.maps[0]!.fire("webglcontextlost");
    });

    expect(state.markMapWebGLUnavailable).toHaveBeenCalledTimes(1);
    expect(result.current.isMapUnavailable).toBe(true);
    unmount();
  });
});
