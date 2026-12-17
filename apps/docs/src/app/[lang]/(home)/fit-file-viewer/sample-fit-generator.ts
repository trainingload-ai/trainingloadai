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
 * Hand-crafted organic trail waypoints along the Aiguilles Rouges / Brévent–Flégère
 * flank above Chamonix (French Alps, ~45.93°N–45.97°N, 6.84°E–6.90°E) where AWS
 * Terrarium DEM provides dramatic alpine ridges and valleys.
 * Format: [lat, lon, elevationM] — modeled as a natural trailhead spur + irregular
 * mountain loop with switchbacks and 3 distinct climbs (~18.8 km, ~980 m gain).
 */
const ALPINE_TRAIL_WAYPOINTS: ReadonlyArray<readonly [number, number, number]> = [
  // Trailhead spur (Chamonix valley floor, Les Praz)
  [45.9368, 6.8868, 1068],
  [45.9384, 6.8842, 1094],
  [45.9401, 6.8819, 1138],
  [45.9412, 6.8794, 1192],
  // Climb 1: forest switchbacks up toward La Flégère lower bench (+235 m)
  [45.9404, 6.8768, 1236],
  [45.9421, 6.8744, 1288],
  [45.9442, 6.8758, 1344],
  [45.9462, 6.8731, 1378],
  // Brief rolling balcony traverse + slight dip across torrent gully
  [45.9478, 6.8698, 1352],
  [45.9489, 6.8661, 1318],
  [45.9476, 6.8622, 1304],
  [45.9459, 6.8588, 1326],
  // Climb 2: sustained alpine switchbacks climbing Planpraz -> Col du Brévent (+520 m)
  [45.9442, 6.8554, 1388],
  [45.9457, 6.8518, 1446],
  [45.9438, 6.8486, 1512],
  [45.9461, 6.8462, 1584],
  [45.9488, 6.8479, 1652],
  [45.9514, 6.8451, 1734],
  [45.9539, 6.8474, 1806],
  [45.9562, 6.8506, 1848],
  // High alpine ridge traverse with natural saddle drop
  [45.9581, 6.8548, 1812],
  [45.9596, 6.8594, 1744],
  [45.9584, 6.8639, 1692],
  [45.9602, 6.8682, 1668],
  // Climb 3: punchy steep pitch to Lac Blanc overlook high point (+245 m, summit 1,918 m)
  [45.9624, 6.8716, 1742],
  [45.9648, 6.8744, 1824],
  [45.9669, 6.8778, 1886],
  [45.9658, 6.8819, 1918],
  // Technical ridge descent + sweeping hairpins back to the valley spur
  [45.9631, 6.8856, 1842],
  [45.9602, 6.8884, 1756],
  [45.9574, 6.8861, 1664],
  [45.9548, 6.8898, 1572],
  [45.9519, 6.8919, 1484],
  [45.9491, 6.8894, 1398],
  [45.9464, 6.8921, 1316],
  [45.9438, 6.8896, 1244],
  [45.9416, 6.8878, 1182],
  [45.9394, 6.8886, 1126],
  [45.9374, 6.8874, 1076],
  [45.9368, 6.8868, 1068],
];

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number) {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/**
 * Generates a realistic, Garmin FIT SDK-compliant alpine trail run FIT binary
 * (`aiguilles-rouges-loop.fit`) with an organic irregular switchback trail shape,
 * 3 distinct climbs, real Chamonix alpine coordinates backed by AWS Terrarium DEM,
 * and physically consistent pace/HR/power/cadence telemetry.
 */
export function buildScenicSampleFitBytes(): Uint8Array {
  const encoder = new Encoder();
  const startedAt = new Date("2026-10-03T07:10:00.000Z");

  const fileIdMesg: FileIdMesg = {
    manufacturer: "garmin",
    garminProduct: "fr965",
    serialNumber: 3421987654,
    timeCreated: startedAt,
    type: "activity",
  };
  encoder.onMesg(Profile.MesgNum.FILE_ID, fileIdMesg);

  // Densify organic waypoints with Catmull-Rom + subtle natural trail micro-meander
  const rawTrack: Array<{ lat: number; lon: number; elev: number }> = [];
  const segments = ALPINE_TRAIL_WAYPOINTS.length - 1;
  const stepsPerSeg = 14;

  for (let s = 0; s < segments; s += 1) {
    const p0 = ALPINE_TRAIL_WAYPOINTS[Math.max(0, s - 1)];
    const p1 = ALPINE_TRAIL_WAYPOINTS[s];
    const p2 = ALPINE_TRAIL_WAYPOINTS[s + 1];
    const p3 = ALPINE_TRAIL_WAYPOINTS[Math.min(segments, s + 2)];
    const count = s === segments - 1 ? stepsPerSeg + 1 : stepsPerSeg;

    for (let k = 0; k < count; k += 1) {
      const t = k / stepsPerSeg;
      const globalT = (s + t) / segments;
      // Subtle deterministic organic trail texture (never periodic/cartoonish)
      const jitterLat =
        (Math.sin(globalT * 97.3) * 0.00018 + Math.cos(globalT * 211.7) * 0.00009) *
        Math.sin(globalT * Math.PI);
      const jitterLon =
        (Math.cos(globalT * 83.1) * 0.00024 + Math.sin(globalT * 179.3) * 0.00011) *
        Math.sin(globalT * Math.PI);
      const jitterElev = Math.sin(globalT * 131.5) * 3.2;

      rawTrack.push({
        lat: catmullRom(p0[0], p1[0], p2[0], p3[0], t) + jitterLat,
        lon: catmullRom(p0[1], p1[1], p2[1], p3[1], t) + jitterLon,
        elev: catmullRom(p0[2], p1[2], p2[2], p3[2], t) + jitterElev,
      });
    }
  }

  let cumulativeDistance = 0;
  let elapsedSeconds = 0;
  let totalAscent = 0;
  let hrSum = 0;
  let maxHr = 0;
  let powerSum = 0;
  let maxPower = 0;

  for (let i = 0; i < rawTrack.length; i += 1) {
    const pt = rawTrack[i];
    const prev = i > 0 ? rawTrack[i - 1] : pt;
    let stepDist = 0;
    if (i > 0) {
      const dLatM = (pt.lat - prev.lat) * 111_195;
      const dLonM =
        (pt.lon - prev.lon) * 111_195 * Math.cos((pt.lat * Math.PI) / 180);
      stepDist = Math.hypot(dLatM, dLonM);
      cumulativeDistance += stepDist;
      const dElev = pt.elev - prev.elev;
      if (dElev > 0) totalAscent += dElev;
    }

    const rawGrade =
      i > 0 ? ((pt.elev - prev.elev) / Math.max(8, stepDist)) * 100 : 0;
    const grade = Math.max(-24, Math.min(26, rawGrade));

    // Realistic mountain trail pace: slower on steep climbs (~8:10/km), brisk on descents (~4:20/km)
    const speedMps = Math.max(
      1.95,
      Math.min(
        4.05,
        2.95 - grade * 0.052 + Math.sin(i * 0.13) * 0.11,
      ),
    );
    if (i > 0) {
      elapsedSeconds += stepDist / speedMps;
    }

    const progress = i / Math.max(1, rawTrack.length - 1);
    const heartRate = Math.round(
      Math.max(
        130,
        Math.min(184, 148 + Math.max(-5, grade) * 1.75 + progress * 9),
      ),
    );
    const power = Math.round(
      Math.max(
        185,
        Math.min(
          375,
          242 + Math.max(-4, grade) * 6.4 + (speedMps - 2.7) * 16,
        ),
      ),
    );
    const cadence = Math.round(
      Math.max(74, Math.min(92, 85 - Math.max(0, grade) * 0.35)),
    );

    hrSum += heartRate;
    if (heartRate > maxHr) maxHr = heartRate;
    powerSum += power;
    if (power > maxPower) maxPower = power;

    const recordMesg: RecordMesg = {
      timestamp: new Date(
        startedAt.getTime() + Math.round(elapsedSeconds * 1_000),
      ),
      positionLat: degreesToSemicircles(pt.lat),
      positionLong: degreesToSemicircles(pt.lon),
      enhancedAltitude: Math.round(pt.elev * 10) / 10,
      distance: Math.round(cumulativeDistance * 10) / 10,
      enhancedSpeed: Math.round(speedMps * 100) / 100,
      heartRate,
      power,
      cadence,
      grade: Math.round(grade * 10) / 10,
    };
    encoder.onMesg(Profile.MesgNum.RECORD, recordMesg);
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
    avgHeartRate: Math.round(hrSum / rawTrack.length),
    maxHeartRate: maxHr,
    avgPower: Math.round(powerSum / rawTrack.length),
    maxPower,
    totalCalories: 1380,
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
  return new File([buffer], "aiguilles-rouges-loop.fit", {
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
      const dLonM =
        (lon - prevLon) * 111_195 * Math.cos((lat * Math.PI) / 180);
      cumulativeDistance += Math.hypot(dLatM, dLonM);
    }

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
