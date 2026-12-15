import { expect, it } from "vitest";
import {
  readField,
  displayField,
  initialDraft,
  evaluate,
  shareSearch,
  readShare,
} from "./inputs";

it("keeps the source value authoritative when switching units", () => {
  const pace = { text: "6:00", unit: "km" } as const;
  expect(displayField("pace", pace, "mi")).toBe("9:39");
  expect(displayField("pace", pace, "km")).toBe("6:00");
  expect(readField("pace", pace)).toBe(360);
  const gain = { text: "400", unit: "km" } as const;
  expect(displayField("gain", gain, "mi")).toBe("1312.336");
  expect(readField("rise", { text: "-10", unit: "mi" })).toBeCloseTo(-3.048);
});

it("validates signed grades, clocks and physical limits before calculating", () => {
  for (const [field, text] of [
    ["pace", "2:29"],
    ["pace", "20:01"],
    ["pace", "6:60"],
    ["pace", "6:3"],
    ["grade", "-30.01%"],
    ["grade", "30.01"],
    ["grade", ""],
    ["grade", "1e1"],
    ["rise", " "],
    ["rise", "15001"],
    ["run", "0"],
    ["run", "-1"],
    ["distance", "0.49"],
    ["distance", "201"],
    ["gain", "-1"],
    ["gain", "15001"],
    ["time", "0:00:00"],
    ["time", "1:60:00"],
    ["time", "1:00:60"],
  ] as const)
    expect(readField(field, { text, unit: "km" })).toBeNull();

  for (const [field, text, value] of [
    ["grade", "+30%", 30],
    ["grade", "−30", -30],
    ["grade", "-.5%", -0.5],
    ["pace", "2:30", 150],
    ["pace", "20:00", 1200],
    ["time", "1:45:00", 6300],
    ["distance", ".5", 0.5],
    ["distance", "200", 200],
    ["gain", "+15000", 15000],
    ["rise", "-15", -15],
    ["run", "100", 100],
  ] as const)
    expect(readField(field, { text, unit: "km" })).toBe(value);
});

it("shares the actual signed rise and horizontal run even after changing units", () => {
  const draft = initialDraft("flat");
  draft.method = "elevation";
  draft.fields.rise = { text: "-30", unit: "mi" };
  draft.fields.run = { text: "500", unit: "mi" };
  const restored = readShare(shareSearch("flat", "km", draft))!;
  expect(restored.unit).toBe("km");
  expect(restored.mode).toBe("flat");
  expect(evaluate(restored.mode, restored.draft).result).toMatchObject({
    grade: -6,
  });
  draft.fields.run.text = "99";
  expect(evaluate("flat", draft).result).toBeNull();
  expect(readShare("?mode=flat&pace=0:01")).toBeNull();
});

it("does not relabel an invalid draft as a valid pace in the other unit", () => {
  const draft = { text: "21:00", unit: "km" } as const;
  expect(displayField("pace", draft, "mi")).toBe("");
  expect(displayField("pace", draft, "km")).toBe("21:00");
  expect(readField("pace", { text: "4:01", unit: "mi" })).toBeNull();
  expect(readField("pace", { text: "32:12", unit: "mi" })).toBeNull();
  expect(readField("gain", { text: "49213", unit: "mi" })).toBeNull();
  expect(readField("distance", { text: "125", unit: "mi" })).toBeNull();
});

it("restores shared course inputs with their unrounded source units", () => {
  const draft = initialDraft("course");
  draft.weight = "10";
  const shared = readShare(shareSearch("course", "mi", draft))!;
  expect(shared.unit).toBe("mi");
  expect(evaluate(shared.mode, shared.draft).result).toMatchObject({
    km: 25.1,
  });
  expect(readShare("?mode=hill&unit=km&pace=6:00&grade=31")).toBeNull();
});
