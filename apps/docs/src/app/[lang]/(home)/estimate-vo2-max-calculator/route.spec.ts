import { describe, expect, it } from "vitest";
import { GET, HEAD } from "./route";

describe("estimate-vo2-max-calculator redirect route", () => {
  it.each(["api", "monitoring", "invalid-locale", "EN", ""])(
    "returns 404 without redirecting for unsupported lang %j",
    async (lang) => {
      const request = new Request(
        `https://www.trainingload.ai/${lang}/estimate-vo2-max-calculator`,
      );
      const getResponse = await GET(request, {
        params: Promise.resolve({ lang }),
      });
      const headResponse = await HEAD(request, {
        params: Promise.resolve({ lang }),
      });

      expect(getResponse.status).toBe(404);
      expect(getResponse.headers.get("location")).toBeNull();
      expect(headResponse.status).toBe(404);
      expect(headResponse.headers.get("location")).toBeNull();
    },
  );

  it.each([
    ["en", "/vo2-max-calculator"],
    ["zh", "/zh/vo2-max-calculator"],
    ["ja", "/ja/vo2-max-calculator"],
  ])(
    "redirects supported lang %s to %s with HTTP 308",
    async (lang, expectedLocation) => {
      const request = new Request(
        `https://www.trainingload.ai/${lang}/estimate-vo2-max-calculator`,
      );
      const response = await GET(request, {
        params: Promise.resolve({ lang }),
      });

      expect(response.status).toBe(308);
      expect(response.headers.get("location")).toBe(expectedLocation);
      expect(response.headers.get("cache-control")).toBe(
        "public, max-age=86400",
      );
    },
  );
});
