import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchActivitiesFeedDirect,
  fetchActivityTimelineDirect,
} from "./activities-server";

describe("activities-server direct upstream fetch error handling", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns structured 502 without throwing when fetchActivityTimelineDirect fails on network disconnect", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(
        Object.assign(new TypeError("fetch failed"), {
          cause: { code: "ECONNREFUSED" },
        }),
      );

    const result = await fetchActivityTimelineDirect(new Headers(), {
      cursor: "cursor-1",
      limit: 10,
    });

    expect(result).toEqual({
      ok: false,
      status: 502,
      errorMessage: "API server is unavailable",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("returns structured 502 without throwing when fetchActivityTimelineDirect times out", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(
      Object.assign(new Error("The operation was aborted due to timeout"), {
        name: "TimeoutError",
      }),
    );

    const result = await fetchActivityTimelineDirect(new Headers(), {
      limit: 10,
    });

    expect(result).toEqual({
      ok: false,
      status: 502,
      errorMessage: "API server is unavailable",
    });
  });

  it("returns structured 502 without throwing when fetchActivitiesFeedDirect fails or body read disconnects", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(
        Object.assign(new TypeError("fetch failed"), {
          cause: { code: "UND_ERR_SOCKET" },
        }),
      )
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: () => Promise.reject(new Error("stream reset")),
      } as unknown as Response);

    const first = await fetchActivitiesFeedDirect(new Headers(), { page: 2 });
    expect(first).toEqual({
      ok: false,
      status: 502,
      errorMessage: "API server is unavailable",
    });

    const second = await fetchActivitiesFeedDirect(new Headers(), { page: 2 });
    expect(second).toEqual({
      ok: false,
      status: 502,
      errorMessage: "API server is unavailable",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });
});
