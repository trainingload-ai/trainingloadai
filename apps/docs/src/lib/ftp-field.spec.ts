import { describe, expect, it } from "vitest";
import {
  ALLEN_COGGAN_FTP_CATEGORIES,
  allenCogganCategoryForWkg,
  bodyMassLimits,
  bodyMassToKilograms,
  buildFtpCalculatorSearch,
  buildFtpFieldSearch,
  cogganZones,
  eftpDurationMultiplier,
  estimateFieldFtp,
  estimateSingleEffortEftp,
  estimateTwoPointCriticalPower,
  formatCanonicalMass,
  formatDisplayMass,
  ftpWattsPerKg,
  ftpWkgBand,
  kilogramsToPounds,
  parseFtpEftpQuery,
  parseFtpFieldQuery,
  poundsToKilograms,
} from "./ftp-field";

describe("estimateFieldFtp", () => {
  it("applies the four field-test multipliers", () => {
    expect(estimateFieldFtp(250, "20MIN")).toBe(238);
    expect(estimateFieldFtp(300, "RAMP")).toBe(225);
    expect(estimateFieldFtp(280, "2X8")).toBe(252);
    expect(estimateFieldFtp(240, "60MIN")).toBe(240);
  });

  it("rounds the typed average before the factor", () => {
    expect(estimateFieldFtp(250.4, "20MIN")).toBe(238);
    expect(estimateFieldFtp(199.6, "20MIN")).toBe(190);
  });

  it("rejects empty, zero, negative, and extreme power", () => {
    expect(estimateFieldFtp(0, "20MIN")).toBeNull();
    expect(estimateFieldFtp(-10, "RAMP")).toBeNull();
    expect(estimateFieldFtp(Number.NaN, "60MIN")).toBeNull();
    expect(estimateFieldFtp(2001, "2X8")).toBeNull();
    expect(estimateFieldFtp(2000, "60MIN")).toBe(2000);
  });
});

describe("ftp W/kg bands", () => {
  it("uses FTP watts, not a ranking table", () => {
    expect(ftpWattsPerKg(238, 70)).toBeCloseTo(3.4, 5);
    expect(ftpWkgBand(3.4)).toBe("club");
  });

  it("cuts at 2.5, 3.5, and 4.5 W/kg", () => {
    expect(ftpWkgBand(2.49)).toBe("recreational");
    expect(ftpWkgBand(2.5)).toBe("club");
    expect(ftpWkgBand(3.49)).toBe("club");
    expect(ftpWkgBand(3.5)).toBe("strong_club");
    expect(ftpWkgBand(4.49)).toBe("strong_club");
    expect(ftpWkgBand(4.5)).toBe("competitive");
  });

  it("ignores weight outside 30–200 kg", () => {
    expect(ftpWattsPerKg(238, 29)).toBeNull();
    expect(ftpWattsPerKg(238, 201)).toBeNull();
    expect(ftpWattsPerKg(238, 30)).toBeCloseTo(238 / 30, 5);
    expect(ftpWattsPerKg(0, 70)).toBeNull();
  });
});

