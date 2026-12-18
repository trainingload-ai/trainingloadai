import { describe, expect, it } from "vitest";
import { formatZonePaceRange } from "./user-pace-zone-table-model";

describe("formatZonePaceRange", () => {
  it("formats metric RUN and SWIM pace bounds", () => {
    expect(
      formatZonePaceRange({ min: 0.5997, max: 0.75217 }, "RUN", "metric"),
    ).toBe("10:00–12:32");
    expect(formatZonePaceRange({ min: 1.0, max: 1.2 }, "SWIM", "metric")).toBe(
      "1:40–2:00",
    );
  });

  it("formats imperial RUN (/mi) and SWIM (/100yd) pace bounds", () => {
    expect(
      formatZonePaceRange({ min: 0.5997, max: 0.75217 }, "RUN", "imperial"),
    ).toBe("16:05–20:11");
    expect(
      formatZonePaceRange({ min: 1.0, max: 1.2 }, "SWIM", "imperial"),
    ).toBe("1:31–1:50");
  });
});
