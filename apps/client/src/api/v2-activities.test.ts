import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearActivityFeedCaches,
  getActivityFeedCacheStateForTests,
  getActivityTimeline,
  getV2ActivitiesFeed,
  setActivityFeedCacheUser,
  type ActivityTimelineResponse,
  type V2ActivitiesFeedResponse,
} from "./v2-activities";

function makeFeedResponse(title: string, hashId: string): V2ActivitiesFeedResponse {
  return {
    items: [
      {
        id: 1,
        hashId,
        title,
        sportType: "RUN",
        startTime: "2026-12-10T08:00:00Z",
        duration: 1800,
        distance: 5000,
        load: 42,
        status: "READY",
        note: null,
        providers: ["manual"],
        primaryProvider: "manual",
        thirdPartyMappings: [],
      },
    ],
    externalActivityMirrors: [],
    nextPage: null,
    summary: { count: 1, totalDistance: 5000, totalLoad: 42 },
  };
}

function makeTimelineResponse(title: string, hashId: string): ActivityTimelineResponse {
  return {
    items: [
      {
        kind: "activity",
        activity: makeFeedResponse(title, hashId).items[0],
      },
    ],
    nextCursor: null,
    totalActivities: 1,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  setActivityFeedCacheUser(null);
  clearActivityFeedCaches();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("v2-activities cross-account cache isolation (Standards:S07)", () => {
  it("rejects late feed responses from user A after switching to user B", async () => {
    const reqA = deferred<Response>();
    const reqB = deferred<Response>();
    let callCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        callCount += 1;
        return callCount === 1 ? reqA.promise : reqB.promise;
      }),
    );

    setActivityFeedCacheUser("user-A");
    const pendingA = getV2ActivitiesFeed({ page: 1, perPage: 10, timeZone: "Asia/Shanghai" });

    // Switch account to B while A's prewarm/request is still in flight.
    setActivityFeedCacheUser("user-B");
    const epochAfterSwitch = getActivityFeedCacheStateForTests().epoch;

    const pendingB = getV2ActivitiesFeed({ page: 1, perPage: 10, timeZone: "Asia/Shanghai" });
    reqB.resolve(
      new Response(JSON.stringify(makeFeedResponse("User B Run", "hash-B")), {
        status: 200,
      }),
    );
    const resB = await pendingB;
    expect(resB.items[0].hashId).toBe("hash-B");

    // User A's stale request resolves late — must NOT overwrite B's cache entry.
    reqA.resolve(
      new Response(JSON.stringify(makeFeedResponse("User A Run", "hash-A")), {
        status: 200,
      }),
    );
    await pendingA;

    const secondReadB = await getV2ActivitiesFeed({
      page: 1,
      perPage: 10,
      timeZone: "Asia/Shanghai",
    });
    expect(secondReadB.items[0].hashId).toBe("hash-B");
    expect(callCount).toBe(2);
    expect(getActivityFeedCacheStateForTests().epoch).toBe(epochAfterSwitch);
  });

  it("does not allow a late failing request from user A to evict user B's cached feed", async () => {
    const reqA = deferred<Response>();
    const reqB = deferred<Response>();
    let callCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        callCount += 1;
        return callCount === 1 ? reqA.promise : reqB.promise;
      }),
    );

    setActivityFeedCacheUser("user-A");
    const pendingA = getV2ActivitiesFeed({ page: 1, perPage: 10, timeZone: "UTC" });

    setActivityFeedCacheUser("user-B");
    const pendingB = getV2ActivitiesFeed({ page: 1, perPage: 10, timeZone: "UTC" });
    reqB.resolve(
      new Response(JSON.stringify(makeFeedResponse("User B Run", "hash-B")), {
        status: 200,
      }),
    );
    await pendingB;

    // Stale A request fails late.
    reqA.reject(new Error("network failed"));
    await expect(pendingA).rejects.toThrow("network failed");

    // B's cached entry must still be served with zero extra fetch.
    const cachedB = await getV2ActivitiesFeed({ page: 1, perPage: 10, timeZone: "UTC" });
    expect(cachedB.items[0].hashId).toBe("hash-B");
    expect(callCount).toBe(2);
  });

  it("isolates timeline cache by userId and cacheEpoch across clearActivityFeedCaches", async () => {
    const reqA = deferred<Response>();
    const reqB = deferred<Response>();
    let callCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        callCount += 1;
        return callCount === 1 ? reqA.promise : reqB.promise;
      }),
    );

    setActivityFeedCacheUser("user-A");
    const pendingA = getActivityTimeline({ limit: 10, timeZone: "UTC" });

    clearActivityFeedCaches();
    const pendingB = getActivityTimeline({ limit: 10, timeZone: "UTC" });
    reqB.resolve(
      new Response(JSON.stringify(makeTimelineResponse("Fresh Run", "hash-fresh")), {
        status: 200,
      }),
    );
    await pendingB;

    // Pre-clear request resolves late and must not overwrite fresh cache.
    reqA.resolve(
      new Response(JSON.stringify(makeTimelineResponse("Stale Run", "hash-stale")), {
        status: 200,
      }),
    );
    await pendingA;

    const readAgain = await getActivityTimeline({ limit: 10, timeZone: "UTC" });
    expect(readAgain.items[0]).toMatchObject({
      kind: "activity",
      activity: { hashId: "hash-fresh" },
    });
    expect(callCount).toBe(2);
  });
});
