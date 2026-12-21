import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  getLocalizedActivityTitle,
  getLocalizedDemoWorkoutNote,
  getLocalizedDemoWorkoutTitle,
  type ActivityTitleTranslator,
} from "./activity-title";

const LOCALES = [
  "de",
  "en",
  "es",
  "fr",
  "it",
  "ja",
  "ko",
  "pt-BR",
  "zh",
  "zh-hant",
] as const;

const REQUIRED_PERIOD_KEYS = [
  "morning",
  "noon",
  "afternoon",
  "evening",
  "night",
] as const;

const REQUIRED_SPORT_KEYS = [
  "run",
  "ride",
  "swim",
  "workout",
  "walk",
  "hike",
  "strength",
  "trailRun",
  "treadmillRun",
  "virtualRide",
  "indoorCycling",
  "gravelRide",
  "mountainBikeRide",
  "poolSwim",
  "openWaterSwim",
  "yoga",
  "stretchingMobility",
  "taiChi",
  "other",
] as const;

const REQUIRED_RENAME_KEYS = [
  "editButton",
  "inputLabel",
  "placeholder",
  "save",
  "saving",
  "cancel",
  "resetDefault",
  "linkedWorkoutHint",
  "saved",
  "resetSuccess",
  "failed",
  "tooLong",
] as const;

function loadLocaleActivityTitleMessages(locale: string) {
  const filePath = resolve(
    process.cwd(),
    `../../packages/messages/client-core/${locale}.json`,
  );
  const parsed = JSON.parse(readFileSync(filePath, "utf8")) as {
    ActivityTitle: {
      untitled: string;
      periods: Record<string, string>;
      sports: Record<string, string>;
      rename: Record<string, string>;
      demo: {
        base: Record<string, string>;
        detail: Record<string, string>;
        note: Record<string, string>;
      };
    };
  };
  return parsed.ActivityTitle;
}

function createTranslator(locale: string): ActivityTitleTranslator {
  const section = loadLocaleActivityTitleMessages(locale);
  const lookup = (path: string): string => {
    const parts = path.split(".");
    let cursor: unknown = section;
    for (const part of parts) {
      if (!cursor || typeof cursor !== "object" || !(part in cursor)) {
        throw new Error(`Missing ActivityTitle key ${path} in ${locale}`);
      }
      cursor = (cursor as Record<string, unknown>)[part];
    }
    if (typeof cursor !== "string") {
      throw new Error(`ActivityTitle key ${path} in ${locale} is not a string`);
    }
    return cursor;
  };

  return (key, values) =>
    lookup(key)
      .replace("{sport}", String(values?.sport ?? ""))
      .replace("{value}", String(values?.value ?? ""));
}

const translate = createTranslator("zh");

describe("ActivityTitle message bundles across all 10 locales", () => {
  it.each(LOCALES)(
    "defines non-empty untitled, period, and sport messages for %s",
    (locale) => {
      const bundle = loadLocaleActivityTitleMessages(locale);
      expect(bundle.untitled.trim().length).toBeGreaterThan(0);

      for (const period of REQUIRED_PERIOD_KEYS) {
        const template = bundle.periods[period];
        expect(typeof template).toBe("string");
        expect(template.trim().length).toBeGreaterThan(0);
        expect(template).toContain("{sport}");
      }

      for (const sport of REQUIRED_SPORT_KEYS) {
        const label = bundle.sports[sport];
        expect(typeof label).toBe("string");
        expect(label.trim().length).toBeGreaterThan(0);
      }

      for (const key of REQUIRED_RENAME_KEYS) {
        const value = bundle.rename[key];
        expect(typeof value).toBe("string");
        expect(value.trim().length).toBeGreaterThan(0);
      }
      expect(bundle.rename.tooLong).toContain("{max}");
    },
  );
});

