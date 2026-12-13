import { describe, expect, it } from "vitest";

import { cn as cnDirect } from "@/lib/cn";
import { cn, formatBySettings, formatter, roundNumber } from "@/lib/utils";

describe("cn mobile typography", () => {
  it("keeps semantic mobile font sizes beside text colors", () => {
    expect(cn("text-mobile-control", "text-foreground")).toBe(
      "text-mobile-control text-foreground",
    );
    expect(cn("text-mobile-caption", "text-muted-foreground")).toBe(
      "text-mobile-caption text-muted-foreground",
    );
  });

  it("still lets a later semantic font size override an earlier one", () => {
    expect(cn("text-mobile-caption", "text-mobile-body")).toBe(
      "text-mobile-body",
    );
  });

  it("keeps the desktop fallback separate from the mobile font size", () => {
    expect(
      cn(
        "text-mobile-unit pc:text-[10px]",
        "font-medium text-muted-foreground",
      ),
    ).toBe(
      "text-mobile-unit pc:text-[10px] font-medium text-muted-foreground",
    );
  });
});

describe("cn semantic Plan A scale and shadows", () => {
  it("preserves text-primary-foreground when semantic text-caption is merged", () => {
    expect(
      cn(
        "bg-primary text-primary-foreground text-sm",
        "h-9 gap-1 px-3 text-caption",
      ),
    ).toBe("bg-primary text-primary-foreground h-9 gap-1 px-3 text-caption");
  });

  it("preserves text-body beside text-muted-foreground", () => {
    expect(cn("text-body font-medium", "text-muted-foreground")).toBe(
      "text-body font-medium text-muted-foreground",
    );
  });

  it("lets a later semantic size override an earlier one while keeping color", () => {
    expect(cn("text-caption text-foreground", "text-body")).toBe(
      "text-foreground text-body",
    );
  });

  it("merges semantic shadow tokens with shadow-none cleanly", () => {
    expect(cn("shadow-card", "shadow-none")).toBe("shadow-none");
    expect(cn("shadow-popover", "shadow-card")).toBe("shadow-card");
    expect(cnDirect("shadow-popover", "shadow-card")).toBe("shadow-card");
  });
});

describe("roundNumber and formatting helpers", () => {
  it("matches lodash.round decimal, negative precision, and non-finite behavior", () => {
    expect(roundNumber(4.006, 2)).toBe(4.01);
    expect(roundNumber(1.005, 2)).toBe(1.01);
    expect(roundNumber(-1.005, 2)).toBe(-1);
    expect(roundNumber(1234, -2)).toBe(1200);
    expect(roundNumber(1e-7, 2)).toBe(0);
    expect(roundNumber(5.6)).toBe(6);
    expect(Number.isNaN(roundNumber(Number.NaN, 2))).toBe(true);
    expect(roundNumber(Number.POSITIVE_INFINITY, 2)).toBe(
      Number.POSITIVE_INFINITY,
    );
  });

  it("formats default distance via roundNumber without lodash", () => {
    expect(formatter("distance", 12345)).toBe("12.35 km");
    expect(formatter("distance", 1005)).toBe("1.01 km");
  });

  it("formats metric and imperial values without importing Zustand store", () => {
    expect(formatBySettings(10000, "distance", { systemUnit: "metric" })).toBe(
      "10.00 km",
    );
    expect(
      formatBySettings(1609.34, "distance", { systemUnit: "imperial" }),
    ).toBe("1.00 mi");
    expect(formatBySettings(5, "speed", { systemUnit: "metric" })).toBe(
      "18.0 km/h",
    );
    expect(formatBySettings(165.4, "heartRate")).toBe("165 bpm");
    expect(formatBySettings(250.6, "power")).toBe("251 W");
    expect(formatBySettings(3665, "duration")).toBe("1:01:05");
  });
});
