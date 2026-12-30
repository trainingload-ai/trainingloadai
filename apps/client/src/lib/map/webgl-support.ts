const WEBGL2_PROBE_ATTRIBUTES: WebGLContextAttributes = {
  antialias: false,
  alpha: true,
  stencil: true,
  depth: true,
  failIfMajorPerformanceCaveat: false,
};

const MINIMAL_VERTEX_SHADER = "void main() { gl_Position = vec4(0.0); }";

let cachedWebGL2Support: boolean | null = null;

function probeWebGL2Support(): boolean {
  let gl: WebGL2RenderingContext | null = null;

  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("webgl2", WEBGL2_PROBE_ATTRIBUTES);
    if (!context) return false;
    gl = context as WebGL2RenderingContext;

    if (typeof gl.isContextLost === "function" && gl.isContextLost()) {
      return false;
    }

    const shader = gl.createShader(gl.VERTEX_SHADER);
    if (!shader) return false;

    try {
      gl.shaderSource(shader, MINIMAL_VERTEX_SHADER);
      gl.compileShader(shader);
      return Boolean(gl.getShaderParameter(shader, gl.COMPILE_STATUS));
    } finally {
      gl.deleteShader(shader);
    }
  } catch {
    return false;
  } finally {
    if (gl) {
      try {
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      } catch {
        // Ignore cleanup errors when releasing the probe context.
      }
    }
  }
}

/**
 * Engine-agnostic, session-cached WebGL2 probe for Mapbox GL v3 and MapLibre GL v6.
 * Always returns false during SSR without polluting the browser session cache.
 */
export function isMapWebGLSupported(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }

  if (cachedWebGL2Support !== null) {
    return cachedWebGL2Support;
  }

  cachedWebGL2Support = probeWebGL2Support();
  return cachedWebGL2Support;
}

/**
 * Short-circuits subsequent map mounts in the current browser session after a
 * runtime WebGL initialization failure or unrecoverable context loss.
 */
export function markMapWebGLUnavailable(): void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return;
  }
  cachedWebGL2Support = false;
}

export function __resetMapWebGLSupportCacheForTest(): void {
  cachedWebGL2Support = null;
}
