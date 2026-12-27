import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  KNOWN_METRIC_SOURCE_LABEL_KEYS,
  getDefaultMetricEffectiveDate,
  mapFitnessMetricEffectiveRows,
  metricSourceLabelKey,
  normalizeMetricOriginProvider,
} from "./user-profile-metric-model";

const EXPECTED_SOURCE_LABEL_KEYS = [
  "manual",
  "auto",
  "monthly_baseline",
  "imported",
  "intervals_icu",
  "apple_health",
  "garmin",
  "coros",
  "polar",
  "strava",
  "wahoo",
  "suunto",
  "unknown",
] as const;

describe("getDefaultMetricEffectiveDate", () => {
  it("defaults new manual baselines to today instead of 1970-01-01", () => {
    const today = new Date().toISOString().slice(0, 10);
    expect(getDefaultMetricEffectiveDate(false)).toBe(today);
    expect(getDefaultMetricEffectiveDate(true)).toBe(today);
    expect(getDefaultMetricEffectiveDate(false)).not.toBe("1970-01-01");
  });
});

describe("mapFitnessMetricEffectiveRows", () => {
  it("prefers the server calendar date over the UTC timestamp date", () => {
    expect(
      mapFitnessMetricEffectiveRows([
        {
          recordedAt: "2026-08-03T16:00:00.000Z",
          effectiveDate: "2026-08-04",
          value: 173,
          source: "AUTO",
        },
      ]),
    ).toEqual([
      {
        effectiveDate: "2026-08-04",
        value: "173",
        source: "AUTO",
        editable: undefined,
        sourceInfo: null,
      },
    ]);
  });
});

