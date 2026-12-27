import { describe, expect, it } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import { frameMobileRoute } from "./fit-route-camera";

describe("mobile route framing", () => {
  for (const [width, height] of [
    [320, 440],
    [375, 440],
    [390, 440],
  ]) {
    for (const [x, z] of [
      [500, 15],
      [10, 900],
      [320, 400],
    ]) {
      it(`keeps a ${x} × ${z} route inside the controls at ${width}px`, () => {
        const camera = new PerspectiveCamera(36, width / height, 0.1, 1e5);
        camera.position.set(3000, 2400, 3000);
        const target = new Vector3();
        const path: [number, number, number][] = [
          [-x, 15, -z],
          [x, 260, z],
          [-x, 180, z],
          [x, 130, -z],
        ];
        frameMobileRoute(camera, target, path, width, height);
        camera.lookAt(target);
        camera.updateMatrixWorld();
        const coords = path.map((pt) => new Vector3(...pt).project(camera));
        const u = coords.map((p) => (width * (1 + p.x)) / 2);
        const v = coords.map((p) => (height * (1 - p.y)) / 2);
        expect(Math.min(...u)).toBeGreaterThanOrEqual(15);
        expect(Math.max(...u)).toBeLessThanOrEqual(width - 67);
        expect(Math.min(...v)).toBeGreaterThanOrEqual(67);
        expect(Math.max(...v)).toBeLessThanOrEqual(height - 59);
        expect(
          Math.max(
            (Math.max(...u) - Math.min(...u)) / (width - 84),
            (Math.max(...v) - Math.min(...v)) / (height - 128),
          ),
        ).toBeGreaterThan(0.95);
      });
    }
  }
});