describe("getLocalizedActivityTitle", () => {
  it.each([
    ["Morning Run", "上午跑步"],
    ["Noon Workout", "中午训练"],
    ["Lunch Run", "中午跑步"],
    ["Lunch Ride", "中午骑行"],
    ["Afternoon Ride", "下午骑行"],
    ["Evening Swim", "晚间游泳"],
    ["Night Run", "夜间跑步"],
    ["Morning Walk", "上午步行"],
    ["Afternoon Hike", "下午徒步"],
    ["Evening Strength", "晚间力量训练"],
    ["Evening Strength Training", "晚间力量训练"],
    ["Morning Weight Training", "上午力量训练"],
    ["Morning Trail Run", "上午越野跑"],
    ["Afternoon Treadmill Run", "下午跑步机跑"],
    ["Evening Virtual Ride", "晚间虚拟骑行"],
    ["Morning Gravel Ride", "上午砾石路骑行"],
    ["Afternoon Mountain Bike Ride", "下午山地骑行"],
    ["Evening Yoga", "晚间瑜伽"],
    ["  lunch   trail   run  ", "中午越野跑"],
    ["EVENING  STRENGTH  TRAINING", "晚间力量训练"],
  ])("localizes the <Period> <Sport> title %s", (title, expected) => {
    expect(getLocalizedActivityTitle({ title }, translate)).toBe(expected);
  });

  it("uses the current sport when a coarse generated title is stale", () => {
    expect(
      getLocalizedActivityTitle(
        { activityName: "Morning Run", sportType: "CYCLING" },
        translate,
      ),
    ).toBe("上午骑行");
  });

  it("preserves specific sub-sport titles even when sportType is a broad family", () => {
    expect(
      getLocalizedActivityTitle(
        { activityName: "Morning Trail Run", sportType: "RUN" },
        translate,
      ),
    ).toBe("上午越野跑");
    expect(
      getLocalizedActivityTitle(
        { activityName: "Evening Strength", sportType: "STRENGTH" },
        translate,
      ),
    ).toBe("晚间力量训练");
    expect(
      getLocalizedActivityTitle(
        { activityName: "Morning Walk", sportType: "RUN" },
        translate,
      ),
    ).toBe("上午步行");
    expect(
      getLocalizedActivityTitle(
        {
          activityName: "Treadmill Run",
          sportType: "RUN",
          startTime: "2026-12-20T12:00:00.000Z",
          timezone: "Asia/Shanghai",
        },
        translate,
      ),
    ).toBe("晚间跑步机跑");
  });

  it("recomputes a generated title from the activity timezone", () => {
    expect(
      getLocalizedActivityTitle(
        {
          activityName: "Morning Run",
          sportType: "RUN",
          startTime: "2026-09-24T07:54:02.000Z",
          timezone: "Asia/Shanghai",
        },
        translate,
      ),
    ).toBe("下午跑步");
  });

  it("keeps the stored period when activity timing is incomplete", () => {
    expect(
      getLocalizedActivityTitle(
        {
          activityName: "Morning Run",
          sportType: "RUN",
          startTime: "2026-09-24T07:54:02.000Z",
          timezone: null,
        },
        translate,
      ),
    ).toBe("上午跑步");
  });

  describe("Apple Health 13 default names and Garmin/Polar standalone sport names", () => {
    const eveningStartTime = "2026-12-20T12:00:00.000Z"; // 20:00 Asia/Shanghai
    const timezone = "Asia/Shanghai";

    it.each([
      // Apple Health 13 defaultName values
      ["Run", "跑步", "晚间跑步"],
      ["Treadmill Run", "跑步机跑", "晚间跑步机跑"],
      ["Trail Run", "越野跑", "晚间越野跑"],
      ["Cycling", "骑行", "晚间骑行"],
      ["Indoor Cycling", "室内骑行", "晚间室内骑行"],
      ["Pool Swim", "泳池游泳", "晚间泳池游泳"],
      ["Open Water Swim", "开放水域游泳", "晚间开放水域游泳"],
      ["Strength Training", "力量训练", "晚间力量训练"],
      ["Hiking", "徒步", "晚间徒步"],
      ["Walking", "步行", "晚间步行"],
      ["Stretching & Mobility", "拉伸与灵活度", "晚间拉伸与灵活度"],
      ["Tai Chi", "太极", "晚间太极"],
      ["Workout", "训练", "晚间训练"],
      // Garmin / Polar standalone defaults
      ["Running", "跑步", "晚间跑步"],
      ["Treadmill Running", "跑步机跑", "晚间跑步机跑"],
      ["Trail Running", "越野跑", "晚间越野跑"],
      ["Virtual Cycling", "虚拟骑行", "晚间虚拟骑行"],
      ["Lap Swimming", "泳池游泳", "晚间泳池游泳"],
      ["Strength", "力量训练", "晚间力量训练"],
      ["Other", "其他运动", "晚间其他运动"],
      // Symmetric standalone defaults
      ["Ride", "骑行", "晚间骑行"],
      ["Swim", "游泳", "晚间游泳"],
      ["Walk", "步行", "晚间步行"],
      ["Hike", "徒步", "晚间徒步"],
      ["Virtual Ride", "虚拟骑行", "晚间虚拟骑行"],
      ["Gravel Ride", "砾石路骑行", "晚间砾石路骑行"],
      ["Mountain Bike Ride", "山地骑行", "晚间山地骑行"],
      ["Weight Training", "力量训练", "晚间力量训练"],
      ["Yoga", "瑜伽", "晚间瑜伽"],
    ])(
      "localizes standalone %s without time as %s and with time as %s",
      (activityName, withoutTime, withEveningTime) => {
        expect(getLocalizedActivityTitle({ activityName }, translate)).toBe(
          withoutTime,
        );
        expect(
          getLocalizedActivityTitle(
            { activityName, startTime: eveningStartTime, timezone },
            translate,
          ),
        ).toBe(withEveningTime);
      },
    );

    it.each([
      [4, "夜间跑步"],
      [5, "上午跑步"],
      [10, "上午跑步"],
      [11, "中午跑步"],
      [13, "中午跑步"],
      [14, "下午跑步"],
      [17, "下午跑步"],
      [18, "晚间跑步"],
      [21, "晚间跑步"],
      [22, "夜间跑步"],
    ])(
      "derives the expected period at UTC hour %i for standalone default names",
      (utcHour, expected) => {
        const hh = String(utcHour).padStart(2, "0");
        expect(
          getLocalizedActivityTitle(
            {
              activityName: "Run",
              startTime: `2026-12-20T${hh}:15:00.000Z`,
              timezone: "UTC",
            },
            translate,
          ),
        ).toBe(expected);
      },
    );

    it("falls back deterministically to pure sport name when timezone is missing or invalid (SSR hydration safety)", () => {
      const utcDate = new Date("2026-12-20T12:00:00.000Z");
      expect(() =>
        getLocalizedActivityTitle(
          {
            activityName: "Treadmill Run",
            startTime: utcDate,
            timezone: "Invalid/Timezone",
          },
          translate,
        ),
      ).not.toThrow();

      // Never depends on host/browser Date#getHours(), guaranteeing SSR === hydration
      expect(
        getLocalizedActivityTitle(
          {
            activityName: "Treadmill Run",
            startTime: utcDate,
            timezone: "Invalid/Timezone",
          },
          translate,
        ),
      ).toBe("跑步机跑");

      expect(
        getLocalizedActivityTitle(
          {
            activityName: "Treadmill Run",
            startTime: "2026-12-20T12:00:00.000Z",
            timezone: null,
          },
          translate,
        ),
      ).toBe("跑步机跑");

      // Explicit ISO offset remains deterministic without a separate timezone field
      expect(
        getLocalizedActivityTitle(
          {
            activityName: "Treadmill Run",
            startTime: "2026-12-20T19:30:00+08:00",
            timezone: null,
          },
          translate,
        ),
      ).toBe("晚间跑步机跑");
    });

    it("falls back to the localized sport name when startTime is missing or invalid", () => {
      expect(
        getLocalizedActivityTitle(
          { activityName: "Strength Training", startTime: "not-a-date" },
          translate,
        ),
      ).toBe("力量训练");
      expect(
        getLocalizedActivityTitle(
          { activityName: "Running", startTime: null, timezone: "Asia/Shanghai" },
          translate,
        ),
      ).toBe("跑步");
    });
  });

  it.each([
    "Morning Run with Alex",
    "Shanghai Running",
    "上海 跑步",
    "Morning tempo with club",
    "Run 10km",
    "Lunch Run - Park",
    "Cycling to work",
    "Treadmill Run 5k",
    "Morning Strength & Core",
    "上午跑步",
    "奥森 10km 节奏跑",
  ])("preserves the custom title %s verbatim", (activityName) => {
    expect(
      getLocalizedActivityTitle(
        {
          activityName,
          sportType: "RUN",
          startTime: "2026-12-20T12:00:00.000Z",
          timezone: "Asia/Shanghai",
        },
        translate,
      ),
    ).toBe(activityName);
  });

  it("falls back for empty and legacy UNKNOWN titles", () => {
    expect(getLocalizedActivityTitle({ activityName: "  " }, translate)).toBe(
      "未命名活动",
    );
    expect(
      getLocalizedActivityTitle({ activityName: "UNKNOWN" }, translate, "活动"),
    ).toBe("活动");
  });

  it("respects titleSource provenance and fine-grained sportDefinitionCode", () => {
    // USER_CUSTOM and PROVIDER_CUSTOM never translate even if text looks like a template
    expect(
      getLocalizedActivityTitle(
        {
          activityName: "Evening Run",
          titleSource: "USER_CUSTOM",
          sportDefinitionCode: "TREADMILL_RUNNING",
          startTime: "2026-12-20T12:00:00.000Z",
          timezone: "Asia/Shanghai",
        },
        translate,
      ),
    ).toBe("Evening Run");

    expect(
      getLocalizedActivityTitle(
        {
          activityName: "Run",
          titleSource: "PROVIDER_CUSTOM",
          sportDefinitionCode: "ROAD_RUNNING",
          startTime: "2026-12-20T12:00:00.000Z",
          timezone: "Asia/Shanghai",
        },
        translate,
      ),
    ).toBe("Run");

    // AUTO uses fine-grained sportDefinitionCode instead of coarse "Run"
    expect(
      getLocalizedActivityTitle(
        {
          activityName: "Evening Run",
          titleSource: "AUTO",
          sportDefinitionCode: "TREADMILL_RUNNING",
          startTime: "2026-12-20T12:00:00.000Z",
          timezone: "Asia/Shanghai",
        },
        translate,
      ),
    ).toBe("晚间跑步机跑");

    // Prototype property names stay literal
    expect(
      getLocalizedActivityTitle({ activityName: "constructor" }, translate),
    ).toBe("constructor");
    expect(
      getLocalizedActivityTitle({ activityName: "__proto__" }, translate),
    ).toBe("__proto__");
  });

  it.each([
    ["Recovery Run", "恢复跑"],
    ["Recovery Run · 30 min", "恢复跑 · 30 分钟"],
    ["Recovery Run · Shortened", "恢复跑 · 缩短完成"],
    ["10K Goal Race · 10.08 km", "10 公里目标赛 · 10.08 公里"],
    ["Pool Swim · 1,500 m", "泳池游泳 · 1,500 米"],
    ["Treadmill Run · 30 min", "跑步机跑 · 30 分钟"],
  ])("localizes a public Demo title %s", (title, expected) => {
    expect(getLocalizedActivityTitle({ title }, translate)).toBe(expected);
  });

  it("localizes an exact public Demo workout note", () => {
    expect(
      getLocalizedDemoWorkoutNote(
        "Demo scenario: skipped because recovery indicators were poor.",
        translate,
      ),
    ).toBe("演示情境：恢复指标不佳，因此跳过本次训练。");
  });

  it("preserves a user-authored workout note", () => {
    expect(getLocalizedDemoWorkoutNote("Listen to your body.", translate)).toBe(
      "Listen to your body.",
    );
  });

  it("localizes only Demo workout titles without altering user-authored course names", () => {
    expect(getLocalizedDemoWorkoutTitle("Recovery Run · 30 min", translate)).toBe(
      "恢复跑 · 30 分钟",
    );
    expect(getLocalizedDemoWorkoutTitle("Swim", translate)).toBe("Swim");
    expect(getLocalizedDemoWorkoutTitle("Evening strength", translate)).toBe(
      "Evening strength",
    );
  });
});
