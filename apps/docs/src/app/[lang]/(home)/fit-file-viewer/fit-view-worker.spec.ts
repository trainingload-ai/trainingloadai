import { beforeEach, describe, expect, it } from "vitest";
import {
  Encoder,
  Profile,
  type ActivityMesg,
  type DeveloperDataIdMesg,
  type FieldDescriptionMesg,
  type FileIdMesg,
  type EventMesg,
  type RecordMesg,
  type SessionMesg,
} from "@garmin/fitsdk";
import {
  describeFitFieldForTest,
  exportFitDataForTest,
  getFitPageForTest,
  getChartWindowForTest,
  parseFitFileForTest,
} from "./fit-view-worker";

const RECORD_COUNT = 250;

function semicircles(degrees: number) {
  return Math.round((degrees * 2 ** 31) / 180);
}

function buildActivityFit(
  recordCount = RECORD_COUNT,
  includeLatePowerField = false,
) {
  const encoder = new Encoder();
  const startedAt = new Date("2026-01-01T08:00:00.000Z");
  const endedAt = new Date(startedAt.getTime() + recordCount * 1_000);

  const fileIdMesg: FileIdMesg = {
    manufacturer: "development",
    product: 1,
    timeCreated: startedAt,
    type: "activity",
  };
  encoder.onMesg(Profile.MesgNum.FILE_ID, fileIdMesg);

  for (let index = 0; index < recordCount; index += 1) {
    const recordMesg: RecordMesg = {
      timestamp: new Date(startedAt.getTime() + index * 1_000),
      positionLat: semicircles(31.2304 + Math.sin(index / 28) * 0.00025),
      positionLong: semicircles(121.4737 + index * 0.00001),
      enhancedAltitude: 12 + Math.sin(index / 36) * 8,
      heartRate: 120 + (index % 30),
      cadence: 80 + (index % 5),
      distance: index * 10,
    };
    if (includeLatePowerField && index === recordCount - 1) {
      recordMesg.power = 321;
    }
    encoder.onMesg(Profile.MesgNum.RECORD, recordMesg);
  }

  const sessionMesg: SessionMesg = {
    timestamp: endedAt,
    startTime: startedAt,
    sport: "running",
    totalElapsedTime: recordCount,
    totalTimerTime: recordCount,
    totalDistance: (recordCount - 1) * 10,
    avgHeartRate: 134,
    maxHeartRate: 149,
    totalCalories: 200,
  };
  encoder.onMesg(Profile.MesgNum.SESSION, sessionMesg);

  const activityMesg: ActivityMesg = {
    timestamp: endedAt,
    totalTimerTime: recordCount,
    numSessions: 1,
    type: "manual",
    event: "activity",
    eventType: "stop",
  };
  encoder.onMesg(Profile.MesgNum.ACTIVITY, activityMesg);

  const bytes = encoder.close();
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

describe("FIT viewer worker model", () => {
  beforeEach(() => {
    const buffer = buildActivityFit();
    parseFitFileForTest("activity.fit", buffer.byteLength, buffer);
  });

  it("builds a human-readable overview before exposing raw messages", () => {
    const buffer = buildActivityFit();
    const model = parseFitFileForTest(
      "activity.fit",
      buffer.byteLength,
      buffer,
    );

    expect(model.diagnostics.integrityPassed).toBe(true);
    expect(model.identity.type).toBe("activity");
    expect(model.identity.sport).toBe("running");
    expect(model.summary.records).toBe(RECORD_COUNT);
    expect(model.summary.distanceMeters).toBe((RECORD_COUNT - 1) * 10);
    expect(model.visualization.route3d).toHaveLength(RECORD_COUNT);
    expect(model.visualization.trends).toHaveLength(RECORD_COUNT);
    expect(model.visualization.route3d.at(-1)?.xM).toBeGreaterThan(
      model.visualization.route3d[0].xM,
    );
    expect(model.visualization.trends[1].speedMps).toBe(10);
    expect(model.groups.map((group) => group.key)).toEqual([
      "fileIdMesgs",
      "activityMesgs",
      "sessionMesgs",
      "recordMesgs",
    ]);
    expect(
      model.groups.find((group) => group.key === "recordMesgs"),
    ).toMatchObject({
      key: "recordMesgs",
      messageNumber: Profile.MesgNum.RECORD,
      profileDefined: true,
      count: RECORD_COUNT,
    });
    expect(model.diagnostics.sdkProfileVersion).toBe(
      `${Profile.version.major}.${Profile.version.minor}.${Profile.version.patch}`,
    );
  });

  it("returns stable 100-row pages for the message browser", () => {
    const firstPage = getFitPageForTest("recordMesgs", "", 1, 100);
    const secondPage = getFitPageForTest("recordMesgs", "", 2, 100);
    const finalPage = getFitPageForTest("recordMesgs", "", 3, 100);

    expect(firstPage.rows).toHaveLength(100);
    expect(secondPage.rows).toHaveLength(100);
    expect(finalPage.rows).toHaveLength(50);
    expect(firstPage.total).toBe(RECORD_COUNT);
    expect(firstPage.rows.at(-1)?.timestamp).not.toEqual(
      secondPage.rows[0]?.timestamp,
    );
  });

  it("searches within the selected message group and exports that group", () => {
    const result = getFitPageForTest("recordMesgs", "149", 1, 100);
    const csv = exportFitDataForTest("csv", "recordMesgs");

    expect(result.total).toBeGreaterThan(0);
    expect(
      result.rows.every((row) => JSON.stringify(row).includes("149")),
    ).toBe(true);
    expect(csv.fileName).toBe("activity.record.csv");
    expect(csv.mimeType).toContain("text/csv");
    expect(csv.content).toContain("heartRate");
  });

  it("keeps columns stable and exports fields first seen after row 1,000", () => {
    const buffer = buildActivityFit(1_201, true);
    parseFitFileForTest("long-activity.fit", buffer.byteLength, buffer);

    const firstPage = getFitPageForTest("recordMesgs", "", 1, 100);
    const finalPage = getFitPageForTest("recordMesgs", "", 13, 100);
    const csv = exportFitDataForTest("csv", "recordMesgs");

    expect(firstPage.fields.map((field) => field.key)).toContain("power");
    expect(finalPage.fields).toEqual(firstPage.fields);
    expect(finalPage.rows).toHaveLength(1);
    expect(csv.content.split("\n", 1)[0]).toContain("power");
  });

  it("maps field numbers only within their FIT message profile", () => {
    expect(describeFitFieldForTest("recordMesgs", "distance")).toMatchObject({
      key: "distance",
      number: 5,
      units: "m",
      source: "profile",
    });
    expect(describeFitFieldForTest("recordMesgs", "107")).toEqual({
      key: "107",
      number: 107,
      units: null,
      type: null,
      source: "unknown",
    });
    expect(describeFitFieldForTest("recordMesgs", "developerFields")).toEqual({
      key: "developerFields",
      number: null,
      units: null,
      type: null,
      source: "developer",
    });
  });

  it("keeps the official FIT Profile units for record metrics", () => {
    expect(describeFitFieldForTest("recordMesgs", "positionLat").units).toBe(
      "semicircles",
    );
    expect(describeFitFieldForTest("recordMesgs", "enhancedSpeed").units).toBe(
      "m/s",
    );
    expect(
      describeFitFieldForTest("recordMesgs", "enhancedAltitude").units,
    ).toBe("m");
    expect(describeFitFieldForTest("recordMesgs", "heartRate").units).toBe(
      "bpm",
    );
    expect(describeFitFieldForTest("recordMesgs", "power").units).toBe("watts");
    expect(describeFitFieldForTest("recordMesgs", "cadence").units).toBe("rpm");
    expect(
      describeFitFieldForTest("recordMesgs", "fractionalCadence").units,
    ).toBe("rpm");
    expect(describeFitFieldForTest("recordMesgs", "grade").units).toBe("%");
    expect(describeFitFieldForTest("recordMesgs", "temperature").units).toBe(
      "C",
    );
  });
});

it("expands late developer values and units in pages and CSV without changing decoded JSON", () => {
  const developerDataIdMesg: DeveloperDataIdMesg = {
    developerDataIndex: 0,
    applicationId: Array(16).fill(1),
    applicationVersion: 1,
  };
  const fieldDescriptionMesg: FieldDescriptionMesg = {
    developerDataIndex: 0,
    fieldDefinitionNumber: 0,
    fitBaseTypeId: 132,
    fieldName: 'Temp & "A"',
    units: "mm",
  };
  const second: FieldDescriptionMesg = {
    ...fieldDescriptionMesg,
    fieldDefinitionNumber: 1,
    units: "s",
  };
  const encoder = new Encoder({
    fieldDescriptions: {
      0: { developerDataIdMesg, fieldDescriptionMesg },
      1: { developerDataIdMesg, fieldDescriptionMesg: second },
    },
  });
  encoder.onMesg(Profile.MesgNum.FILE_ID, { type: "activity" } as FileIdMesg);
  encoder.onMesg(Profile.MesgNum.DEVELOPER_DATA_ID, developerDataIdMesg);
  encoder.onMesg(Profile.MesgNum.FIELD_DESCRIPTION, fieldDescriptionMesg);
  encoder.onMesg(Profile.MesgNum.FIELD_DESCRIPTION, second);
  encoder.onMesg(Profile.MesgNum.RECORD, { distance: 0 } as RecordMesg);
  encoder.onMesg(Profile.MesgNum.RECORD, {
    distance: 1,
    speed1s: [1, 2],
    developerFields: { 0: 0, 1: 81 },
  } as RecordMesg);
  const bytes = encoder.close();
  parseFitFileForTest(
    "dev.fit",
    bytes.length,
    bytes.slice().buffer as ArrayBuffer,
  );
  const page = getFitPageForTest("recordMesgs", "", 1, 1);
  expect(page.fields.at(-2)).toMatchObject({
    key: "developerFields.0",
    label: 'Temp & "A"',
    units: "mm",
    source: "developer",
  });
  expect(page.fields.at(-1)).toMatchObject({
    key: "developerFields.1",
    label: 'Temp & "A"',
    units: "s",
    source: "developer",
  });
  expect(page.rows[0]["developerFields.0"]).toBeUndefined();
  expect(
    getFitPageForTest("recordMesgs", "", 2, 1).rows[0]["developerFields.0"],
  ).toBe(0);
  expect(exportFitDataForTest("csv", "recordMesgs").content).toContain(
    '"[1,2]","0"',
  );
  expect(
    JSON.parse(exportFitDataForTest("json").content).messages.recordMesgs[1]
      .developerFields,
  ).toEqual({ 0: 0, 1: 81 });
});

it("writes the full timed activity and GPS track, refusing missing formats", () => {
  const buffer = buildActivityFit(1201, true);
  parseFitFileForTest("A&B <run>.fit", buffer.byteLength, buffer);
  const gpx = exportFitDataForTest("gpx").content;
  expect(gpx).toContain("A&amp;B &lt;run&gt;");
  expect(gpx.match(/<trkpt /g)).toHaveLength(1201);
  expect(gpx).toContain("<gpxtpx:hr>120</gpxtpx:hr>");
  const tcx = exportFitDataForTest("tcx").content;
  expect(tcx.match(/<Trackpoint>/g)).toHaveLength(1201);
  expect(tcx).toContain("<ns3:Watts>321</ns3:Watts>");
  const encoder = new Encoder();
  encoder.onMesg(Profile.MesgNum.FILE_ID, { type: "workout" } as FileIdMesg);
  const bytes = encoder.close();
  parseFitFileForTest(
    "workout.fit",
    bytes.length,
    bytes.slice().buffer as ArrayBuffer,
  );
  expect(() => exportFitDataForTest("gpx")).toThrow();
  expect(() => exportFitDataForTest("tcx")).toThrow();
});

it("does not connect or infer speed across a short timer pause", () => {
  const encoder = new Encoder();
  encoder.onMesg(Profile.MesgNum.FILE_ID, { type: "activity" } as FileIdMesg);
  const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, seconds));
  for (const [seconds, distance] of [
    [0, 0],
    [10, 20],
    [40, 30],
    [50, 50],
  ]) {
    if (seconds === 10 || seconds === 40)
      encoder.onMesg(Profile.MesgNum.EVENT, {
        timestamp: at(seconds),
        event: "timer",
        eventType: seconds === 10 ? "stopAll" : "start",
      } as EventMesg);
    encoder.onMesg(Profile.MesgNum.RECORD, {
      timestamp: at(seconds),
      distance,
    } as RecordMesg);
  }
  const bytes = encoder.close();
  const model = parseFitFileForTest(
    "paused.fit",
    bytes.length,
    bytes.slice().buffer as ArrayBuffer,
  );
  expect(model.visualization.trends[2]).toMatchObject({
    breakBefore: true,
    speedMps: 2,
  });
});

