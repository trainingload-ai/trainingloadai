import { describe, expect, it } from "vitest";
import type { HomeWidgetItem, HomeWorkbenchSection } from "@shared/home-workbench";
import { moveHomeWidget } from "./home-widget-move";

const card: HomeWidgetItem = {
  id: "5m", type: "deep_analytics", metricKey: "bestPower5m", sportType: "RUN", span: 2,
};
const layout: HomeWorkbenchSection[] = [
  { id: "all", title: "All", widgets: [
    { ...card, id: "pmc", metricKey: "pmcCombined" },
    { ...card, id: "hr", metricKey: "heartRate" },
  ] },
  { id: "run", title: "Running", widgets: [card] },
  { id: "empty", title: "Empty", widgets: [] },
  { id: "locked", title: "", lockedPreset: "weekly_load", widgets: [
    { id: "load", type: "preset_weekly_load", span: 2 },
  ] },
];

describe("dashboard widget drop", () => {
  it("moves the original item in both directions without discarding an empty source", () => {
    const moved = moveHomeWidget(layout, "5m", { sectionId: "all", anchor: "pmc", edge: "after" });
    expect(moved[0].widgets.map(w => w.id)).toEqual(["pmc", "5m", "hr"]);
    expect(moved[0].widgets[1]).toBe(card);
    expect(moved[1].widgets).toEqual([]);
    expect(moveHomeWidget(moved, "5m", { sectionId: "run", edge: "before" })).toEqual(layout);
    expect(layout[1].widgets).toEqual([card]);
  });

  it("orders within a section and supports first, last and empty destinations", () => {
    for (const [anchor, edge, expected] of [
      ["pmc", "before", ["5m", "pmc", "hr"]],
      ["hr", "after", ["pmc", "hr", "5m"]],
    ] as const) {
      const next = moveHomeWidget(layout, "5m", { sectionId: "all", anchor, edge });
      expect(next[0].widgets.map(w => w.id)).toEqual(expected);
    }
    const sorted = moveHomeWidget(layout, "hr", { sectionId: "all", anchor: "pmc", edge: "before" });
    expect(sorted[0].widgets.map(w => w.id)).toEqual(["hr", "pmc"]);
    const next = moveHomeWidget(layout, "5m", { sectionId: "empty", edge: "before" });
    expect(next[2].widgets[0]).toBe(card);
  });

  it("rejects a locked source, stale anchor, duplicate metric or unavailable destination", () => {
    for (const [id, sectionId, anchor] of [
      ["load", "all", "hr"], ["5m", "locked", "load"], ["5m", "other-column", undefined],
      ["5m", "all", "missing"], ["missing", "all", "hr"],
    ]) {
      expect(moveHomeWidget(layout, id!, { sectionId: sectionId!, anchor, edge: "before" })).toBe(layout);
    }
    const duplicate = [...layout, { id: "duplicate", title: "", widgets: [{ ...card, id: "other" }] }];
    expect(moveHomeWidget(duplicate, "5m", { sectionId: "duplicate", anchor: "other", edge: "after" })).toBe(duplicate);
  });
});
