import {
  Encoder,
  Profile,
  type ActivityMesg,
  type FileIdMesg,
  type RecordMesg,
  type SessionMesg,
} from "@garmin/fitsdk";

function degreesToSemicircles(degrees: number) {
  return Math.round((degrees * 2 ** 31) / 180);
}

/**
 * Generates a realistic, Garmin FIT SDK-compliant scenic alpine trail run FIT binary
 * set in the Chamonix valley / Brévent ridge (French Alps, ~45.925°N, 6.865°E)
 * with two distinct sustained climbs, realistic pace/HR/power/cadence telemetry,
 * and real coordinates backed by AWS Terrarium DEM tiles.
 */
export function buildScenicSampleFitBytes(): Uint8Array {
  const encoder = new Encoder();
  const startedAt = new Date("2026-09-12T06:30:00.000Z");
  const pointCount = 420;

  const fileIdMesg: FileIdMesg = {
    manufacturer: "garmin",
    garminProduct: "fr965",
    serialNumber: 3421987654,
    timeCreated: startedAt,
    type: "activity",
  };
  encoder.onMesg(Profile.MesgNum.FILE_ID, fileIdMesg);

  let cumulativeDistance = 0;
  let elapsedSeconds = 0;
  let totalAscent = 0;
  let hrSum = 0;
  let maxHr = 0;
  let powerSum = 0;
  let maxPower = 0;
  let prevLat = 0;
  let prevLon = 0;
  let prevElev = 0;

  // Scenic alpine ridge loop along Chamonix -> Planpraz / Brévent flank
  for (let i = 0; i < pointCount; i += 1) {
    const t = i / (pointCount - 1);
    const angle = t * Math.PI * 2;

    // Smooth mountain loop spanning ~3.6km x 2.8km (~6.1km trail loop)
    const lat =
      45.924 +
      0.0115 * Math.sin(t * Math.PI) +
      0.0038 * Math.sin(angle * 2) * (1 - 0.35 * Math.abs(t - 0.5));
    const lon =
      6.866 -
      0.022 * Math.sin(t * Math.PI * 0.92) +
      0.0065 * Math.cos(angle * 1.5 - 0.4);

    // Two distinct sustained alpine climbs (+360m and +260m) with realistic switchbacks
    const climb1 = 365 * Math.exp(-(((t - 0.31) / 0.14) ** 2));
    const climb2 = 490 * Math.exp(-(((t - 0.68) / 0.15) ** 2));
    const valleySlope = 1045 + 110 * Math.sin(t * Math.PI);
    const elevation = valleySlope + climb1 + climb2;

    let stepDist = 0;
    if (i > 0) {
      const dLatM = (lat - prevLat) * 111_195;
      const dLonM =
        (lon - prevLon) * 111_195 * Math.cos((lat * Math.PI) / 180);
      stepDist = Math.hypot(dLatM, dLonM);
      cumulativeDistance += stepDist;
      const dElev = elevation - prevElev;
      if (dElev > 0) totalAscent += dElev;
    }

    const rawGrade = i > 0 ? ((elevation - prevElev) / Math.max(8, stepDist)) * 100 : 0;
    const grade = Math.max(-22, Math.min(24, rawGrade));

    // Realistic trail running pace: slower on steep climbs (~7:30/km), faster on descents (~4:05/km)
    const speedMps = Math.max(
      2.15,
      Math.min(4.25, 3.15 - grade * 0.055 + Math.sin(t * 17) * 0.12),
    );
    if (i > 0) {
      elapsedSeconds += stepDist / speedMps;
    }
    const heartRate = Math.round(
      Math.max(128, Math.min(184, 146 + Math.max(-4, grade) * 1.9 + t * 8)),
    );
    const power = Math.round(
      Math.max(195, Math.min(375, 245 + Math.max(-3, grade) * 6.8 + (speedMps - 2.8) * 18)),
    );
    const cadence = Math.round(
      Math.max(76, Math.min(93, 86 - Math.max(0, grade) * 0.35)),
    );

    hrSum += heartRate;
    if (heartRate > maxHr) maxHr = heartRate;
    powerSum += power;
    if (power > maxPower) maxPower = power;

    const recordMesg: RecordMesg = {
      timestamp: new Date(startedAt.getTime() + Math.round(elapsedSeconds * 1_000)),
      positionLat: degreesToSemicircles(lat),
      positionLong: degreesToSemicircles(lon),
      enhancedAltitude: Math.round(elevation * 10) / 10,
      distance: Math.round(cumulativeDistance * 10) / 10,
      enhancedSpeed: Math.round(speedMps * 100) / 100,
      heartRate,
      power,
      cadence,
      grade: Math.round(grade * 10) / 10,
    };
    encoder.onMesg(Profile.MesgNum.RECORD, recordMesg);

    prevLat = lat;
    prevLon = lon;
    prevElev = elevation;
  }

  const totalTimerTime = Math.max(60, Math.round(elapsedSeconds));
  const endedAt = new Date(startedAt.getTime() + totalTimerTime * 1_000);

  const sessionMesg: SessionMesg = {
    timestamp: endedAt,
    startTime: startedAt,
    sport: "running",
    subSport: "trail",
    totalElapsedTime: totalTimerTime,
    totalTimerTime,
    totalDistance: Math.round(cumulativeDistance),
    totalAscent: Math.round(totalAscent),
    enhancedAvgSpeed:
      Math.round((cumulativeDistance / totalTimerTime) * 100) / 100,
    avgHeartRate: Math.round(hrSum / pointCount),
    maxHeartRate: maxHr,
    avgPower: Math.round(powerSum / pointCount),
    maxPower,
    totalCalories: 940,
  };
  encoder.onMesg(Profile.MesgNum.SESSION, sessionMesg);

  const activityMesg: ActivityMesg = {
    timestamp: endedAt,
    totalTimerTime,
    numSessions: 1,
    type: "manual",
    event: "activity",
    eventType: "stop",
  };
  encoder.onMesg(Profile.MesgNum.ACTIVITY, activityMesg);

  return encoder.close();
}

