import { describe, expect, it } from "vitest";
import { DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT } from "./route";

describe("unmatched /api/* catch-all route", () => {
  it.each([
    ["GET", GET, "Not Found"],
    ["HEAD", HEAD, ""],
    ["POST", POST, "Not Found"],
    ["PUT", PUT, "Not Found"],
    ["PATCH", PATCH, "Not Found"],
    ["DELETE", DELETE, "Not Found"],
    ["OPTIONS", OPTIONS, ""],
  ])(
    "returns 404 with cache-control: no-store for %s",
    async (_method, handler, expectedBody) => {
      const response = handler();

      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.text()).toBe(expectedBody);
    },
  );
});
