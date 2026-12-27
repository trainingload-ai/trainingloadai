import { describe, expect, it } from "vitest";
import { mapV2ActivityListItem } from "./activity-feed-mapper";

describe("mapV2ActivityListItem source and sport mapping", () => {
  it("maps manually logged strength workouts (no FILE source, null thirdPartyProvider) to primaryProvider='manual' and sportType='STRENGTH'", () => {
    const mapped = mapV2ActivityListItem({
      id: 42,
      hashId: "manual-strength-42",
      activityName: "夜间力量训练",
      sportType: "STRENGTH",
      subSportType: "STRENGTH_TRAINING",
      startTime: "2026-12-27T13:30:00.000Z",
      timerTime: 3000,
      thirdPartyProvider: null,
      activitySources: [],
      thirdPartyMappings: [],
      processingStatus: "READY",
    });

    expect(mapped.primaryProvider).toBe("manual");
    expect(mapped.providers).toEqual(["manual"]);
    expect(mapped.sportType).toBe("STRENGTH");
    expect(mapped.subSportType).toBe("STRENGTH_TRAINING");
  });

  it("maps FIT/GPX/TCX file uploads (sourceKind='FILE') to primaryProvider='upload' instead of 'manual'", () => {
    const mapped = mapV2ActivityListItem({
      id: 43,
      hashId: "file-upload-43",
      activityName: "Morning Run",
      sportType: "RUN",
      subSportType: "ROAD_RUNNING",
      startTime: "2026-12-27T07:00:00.000Z",
      timerTime: 2400,
      thirdPartyProvider: "upload",
      activitySources: [
        {
          id: "src-1",
          sourceKind: "FILE",
          provider: "upload",
          isPrimary: true,
        },
      ],
      thirdPartyMappings: [],
      processingStatus: "READY",
    });

    expect(mapped.primaryProvider).toBe("upload");
    expect(mapped.providers).toEqual(["upload"]);
  });

  it("preserves third-party providers such as garmin or hevy", () => {
    const mapped = mapV2ActivityListItem({
      id: 44,
      hashId: "hevy-44",
      activityName: "Upper Body",
      sportType: "STRENGTH",
      subSportType: "STRENGTH_TRAINING",
      thirdPartyProvider: "hevy",
      activitySources: [
        {
          id: "src-2",
          sourceKind: "HEVY",
          provider: "hevy",
          isPrimary: true,
        },
      ],
      thirdPartyMappings: [],
      processingStatus: "READY",
    });

    expect(mapped.primaryProvider).toBe("hevy");
    expect(mapped.providers).toEqual(["hevy"]);
  });
});
