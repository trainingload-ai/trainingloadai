import { describe, expect, it } from "vitest";
import OpenGraphImage, { contentType, size } from "./opengraph-image";

describe("free AI workout review OpenGraph image", () => {
  it("renders a complete PNG response with the declared dimensions for a supported locale", async () => {
    const response = await OpenGraphImage({
      params: Promise.resolve({ lang: "en" }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(contentType);
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(bytes.length).toBeGreaterThan(10_000);
    expect(Array.from(bytes.slice(0, 8))).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint32(16)).toBe(size.width);
    expect(view.getUint32(20)).toBe(size.height);
  });

  it.each(["api", "monitoring", "invalid-locale", "EN", ""])(
    "returns 404 without rendering PNG for unsupported lang %j",
    async (lang) => {
      const response = await OpenGraphImage({
        params: Promise.resolve({ lang }),
      });

      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).not.toBe(contentType);
      expect(response.headers.get("cache-control")).toBe("no-store");
    },
  );
});
