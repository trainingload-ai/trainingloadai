import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetMapWebGLSupportCacheForTest,
  isMapWebGLSupported,
  markMapWebGLUnavailable,
} from "./webgl-support";

type MockGLOptions = {
  compileStatus?: boolean;
  shaderCreated?: boolean;
  contextLost?: boolean;
  loseContext?: ReturnType<typeof vi.fn>;
};

function createMockWebGL2Context({
  compileStatus = true,
  shaderCreated = true,
  contextLost = false,
  loseContext = vi.fn(),
}: MockGLOptions = {}) {
  const shader = shaderCreated ? ({ id: "vertex-shader" } as unknown as WebGLShader) : null;
  const gl = {
    VERTEX_SHADER: 0x8b31,
    COMPILE_STATUS: 0x8b81,
    isContextLost: vi.fn(() => contextLost),
    createShader: vi.fn(() => shader),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: vi.fn(() => compileStatus),
    deleteShader: vi.fn(),
    getExtension: vi.fn((name: string) =>
      name === "WEBGL_lose_context" ? { loseContext } : null,
    ),
  };
  return { gl, shader, loseContext };
}

describe("webgl-support", () => {
  const originalCreateElement = document.createElement.bind(document);

  beforeEach(() => {
    __resetMapWebGLSupportCacheForTest();
  });

  afterEach(() => {
    __resetMapWebGLSupportCacheForTest();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("returns false in SSR without polluting the browser cache", () => {
    vi.stubGlobal("window", undefined);
    expect(isMapWebGLSupported()).toBe(false);

    vi.unstubAllGlobals();
    const { gl, loseContext } = createMockWebGL2Context();
    const getContext = vi.fn(() => gl);
    vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      if (tag === "canvas") {
        return { getContext } as unknown as HTMLCanvasElement;
      }
      return originalCreateElement(tag);
    }) as typeof document.createElement);

    expect(isMapWebGLSupported()).toBe(true);
    expect(getContext).toHaveBeenCalledTimes(1);
    expect(loseContext).toHaveBeenCalledTimes(1);
  });

  it("returns false when WebGL2 is unavailable", () => {
    const getContext = vi.fn(() => null);
    vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      if (tag === "canvas") {
        return { getContext } as unknown as HTMLCanvasElement;
      }
      return originalCreateElement(tag);
    }) as typeof document.createElement);

    expect(isMapWebGLSupported()).toBe(false);
    expect(getContext).toHaveBeenCalledWith(
      "webgl2",
      expect.objectContaining({
        antialias: false,
        alpha: true,
        stencil: true,
        depth: true,
        failIfMajorPerformanceCaveat: false,
      }),
    );
  });

  it("returns false when WebGL1 exists but WebGL2 is missing", () => {
    const getContext = vi.fn((contextId: string) => {
      if (contextId === "webgl") return {} as WebGLRenderingContext;
      return null;
    });
    vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      if (tag === "canvas") {
        return { getContext } as unknown as HTMLCanvasElement;
      }
      return originalCreateElement(tag);
    }) as typeof document.createElement);

    expect(isMapWebGLSupported()).toBe(false);
    expect(getContext).toHaveBeenCalledTimes(1);
    expect(getContext).toHaveBeenCalledWith("webgl2", expect.any(Object));
  });

  it("returns false and releases the probe context when shader compilation fails", () => {
    const { gl, shader, loseContext } = createMockWebGL2Context({
      compileStatus: false,
    });
    const getContext = vi.fn(() => gl);
    vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      if (tag === "canvas") {
        return { getContext } as unknown as HTMLCanvasElement;
      }
      return originalCreateElement(tag);
    }) as typeof document.createElement);

    expect(isMapWebGLSupported()).toBe(false);
    expect(gl.compileShader).toHaveBeenCalledWith(shader);
    expect(gl.deleteShader).toHaveBeenCalledWith(shader);
    expect(loseContext).toHaveBeenCalledTimes(1);
  });

  it("returns true, releases the probe context, and caches the result for the session", () => {
    const { gl, shader, loseContext } = createMockWebGL2Context();
    const getContext = vi.fn(() => gl);
    const createElementSpy = vi
      .spyOn(document, "createElement")
      .mockImplementation(((tag: string) => {
        if (tag === "canvas") {
          return { getContext } as unknown as HTMLCanvasElement;
        }
        return originalCreateElement(tag);
      }) as typeof document.createElement);

    expect(isMapWebGLSupported()).toBe(true);
    expect(isMapWebGLSupported()).toBe(true);
    expect(isMapWebGLSupported()).toBe(true);

    expect(createElementSpy).toHaveBeenCalledTimes(1);
    expect(getContext).toHaveBeenCalledTimes(1);
    expect(gl.deleteShader).toHaveBeenCalledWith(shader);
    expect(loseContext).toHaveBeenCalledTimes(1);
  });

  it("flips a cached true result to false when markMapWebGLUnavailable is called and resets cleanly for tests", () => {
    const { gl } = createMockWebGL2Context();
    const getContext = vi.fn(() => gl);
    vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      if (tag === "canvas") {
        return { getContext } as unknown as HTMLCanvasElement;
      }
      return originalCreateElement(tag);
    }) as typeof document.createElement);

    expect(isMapWebGLSupported()).toBe(true);
    markMapWebGLUnavailable();
    expect(isMapWebGLSupported()).toBe(false);
    expect(getContext).toHaveBeenCalledTimes(1);

    __resetMapWebGLSupportCacheForTest();
    expect(isMapWebGLSupported()).toBe(true);
    expect(getContext).toHaveBeenCalledTimes(2);
  });
});
