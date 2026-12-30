import { expect, it } from "vitest";
import { getHealthValueColorClass } from "./health-value-colors";
import { comparisonClass } from "@/lib/overview-comparison";

it.each(["hrv","restingHeartRate"] as const)("marks %s in range independently of language", key=>{
  for (const lang of ["zh","en","de"]) {
    expect(getHealthValueColorClass(key, "within", lang)).toContain("emerald");
    expect(getHealthValueColorClass(key, "building", lang)).toBe("text-muted-foreground");
  }
  expect(getHealthValueColorClass(key,"above","zh-hant")).toContain("red");
  expect(getHealthValueColorClass(key,"below","en")).toContain("red");
});
it.each([[1,"zh","red"],[-1,"zh-CN","emerald"],[1,"en-US","emerald"],[-1,"en","red"],[0,"zh","muted"],[null,"zh","muted"],[undefined,"en","muted"],[NaN,"zh","muted"],[0.05,"zh","red"],[-0.049,"en","muted"]] as const)("formats %s in %s", (change,locale,color)=>{
  expect(comparisonClass(locale,change)).toContain(color);
});
it("leaves unconfigured locales on their existing palette",()=>{
  expect(comparisonClass("de",1,"text-warning")).toBe("text-warning");
});