describe("ftp field query", () => {
  it("round-trips power, weight, and a non-default protocol", () => {
    const search = buildFtpFieldSearch("", {
      protocol: "RAMP",
      power: "300",
      weight: "70",
    });
    expect(search).toBe("?protocol=RAMP&power=300&weight=70");
    expect(parseFtpFieldQuery(search)).toEqual({
      protocol: "RAMP",
      power: "300",
      weight: "70",
      units: "metric",
    });
  });

  it("omits the default 20-minute protocol and blank fields", () => {
    expect(
      buildFtpFieldSearch("?utm=1", {
        protocol: "20MIN",
        power: "250",
        weight: "",
      }),
    ).toBe("?utm=1&power=250");
    expect(parseFtpFieldQuery("?power=250&weight=70")).toEqual({
      protocol: null,
      power: "250",
      weight: "70",
      units: "metric",
    });
  });

  it("keeps imperial as a display flag and still stores kilograms", () => {
    const search = buildFtpFieldSearch("?utm=1", {
      protocol: "60MIN",
      power: "300",
      weight: "70",
      units: "imperial",
    });
    expect(search).toBe("?utm=1&protocol=60MIN&power=300&weight=70&units=imperial");
    expect(parseFtpFieldQuery(search).units).toBe("imperial");
    expect(parseFtpFieldQuery("?units=nope").units).toBe("metric");
  });

  it("ignores junk query values", () => {
    expect(parseFtpFieldQuery("?protocol=nope&power=12watts&weight=.")).toEqual({
      protocol: null,
      power: null,
      weight: null,
      units: "metric",
    });
  });

  it("round-trips eFTP single-effort state while preserving unrelated params", () => {
    const search = buildFtpCalculatorSearch("?model=friel&protocol=RAMP&power=300", {
      tab: "eftp",
      protocol: "RAMP",
      power: "300",
      weight: "70",
      units: "metric",
      eftpMode: "single",
      eftpDuration: "20",
      eftpPower: "260",
      cpShortDuration: "3",
      cpShortPower: "360",
      cpLongDuration: "12",
      cpLongPower: "275",
    });
    expect(search).toBe("?model=friel&tab=eftp&eftpMin=20&eftpPower=260&weight=70");
    expect(parseFtpEftpQuery(search)).toEqual({
      tab: "eftp",
      mode: "single",
      duration: "20",
      power: "260",
      shortDuration: null,
      shortPower: null,
      longDuration: null,
      longPower: null,
    });
    expect(parseFtpFieldQuery(search)).toEqual({
      protocol: null,
      power: null,
      weight: "70",
      units: "metric",
    });
  });

  it("round-trips eFTP 2-point CP state and imperial units", () => {
    const search = buildFtpCalculatorSearch("?tab=eftp&eftpMin=12&eftpPower=275", {
      tab: "eftp",
      protocol: "20MIN",
      power: "",
      weight: "70",
      units: "imperial",
      eftpMode: "twoPoint",
      eftpDuration: "12",
      eftpPower: "275",
      cpShortDuration: "3",
      cpShortPower: "380",
      cpLongDuration: "15",
      cpLongPower: "280",
    });
    expect(search).toBe(
      "?tab=eftp&eftpMode=cp&cpT1=3&cpP1=380&cpT2=15&cpP2=280&weight=70&units=imperial",
    );
    expect(parseFtpEftpQuery(search)).toEqual({
      tab: "eftp",
      mode: "twoPoint",
      duration: null,
      power: null,
      shortDuration: "3",
      shortPower: "380",
      longDuration: "15",
      longPower: "280",
    });
    expect(parseFtpFieldQuery(search).units).toBe("imperial");
    expect(parseFtpFieldQuery(search).weight).toBe("70");
  });

  it("clears eFTP params and keeps field-tab URLs backward-compatible", () => {
    const search = buildFtpCalculatorSearch(
      "?utm=1&tab=eftp&eftpMode=cp&cpT1=3&cpP1=380&cpT2=15&cpP2=280&weight=70",
      {
        tab: "field",
        protocol: "RAMP",
        power: "300",
        weight: "70",
        units: "metric",
        eftpMode: "twoPoint",
        eftpDuration: "12",
        eftpPower: "275",
        cpShortDuration: "3",
        cpShortPower: "380",
        cpLongDuration: "15",
        cpLongPower: "280",
      },
    );
    expect(search).toBe("?utm=1&protocol=RAMP&power=300&weight=70");
    expect(parseFtpEftpQuery(search).tab).toBeNull();
  });
});

describe("body mass units", () => {
  it("converts 70 kg to 154.3 lb and back inside one decimal", () => {
    expect(formatDisplayMass(kilogramsToPounds(70))).toBe("154.3");
    expect(formatDisplayMass(poundsToKilograms(154.3))).toBe("70");
    expect(formatCanonicalMass(bodyMassToKilograms(154.3, "imperial"))).toBe("69.99");
    expect(bodyMassToKilograms(70, "metric")).toBe(70);
  });

  it("limits pounds to the 1-decimal values inside 30–200 kg", () => {
    expect(bodyMassLimits("metric")).toEqual({ min: 30, max: 200 });
    expect(bodyMassLimits("imperial")).toEqual({ min: 66.2, max: 440.9 });
    expect(bodyMassToKilograms(66.2, "imperial")).toBeGreaterThanOrEqual(30);
    expect(bodyMassToKilograms(440.9, "imperial")).toBeLessThanOrEqual(200);
  });
});

describe("Allen & Coggan FTP categories", () => {
  it("lists Untrained through Superior with men's example watts", () => {
    expect(ALLEN_COGGAN_FTP_CATEGORIES.map((row) => row.id)).toEqual([
      "untrained",
      "fair",
      "good",
      "excellent",
      "superior",
    ]);
    expect(ALLEN_COGGAN_FTP_CATEGORIES[0]).toEqual({
      id: "untrained",
      men: "< 2.23",
      women: "< 1.90",
      w65: "< 145 W",
      w70: "< 156 W",
      w75: "< 167 W",
    });
    expect(ALLEN_COGGAN_FTP_CATEGORIES.at(-1)?.men).toBe("≥ 5.05");
    expect(ALLEN_COGGAN_FTP_CATEGORIES.at(-1)?.w75).toBe("379+ W");
  });

  it("places 3.40 W/kg in Good for men and Excellent for women", () => {
    expect(allenCogganCategoryForWkg(3.4, "men")).toBe("good");
    expect(allenCogganCategoryForWkg(3.4, "women")).toBe("excellent");
    expect(allenCogganCategoryForWkg(0, "men")).toBeNull();
  });
});

