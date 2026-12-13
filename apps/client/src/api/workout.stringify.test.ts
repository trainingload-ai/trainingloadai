import { describe, expect, it } from "vitest";
import { stringifyParsedPlan, type ParsedPlan } from "./workout";

describe("stringifyParsedPlan", () => {
  it("preserves manual step kinds in DSL output", () => {
    const plan: ParsedPlan = [
      {
        type: "work",
        steps: [
          { duration: 600, stepKind: "WARMUP" },
          { duration: 1800, stepKind: "WORK" },
          { duration: 300, stepKind: "COOLDOWN" },
        ],
      },
    ];

    expect(stringifyParsedPlan(plan)).toBe("warmup 10m\nwork 30m\ncooldown 5m");
  });

  it("WE04: preserves cycling secondary cadence target when serializing manual plan to DSL", () => {
    const plan: ParsedPlan = [
      {
        type: "repeat",
        count: 3,
        children: [
          {
            type: "work",
            steps: [
              {
                duration: 600,
                stepKind: "WORK",
                primaryTargetMeta: {
                  kind: "POWER_CUSTOM",
                  value: 180,
                  valueHigh: 210,
                  unit: "W",
                },
                secondaryTarget: {
                  kind: "CADENCE",
                  value: 85,
                  valueHigh: 95,
                  unit: "rpm",
                },
              },
            ],
          },
        ],
      },
    ];

    expect(stringifyParsedPlan(plan, { sportType: "CYCLING" })).toBe(
      "repeat 3 {\n  work 10m power 180-210W cadence 85-95rpm\n}",
    );
  });

  it("WE06: serializes running cadence with spm unit", () => {
    const plan: ParsedPlan = [
      {
        type: "work",
        steps: [
          {
            duration: 600,
            stepKind: "WORK",
            primaryTargetMeta: {
              kind: "CADENCE",
              value: 175,
              valueHigh: 185,
              unit: "spm",
            },
          },
        ],
      },
    ];

    expect(stringifyParsedPlan(plan, { sportType: "RUN" })).toBe(
      "work 10m cadence 175-185spm",
    );
  });
});