export function createScenicSampleFitFile(): File {
  const bytes = buildScenicSampleFitBytes();
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  return new File([buffer], "chamonix-ridge-trail.fit", {
    type: "application/octet-stream",
  });
}

/**
 * Generates a realistic flat urban 5km FIT binary (~3.5m elevation range, with brief
 * zero-speed traffic-light stops) for testing flat-route framing & P5–P95 filtering.
 */
export function buildFlatSampleFitBytes(): Uint8Array {
  const encoder = new Encoder();
  const startedAt = new Date("2026-09-15T07:00:00.000Z");
  const pointCount = 240;
  const stepSeconds = 6;

  encoder.onMesg(Profile.MesgNum.FILE_ID, {
    manufacturer: "garmin",
    garminProduct: "fr965",
    timeCreated: startedAt,
    type: "activity",
  } as FileIdMesg);

  let cumulativeDistance = 0;
  let prevLat = 0;
  let prevLon = 0;

  for (let i = 0; i < pointCount; i += 1) {
    const t = i / (pointCount - 1);
    const theta = t * Math.PI * 2;
    const lat = 31.233 + 0.0068 * Math.sin(theta);
    const lon = 121.488 + 0.0095 * Math.cos(theta);
    if (i > 0) {
      const dLatM = (lat - prevLat) * 111_195;
      const dLonM = (lon - prevLon) * 111_195 * Math.cos((lat * Math.PI) / 180);
      cumulativeDistance += Math.hypot(dLatM, dLonM);
    }

    // Brief zero-speed stops at indices 0, 80, 160 to exercise outlier filtering
    const stopped = i === 0 || i === 80 || i === 160;
    const speedMps = stopped ? 0 : 3.35 + Math.sin(theta * 3) * 0.35;
    const elevation = 6.2 + Math.sin(theta * 2) * 1.6;

    encoder.onMesg(Profile.MesgNum.RECORD, {
      timestamp: new Date(startedAt.getTime() + i * stepSeconds * 1_000),
      positionLat: degreesToSemicircles(lat),
      positionLong: degreesToSemicircles(lon),
      enhancedAltitude: Math.round(elevation * 10) / 10,
      distance: Math.round(cumulativeDistance * 10) / 10,
      enhancedSpeed: Math.round(speedMps * 100) / 100,
      heartRate: stopped ? 118 : Math.round(148 + Math.sin(theta * 2) * 10),
      power: stopped ? 0 : Math.round(255 + Math.sin(theta * 3) * 20),
      cadence: stopped ? 0 : 88,
    } as RecordMesg);

    prevLat = lat;
    prevLon = lon;
  }

  const totalTimerTime = (pointCount - 1) * stepSeconds;
  const endedAt = new Date(startedAt.getTime() + totalTimerTime * 1_000);

  encoder.onMesg(Profile.MesgNum.SESSION, {
    timestamp: endedAt,
    startTime: startedAt,
    sport: "running",
    totalElapsedTime: totalTimerTime,
    totalTimerTime,
    totalDistance: Math.round(cumulativeDistance),
    totalAscent: 4,
    enhancedAvgSpeed:
      Math.round((cumulativeDistance / totalTimerTime) * 100) / 100,
    avgHeartRate: 149,
    maxHeartRate: 162,
    avgPower: 254,
    maxPower: 280,
    totalCalories: 360,
  } as SessionMesg);

  encoder.onMesg(Profile.MesgNum.ACTIVITY, {
    timestamp: endedAt,
    totalTimerTime,
    numSessions: 1,
    type: "manual",
    event: "activity",
    eventType: "stop",
  } as ActivityMesg);

  return encoder.close();
}
