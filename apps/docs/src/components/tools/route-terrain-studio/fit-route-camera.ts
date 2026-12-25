import { Vector3, type PerspectiveCamera } from "three";

// Fit the actual route vertices, after terrain displacement, into the space
// between the phone toolbar, right controls and optional bottom colour scale.
export function frameMobileRoute(
  camera: PerspectiveCamera,
  target: Vector3,
  vertices: [number, number, number][],
  width: number,
  height: number,
) {
  if (!vertices.length || width <= 84 || height <= 128) return;
  const back = camera.position.clone().sub(target).normalize();
  const right = new Vector3().crossVectors(camera.up, back).normalize();
  const up = new Vector3().crossVectors(back, right);
  const perPixel = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height;
  const xMin = (16 - width / 2) * perPixel;
  const xMax = (width / 2 - 68) * perPixel;
  const yMin = (60 - height / 2) * perPixel;
  const yMax = (height / 2 - 68) * perPixel;

  // In camera axes each point must satisfy
  // min * (distance - z) <= x - shift <= max * (distance - z).
  // Intersect these intervals for all points to solve both axes in one pass.
  let left = Infinity,
    bottom = Infinity,
    rightmost = -Infinity,
    top = -Infinity;
  const v = new Vector3();
  for (const vertex of vertices) {
    v.fromArray(vertex).sub(target);
    const x = v.dot(right),
      y = v.dot(up),
      z = v.dot(back);
    left = Math.min(left, x + xMin * z);
    rightmost = Math.max(rightmost, x + xMax * z);
    bottom = Math.min(bottom, y + yMin * z);
    top = Math.max(top, y + yMax * z);
  }
  const distance = Math.max(
    60,
    (rightmost - left) / (xMax - xMin),
    (top - bottom) / (yMax - yMin),
  );
  target.addScaledVector(
    right,
    (rightmost + left - (xMax + xMin) * distance) / 2,
  );
  target.addScaledVector(up, (top + bottom - (yMax + yMin) * distance) / 2);
  camera.position.copy(target).addScaledVector(back, distance);
}