describe("viewer chart zoom", () => {
  it("uses original device rows within both axes and never modifies exports", () => {
    const buffer = buildActivityFit(2501);
    const model = parseFitFileForTest("chart.fit", buffer.byteLength, buffer);
    const json = exportFitDataForTest("json").content;
    const zoom = getChartWindowForTest({ axis: "elapsed", from: 501, to: 902 });
    const reverse = getChartWindowForTest({
      axis: "distance",
      from: 9.02,
      to: 5.01,
    });
    expect(zoom).toEqual(reverse);
    expect(zoom.map((p) => p.index)).toEqual(
      Array.from({ length: 402 }, (_, i) => i + 501),
    );
    expect(
      zoom.some(
        (p) => !model.visualization.trends.some((t) => t.index === p.index),
      ),
    ).toBe(true);
    expect(zoom[1]).toMatchObject({
      distanceM: 5020,
      elapsedSec: 502,
      heartRateBpm: 142,
    });
    expect(
      getChartWindowForTest({ axis: "index", from: 505, to: 508 }),
    ).toEqual(zoom.slice(3, 7));
    expect(
      getChartWindowForTest({ axis: "elapsed", from: 0.1, to: 0.3 }),
    ).toEqual([]);
    expect(exportFitDataForTest("json").content).toEqual(json);
  });
});
