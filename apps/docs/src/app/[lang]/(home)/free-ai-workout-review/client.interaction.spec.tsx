// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";

const analyticsMocks = vi.hoisted(() => ({
  trackToolEvent: vi.fn(),
}));

vi.mock("@/lib/tool-analytics", () => ({
  elapsedMilliseconds: () => 42,
  trackToolEvent: analyticsMocks.trackToolEvent,
}));

vi.mock("next/dynamic", () => ({
  default: () => () => null,
}));

import {
  PublicReviewClient,
  responseErrorCode,
  responseRecoveryAt,
} from "./client";

let root: Root;
let container: HTMLDivElement;

function eligibleAdmissionResponse() {
  return new Response(
    JSON.stringify({
      data: {
        status: "eligible",
        admissionToken: "admission-body.admission-sig",
        sharedBudget: {
          rollingWindowWeightedTokenBudget: 1_000_000,
          remainingWeightedTokens: 900_000,
          available: true,
          rollingWindowHours: 24,
        },
        visitorQuota: {
          rollingWindowReviewLimit: 3,
          usedReviews: 0,
          remainingReviews: 3,
          available: true,
          rollingWindowHours: 24,
        },
      },
    }),
    {
      status: 201,
      headers: { "content-type": "application/json" },
    },
  );
}

async function renderClient() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <PublicReviewClient
          lang="en"
          newUserGift={{ days: 30, credits: "3,000" }}
        />
      </NextIntlClientProvider>,
    );
  });
}

async function selectGpxAndSubmit() {
  const fileInput = container.querySelector<HTMLInputElement>(
    'input[type="file"]',
  )!;
  const gpxFile = new File(["<gpx></gpx>"], "morning-run.gpx", {
    type: "application/gpx+xml",
  });
  Object.defineProperty(fileInput, "files", {
    configurable: true,
    value: [gpxFile],
  });
  await act(async () => {
    fileInput.dispatchEvent(new Event("change", { bubbles: true }));
  });

  const checkbox = container.querySelector<HTMLInputElement>(
    'input[type="checkbox"]',
  )!;
  await act(async () => {
    checkbox.click();
  });

  const submitButton = Array.from(container.querySelectorAll("button")).find(
    (button) =>
      button.textContent?.includes(en.freeAiWorkoutReview.form.submit),
  )!;
  await act(async () => {
    submitButton.click();
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  analyticsMocks.trackToolEvent.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("PublicReviewClient error handling and telemetry", () => {
  it("parses HttpExceptionFilter error_code and data.nextRecoveryAt payloads", () => {
    expect(
      responseErrorCode(
        { code: 401, error_code: "ADMISSION_INVALID", data: null },
        401,
      ),
    ).toBe("ADMISSION_INVALID");
    expect(
      responseErrorCode(
        { code: 429, error_code: "DAILY_QUOTA_EXCEEDED" },
        429,
      ),
    ).toBe("DAILY_QUOTA_EXCEEDED");
    expect(
      responseRecoveryAt({
        code: 429,
        error_code: "DUPLICATE_ACTIVITY_REVIEW",
        data: { nextRecoveryAt: "2026-12-25T12:00:00.000Z" },
      }),
    ).toBe("2026-12-25T12:00:00.000Z");
  });

  it("emits http_status and allowlisted reason_code on HTTP 401 without raw error text", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("ai-workout-review-admissions")) {
        return eligibleAdmissionResponse();
      }
      return new Response(
        JSON.stringify({
          code: 401,
          error_code: "ADMISSION_INVALID",
          errorCode: "ADMISSION_INVALID",
          message: "Unauthorized Exception secret-raw-detail",
          data: null,
        }),
        {
          status: 401,
          headers: { "content-type": "application/json" },
        },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    await renderClient();
    await selectGpxAndSubmit();

    const failedCall = analyticsMocks.trackToolEvent.mock.calls.find(
      ([eventName]) => eventName === "tool_failed",
    );
    expect(failedCall).toEqual([
      "tool_failed",
      "free_ai_workout_review",
      {
        stage: "parsing",
        error_code: "request_failed",
        reason_code: "ADMISSION_INVALID",
        http_status: 401,
      },
    ]);
    expect(JSON.stringify(failedCall)).not.toContain("secret-raw-detail");
  });

  it("reads data.nextRecoveryAt on HTTP 429 and emits structured telemetry", async () => {
    const recoveryAt = "2026-12-25T12:00:00.000Z";
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("ai-workout-review-admissions")) {
        return eligibleAdmissionResponse();
      }
      return new Response(
        JSON.stringify({
          code: 429,
          error_code: "VISITOR_LIMIT_REACHED",
          errorCode: "VISITOR_LIMIT_REACHED",
          message: "Too many requests",
          data: { nextRecoveryAt: recoveryAt },
        }),
        {
          status: 429,
          headers: { "content-type": "application/json" },
        },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    await renderClient();
    await selectGpxAndSubmit();

    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("3 personal free reviews");
    expect(alert?.textContent).toContain("2026");

    const failedCall = analyticsMocks.trackToolEvent.mock.calls.find(
      ([eventName]) => eventName === "tool_failed",
    );
    expect(failedCall).toEqual([
      "tool_failed",
      "free_ai_workout_review",
      {
        stage: "parsing",
        error_code: "request_failed",
        reason_code: "VISITOR_LIMIT_REACHED",
        http_status: 429,
      },
    ]);
  });

  it("maps raw network TypeError to NETWORK_ERROR without leaking error text", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("ai-workout-review-admissions")) {
        return eligibleAdmissionResponse();
      }
      throw new TypeError("Failed to fetch https://private.internal/token");
    });
    vi.stubGlobal("fetch", fetchMock);

    await renderClient();
    await selectGpxAndSubmit();

    const failedCall = analyticsMocks.trackToolEvent.mock.calls.find(
      ([eventName]) => eventName === "tool_failed",
    );
    expect(failedCall).toEqual([
      "tool_failed",
      "free_ai_workout_review",
      {
        stage: "parsing",
        error_code: "request_failed",
        reason_code: "NETWORK_ERROR",
      },
    ]);
    expect(JSON.stringify(failedCall)).not.toContain("private.internal");
  });
});
