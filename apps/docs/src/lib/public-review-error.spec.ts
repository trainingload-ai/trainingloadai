import { describe, expect, it } from "vitest";
import {
  formatPublicReviewRecoveryTime,
  publicReviewErrorKey,
  publicReviewFailureReasonCode,
  publicReviewResponseErrorCode,
  publicReviewResponseRecoveryAt,
} from "./public-review-error";

describe("publicReviewErrorKey", () => {
  it("separates file, quota, model timeout, validation and upstream failures", () => {
    expect(publicReviewErrorKey("HTTP_400")).toBe("file");
    expect(publicReviewErrorKey("FILE_INVALID")).toBe("file");
    expect(publicReviewErrorKey("DOCS_PROXY_BODY_TOO_LARGE")).toBe("file");
    expect(publicReviewErrorKey("LIMIT_REACHED")).toBe("limit");
    expect(publicReviewErrorKey("DAILY_QUOTA_EXCEEDED")).toBe("limit");
    expect(publicReviewErrorKey("VISITOR_LIMIT_REACHED")).toBe("visitorLimit");
    expect(publicReviewErrorKey("NETWORK_LIMIT_REACHED")).toBe("networkLimit");
    expect(publicReviewErrorKey("ROLLING_BUDGET_EXHAUSTED")).toBe(
      "sharedLimit",
    );
    expect(publicReviewErrorKey("DUPLICATE_ACTIVITY_REVIEW")).toBe(
      "activityLimit",
    );
    expect(publicReviewErrorKey("UPSTREAM_TIMEOUT")).toBe("timeout");
    expect(publicReviewErrorKey("DOCS_PROXY_UPSTREAM_TIMEOUT")).toBe("timeout");
    expect(publicReviewErrorKey("RESPONSE_INVALID")).toBe("invalidResponse");
    expect(publicReviewErrorKey("UPSTREAM_UNAVAILABLE")).toBe("upstream");
    expect(publicReviewErrorKey("DOCS_PROXY_UPSTREAM_UNAVAILABLE")).toBe(
      "upstream",
    );
    expect(publicReviewErrorKey("INTERNAL_ERROR")).toBe("generation");
    expect(publicReviewErrorKey("NETWORK_FAILURE")).toBe("request");
  });

  it("formats the admission reset time in the requested locale and timezone", () => {
    expect(
      formatPublicReviewRecoveryTime(
        "2026-08-12T00:00:00.000Z",
        "zh-CN",
        "Asia/Shanghai",
      ),
    ).toContain("2026");
    expect(formatPublicReviewRecoveryTime("invalid", "zh-CN")).toBeNull();
  });

  it("prioritizes error_code and errorCode over code and preserves fallback shapes", () => {
    expect(
      publicReviewResponseErrorCode(
        { code: 401, error_code: "ADMISSION_INVALID" },
        401,
      ),
    ).toBe("ADMISSION_INVALID");
    expect(
      publicReviewResponseErrorCode(
        { code: "401", error_code: "ADMISSION_INVALID" },
        401,
      ),
    ).toBe("ADMISSION_INVALID");
    expect(
      publicReviewResponseErrorCode(
        { code: 429, errorCode: "DAILY_QUOTA_EXCEEDED" },
        429,
      ),
    ).toBe("DAILY_QUOTA_EXCEEDED");
    expect(
      publicReviewResponseErrorCode({ code: "VISITOR_LIMIT_REACHED" }, 429),
    ).toBe("VISITOR_LIMIT_REACHED");
    expect(
      publicReviewResponseErrorCode(
        { data: { code: "NETWORK_LIMIT_REACHED" } },
        429,
      ),
    ).toBe("NETWORK_LIMIT_REACHED");
    expect(
      publicReviewResponseErrorCode(
        { response: { code: "ROLLING_BUDGET_EXHAUSTED" } },
        429,
      ),
    ).toBe("ROLLING_BUDGET_EXHAUSTED");
    expect(
      publicReviewResponseErrorCode(
        { error: "DOCS_PROXY_UPSTREAM_UNAVAILABLE" },
        502,
      ),
    ).toBe("DOCS_PROXY_UPSTREAM_UNAVAILABLE");
    expect(publicReviewResponseErrorCode({ code: 401 }, 401)).toBe("HTTP_401");
  });

  it("reads nextRecoveryAt from data envelope first and falls back to top-level", () => {
    expect(
      publicReviewResponseRecoveryAt({
        data: { nextRecoveryAt: "2026-12-25T10:00:00.000Z" },
      }),
    ).toBe("2026-12-25T10:00:00.000Z");
    expect(
      publicReviewResponseRecoveryAt({
        nextRecoveryAt: "2026-12-25T11:00:00.000Z",
      }),
    ).toBe("2026-12-25T11:00:00.000Z");
  });

  it("maps tool_failed reason_code strictly to allowlisted enums without leaking raw text", () => {
    expect(
      publicReviewFailureReasonCode("ADMISSION_INVALID", undefined, 401),
    ).toBe("ADMISSION_INVALID");
    expect(
      publicReviewFailureReasonCode("DAILY_QUOTA_EXCEEDED", undefined, 429),
    ).toBe("DAILY_QUOTA_EXCEEDED");
    expect(
      publicReviewFailureReasonCode("raw stack trace secret", undefined, 418),
    ).toBe("HTTP_4XX");
    expect(
      publicReviewFailureReasonCode(
        "Failed to fetch https://internal/secret",
        new TypeError("Failed to fetch https://internal/secret"),
      ),
    ).toBe("NETWORK_ERROR");
    expect(
      publicReviewFailureReasonCode(
        "unexpected error with PII user@example.com",
        new Error("unexpected error with PII user@example.com"),
      ),
    ).toBe("UNKNOWN");
  });
});