describe("cogganZones", () => {
  it("builds seven zones from FTP with Coggan percents", () => {
    expect(cogganZones(200)).toEqual([
      { id: "z1", percentLabel: "<55", minWatts: null, maxWatts: 110 },
      { id: "z2", percentLabel: "56–75", minWatts: 112, maxWatts: 150 },
      { id: "z3", percentLabel: "76–90", minWatts: 152, maxWatts: 180 },
      { id: "z4", percentLabel: "91–105", minWatts: 182, maxWatts: 210 },
      { id: "z5", percentLabel: "106–120", minWatts: 212, maxWatts: 240 },
      { id: "z6", percentLabel: "121–150", minWatts: 242, maxWatts: 300 },
      { id: "z7", percentLabel: ">150", minWatts: 300, maxWatts: null },
    ]);
  });

  it("returns null without a positive FTP", () => {
    expect(cogganZones(0)).toBeNull();
    expect(cogganZones(Number.NaN)).toBeNull();
  });
});

describe("estimateSingleEffortEftp", () => {
  it("computes expected multipliers at 5m, 12m, 20m, 40m, and clamps 60m to 1.00", () => {
    expect(eftpDurationMultiplier(5)).toBeCloseTo(0.8736, 3);
    expect(eftpDurationMultiplier(12)).toBeCloseTo(0.9247, 3);
    expect(eftpDurationMultiplier(20)).toBeCloseTo(0.956, 3);
    expect(eftpDurationMultiplier(40)).toBe(1);
    expect(eftpDurationMultiplier(60)).toBe(1);
  });

  it("estimates rounded eFTP from power and duration", () => {
    expect(estimateSingleEffortEftp(300, 5)?.eftp).toBe(262);
    expect(estimateSingleEffortEftp(275, 12)?.eftp).toBe(254);
    expect(estimateSingleEffortEftp(250, 20)?.eftp).toBe(239);
    expect(estimateSingleEffortEftp(240, 40)?.eftp).toBe(240);
    expect(estimateSingleEffortEftp(240, 60)?.eftp).toBe(240);
  });

  it("rejects out-of-range durations and powers", () => {
    expect(eftpDurationMultiplier(2.9)).toBeNull();
    expect(eftpDurationMultiplier(61)).toBeNull();
    expect(eftpDurationMultiplier(Number.NaN)).toBeNull();
    expect(estimateSingleEffortEftp(0, 12)).toBeNull();
    expect(estimateSingleEffortEftp(-50, 12)).toBeNull();
    expect(estimateSingleEffortEftp(2001, 12)).toBeNull();
    expect(estimateSingleEffortEftp(275, 2)).toBeNull();
    expect(estimateSingleEffortEftp(275, 65)).toBeNull();
  });
});

describe("estimateTwoPointCriticalPower", () => {
  it("computes CP and W' from two valid maximal efforts", () => {
    const result = estimateTwoPointCriticalPower(3, 360, 12, 275);
    expect(result).toEqual({
      ok: true,
      cp: 247,
      wPrimeJ: 20400,
      wPrimeKj: 20.4,
    });
  });

  it("enforces physiological guardrails on duration order, power order, and non-positive CP", () => {
    expect(estimateTwoPointCriticalPower(12, 300, 12, 260)).toEqual({
      ok: false,
      error: "duration_order",
    });
    expect(estimateTwoPointCriticalPower(15, 300, 10, 260)).toEqual({
      ok: false,
      error: "duration_order",
    });
    expect(estimateTwoPointCriticalPower(3, 270, 12, 270)).toEqual({
      ok: false,
      error: "power_order",
    });
    expect(estimateTwoPointCriticalPower(3, 250, 12, 280)).toEqual({
      ok: false,
      error: "power_order",
    });
    // Steep drop yields negative CP: (250*5 - 500*3) / 2 = -125 W
    expect(estimateTwoPointCriticalPower(3, 500, 5, 250)).toEqual({
      ok: false,
      error: "non_positive_cp",
    });
  });

  it("rejects invalid or non-finite inputs", () => {
    expect(estimateTwoPointCriticalPower(0, 360, 12, 275)).toEqual({
      ok: false,
      error: "invalid_duration",
    });
    expect(estimateTwoPointCriticalPower(3, 360, 200, 275)).toEqual({
      ok: false,
      error: "invalid_duration",
    });
    expect(estimateTwoPointCriticalPower(3, 0, 12, 275)).toEqual({
      ok: false,
      error: "invalid_power",
    });
    expect(estimateTwoPointCriticalPower(3, 2500, 12, 275)).toEqual({
      ok: false,
      error: "invalid_power",
    });
    expect(estimateTwoPointCriticalPower(Number.NaN, 360, 12, 275)).toEqual({
      ok: false,
      error: "invalid_duration",
    });
  });
});