describe("metricSourceLabelKey and KNOWN_METRIC_SOURCE_LABEL_KEYS", () => {
  it("exposes all 13 canonical source label keys", () => {
    expect(Array.from(KNOWN_METRIC_SOURCE_LABEL_KEYS).sort()).toEqual(
      [...EXPECTED_SOURCE_LABEL_KEYS].sort(),
    );
  });

  it("gives explicit USER_MANUAL top precedence over originProvider and monthly-health-baseline:*", () => {
    expect(
      metricSourceLabelKey(
        {
          changeSource: "USER_MANUAL",
          originProvider: "garmin",
        },
        "MANUAL",
      ),
    ).toBe("manual");

    expect(
      metricSourceLabelKey(
        {
          changeSource: "USER_MANUAL",
          originExternalId: "monthly-health-baseline:2026-12:RESTING_HR",
        },
        "MANUAL",
      ),
    ).toBe("manual");
  });

  it("prioritizes monthly-health-baseline:* over AUTO, SYSTEM_CALCULATED, and provider fields", () => {
    expect(
      metricSourceLabelKey(
        {
          changeSource: "SYSTEM_CALCULATED",
          originProvider: null,
          originExternalId: "monthly-health-baseline:2026-12:RESTING_HR",
        },
        "AUTO",
      ),
    ).toBe("monthly_baseline");

    expect(
      metricSourceLabelKey({
        changeSource: "SYSTEM_CALCULATED",
        originProvider: "apple_health",
        originExternalId: "monthly-health-baseline:2026-12:WEIGHT",
      }),
    ).toBe("monthly_baseline");
  });

  it("normalizes all supported third-party originProvider values and naming variants", () => {
    const cases: Array<[string, string]> = [
      ["apple_health", "apple_health"],
      ["apple-health", "apple_health"],
      ["APPLE_HEALTH", "apple_health"],
      ["healthkit", "apple_health"],
      ["garmin", "garmin"],
      ["garmin_connect", "garmin"],
      ["garmin-fit", "garmin"],
      ["GARMIN_PERSONAL_API", "garmin"],
      ["coros", "coros"],
      ["coros_mcp", "coros"],
      ["intervals_icu", "intervals_icu"],
      ["intervals-icu", "intervals_icu"],
      ["intervals.icu", "intervals_icu"],
      ["polar", "polar"],
      ["polar-flow", "polar"],
      ["strava", "strava"],
      ["wahoo", "wahoo"],
      ["wahoo_fitness", "wahoo"],
      ["suunto", "suunto"],
      ["suunto-app", "suunto"],
      ["upload", "imported"],
    ];

    for (const [raw, expected] of cases) {
      expect(normalizeMetricOriginProvider(raw)).toBe(expected);
      expect(
        metricSourceLabelKey({
          changeSource: "SYSTEM_IMPORTED",
          originProvider: raw,
        }),
      ).toBe(expected);
    }

    // Punctuation-only and placeholder "unknown" providers normalize to null
    expect(normalizeMetricOriginProvider("---")).toBeNull();
    expect(normalizeMetricOriginProvider("... ")).toBeNull();
    expect(normalizeMetricOriginProvider("unknown")).toBeNull();
    expect(normalizeMetricOriginProvider("UNKNOWN")).toBeNull();
  });

  it("does not let punctuation-only or placeholder unknown originProvider short-circuit AUTO or SYSTEM_CALCULATED", () => {
    expect(
      metricSourceLabelKey(
        { changeSource: "SYSTEM_CALCULATED", originProvider: "---" },
        "AUTO",
      ),
    ).toBe("auto");
    expect(
      metricSourceLabelKey({
        changeSource: "SYSTEM_CALCULATED",
        originProvider: "unknown",
      }),
    ).toBe("auto");
    expect(
      metricSourceLabelKey(
        { changeSource: "SYSTEM_CALCULATED", originProvider: "UNKNOWN" },
        "AUTO",
      ),
    ).toBe("auto");
    expect(
      metricSourceLabelKey({
        changeSource: "SYSTEM_IMPORTED",
        originProvider: "---",
      }),
    ).toBe("imported");
    expect(
      metricSourceLabelKey({
        changeSource: "SYSTEM_IMPORTED",
        originProvider: "unknown",
      }),
    ).toBe("imported");
    expect(
      metricSourceLabelKey({
        changeSource: null,
        originProvider: "unknown",
      }),
    ).toBe("unknown");
  });

  it("maps manual, auto, imported, and safely falls back for unknown future providers without leaking raw keys", () => {
    expect(
      metricSourceLabelKey({ changeSource: "USER_MANUAL" }, "MANUAL"),
    ).toBe("manual");
    expect(metricSourceLabelKey(null, "MANUAL")).toBe("manual");
    expect(metricSourceLabelKey(null, "AUTO")).toBe("auto");
    expect(metricSourceLabelKey(null, "ESTIMATED")).toBe("auto");
    expect(
      metricSourceLabelKey({ changeSource: "SYSTEM_CALCULATED" }),
    ).toBe("auto");
    expect(
      metricSourceLabelKey({ changeSource: "SYSTEM_IMPORTED" }),
    ).toBe("imported");

    // Unknown third-party provider must never leak raw identifier
    const unknownImported = metricSourceLabelKey({
      changeSource: "SYSTEM_IMPORTED",
      originProvider: "future_watch_brand_x",
    });
    expect(unknownImported).toBe("imported");
    expect(KNOWN_METRIC_SOURCE_LABEL_KEYS.has(unknownImported)).toBe(true);

    const unknownGeneric = metricSourceLabelKey({
      changeSource: null,
      originProvider: "future_watch_brand_x",
    });
    expect(unknownGeneric).toBe("unknown");
    expect(KNOWN_METRIC_SOURCE_LABEL_KEYS.has(unknownGeneric)).toBe(true);
  });

  it("localizes all 13 sourceLabels across all 10 client-core locales without English leakage", () => {
    const messagesDir = path.resolve(
      __dirname,
      "../../../../../../../../packages/messages/client-core",
    );
    const locales = [
      "en",
      "zh",
      "zh-hant",
      "de",
      "es",
      "fr",
      "it",
      "ja",
      "ko",
      "pt-BR",
    ] as const;

    const english = JSON.parse(
      fs.readFileSync(path.join(messagesDir, "en.json"), "utf8"),
    ).UserProfile.historyTable.sourceLabels as Record<string, string>;

    for (const locale of locales) {
      const catalog = JSON.parse(
        fs.readFileSync(path.join(messagesDir, `${locale}.json`), "utf8"),
      );
      const sourceLabels = catalog?.UserProfile?.historyTable
        ?.sourceLabels as Record<string, string>;
      expect(sourceLabels).toBeDefined();

      for (const key of EXPECTED_SOURCE_LABEL_KEYS) {
        expect(typeof sourceLabels[key]).toBe("string");
        expect(sourceLabels[key].trim().length).toBeGreaterThan(0);
      }

      if (locale !== "en") {
        for (const nonBrandKey of [
          "auto",
          "monthly_baseline",
          "imported",
          "unknown",
        ] as const) {
          expect(sourceLabels[nonBrandKey]).not.toBe(english[nonBrandKey]);
        }
      }
    }
  });
});
