import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildTemplateImportAttemptKey,
  clearPendingTemplateImportAttempts,
  executeIdempotentTemplateImport,
  type TemplateImportAttemptInput,
} from "./plan-write-attempt";

const BASE_INPUT: TemplateImportAttemptInput = {
  slug: "first-5k",
  startDate: "2026-12-21",
  preferredWeekdays: [2, 4, 7],
  locale: "en",
  variantId: "8w",
  longRunWeekday: 7,
  accountScope: "user-a",
};

describe("plan-write-attempt", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T08:00:00.000Z"));
    clearPendingTemplateImportAttempts();
  });

  afterEach(() => {
    clearPendingTemplateImportAttempts();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("replays the original previewToken even after >23.5h so server receipts deduplicate without appending twice (A-P1-4 / R6)", async () => {
    const createPreview = vi.fn().mockResolvedValueOnce({
      previewToken: "tok_original_27_sessions",
      startDate: "2026-12-21",
      calendar: [{ date: "2026-12-22" }],
    });
    const instantiate = vi
      .fn()
      .mockRejectedValueOnce(new Error("Connection reset after 201"))
      .mockResolvedValueOnce({
        plan: { id: "plan-1", title: "Primary", status: "ACTIVE" },
        reused: true,
        addedCount: 27,
      });

    await expect(
      executeIdempotentTemplateImport(BASE_INPUT, {
        createPreview,
        instantiate,
      }),
    ).rejects.toThrow("Connection reset after 201");
    expect(createPreview).toHaveBeenCalledTimes(1);

    // Advance past the old 23h client TTL (23.5h, then 48h).
    vi.advanceTimersByTime(23.5 * 60 * 60 * 1000);

    const retried = await executeIdempotentTemplateImport(BASE_INPUT, {
      createPreview,
      instantiate,
    });
    expect(createPreview).toHaveBeenCalledTimes(1);
    expect(instantiate).toHaveBeenCalledTimes(2);
    expect(instantiate).toHaveBeenNthCalledWith(
      2,
      "first-5k",
      "tok_original_27_sessions",
    );
    expect(retried.result?.reused).toBe(true);
    expect(retried.firstWorkoutDate).toBe("2026-12-22");
  });

  it("replays from sessionStorage after >24h even if in-memory cache was lost across page reload (A-P1-4 / R6)", async () => {
    const key = buildTemplateImportAttemptKey(BASE_INPUT);
    window.sessionStorage.setItem(
      key,
      JSON.stringify({
        previewToken: "tok_persisted_over_24h",
        effectiveStartDate: "2026-12-21",
        firstWorkoutDate: "2026-12-22",
        createdAt: Date.now() - 25 * 60 * 60 * 1000,
      }),
    );

    const createPreview = vi.fn();
    const instantiate = vi.fn().mockResolvedValueOnce({
      plan: { id: "plan-1", title: "Primary", status: "ACTIVE" },
      reused: true,
    });

    const retried = await executeIdempotentTemplateImport(BASE_INPUT, {
      createPreview,
      instantiate,
    });

    expect(createPreview).not.toHaveBeenCalled();
    expect(instantiate).toHaveBeenCalledWith(
      "first-5k",
      "tok_persisted_over_24h",
    );
    expect(retried.result?.reused).toBe(true);
  });

  it("rotates previewToken only when server explicitly returns HTTP 410 Gone, never on 401/503 with 'expired' text", async () => {
    const createPreview = vi
      .fn()
      .mockResolvedValueOnce({
        previewToken: "tok_attempt_1",
        startDate: "2026-12-21",
        calendar: [{ date: "2026-12-22" }],
      })
      .mockResolvedValueOnce({
        previewToken: "tok_after_explicit_410",
        startDate: "2026-12-21",
        calendar: [{ date: "2026-12-22" }],
      });
    const instantiate = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error("Session expired"), { status: 401 }),
      )
      .mockRejectedValueOnce(
        Object.assign(new Error("Upstream no longer available"), {
          status: 503,
        }),
      )
      .mockRejectedValueOnce(
        Object.assign(new Error("Plan template preview has expired"), {
          status: 410,
        }),
      )
      .mockResolvedValueOnce({
        plan: { id: "plan-1", title: "Primary", status: "ACTIVE" },
        reused: false,
      });

    // 401 with "expired" in message must NOT rotate token.
    await expect(
      executeIdempotentTemplateImport(BASE_INPUT, {
        createPreview,
        instantiate,
      }),
    ).rejects.toThrow("Session expired");
    expect(createPreview).toHaveBeenCalledTimes(1);

    // 503 with "no longer available" must NOT rotate token.
    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    await expect(
      executeIdempotentTemplateImport(BASE_INPUT, {
        createPreview,
        instantiate,
      }),
    ).rejects.toThrow("Upstream no longer available");
    expect(createPreview).toHaveBeenCalledTimes(1);
    expect(instantiate).toHaveBeenNthCalledWith(2, "first-5k", "tok_attempt_1");

    // Explicit 410 Gone rotates previewToken once and completes.
    const result = await executeIdempotentTemplateImport(BASE_INPUT, {
      createPreview,
      instantiate,
    });
    expect(createPreview).toHaveBeenCalledTimes(2);
    expect(instantiate).toHaveBeenNthCalledWith(3, "first-5k", "tok_attempt_1");
    expect(instantiate).toHaveBeenNthCalledWith(
      4,
      "first-5k",
      "tok_after_explicit_410",
    );
    expect(result.result?.plan.id).toBe("plan-1");
  });

  it("isolates pending preview tokens per accountScope when switching accounts in the same tab (A-P2-1 / ST-3)", async () => {
    const createPreview = vi
      .fn()
      .mockResolvedValueOnce({
        previewToken: "tok_account_a",
        startDate: "2026-12-21",
        calendar: [{ date: "2026-12-22" }],
      })
      .mockResolvedValueOnce({
        previewToken: "tok_account_b",
        startDate: "2026-12-21",
        calendar: [{ date: "2026-12-22" }],
      });
    const instantiate = vi
      .fn()
      .mockRejectedValueOnce(new Error("Account A timeout"))
      .mockResolvedValueOnce({
        plan: { id: "plan-b", title: "Account B Plan", status: "ACTIVE" },
        reused: false,
      })
      .mockResolvedValueOnce({
        plan: { id: "plan-a", title: "Account A Plan", status: "ACTIVE" },
        reused: true,
      });

    // Account A fails mid-import, leaving tok_account_a stored under user-a.
    await expect(
      executeIdempotentTemplateImport(
        { ...BASE_INPUT, accountScope: "user-a" },
        { createPreview, instantiate },
      ),
    ).rejects.toThrow("Account A timeout");

    // Account B in the same tab with identical template params gets its own previewToken.
    const accountBResult = await executeIdempotentTemplateImport(
      { ...BASE_INPUT, accountScope: "user-b" },
      { createPreview, instantiate },
    );
    expect(createPreview).toHaveBeenCalledTimes(2);
    expect(instantiate).toHaveBeenNthCalledWith(2, "first-5k", "tok_account_b");
    expect(accountBResult.result?.plan.id).toBe("plan-b");

    // Switching back to Account A still replays tok_account_a without extra preview.
    const accountARetry = await executeIdempotentTemplateImport(
      { ...BASE_INPUT, accountScope: "user-a" },
      { createPreview, instantiate },
    );
    expect(createPreview).toHaveBeenCalledTimes(2);
    expect(instantiate).toHaveBeenNthCalledWith(3, "first-5k", "tok_account_a");
    expect(accountARetry.result?.plan.id).toBe("plan-a");
  });
});
