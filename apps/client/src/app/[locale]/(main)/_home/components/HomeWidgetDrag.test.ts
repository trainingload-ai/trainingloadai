import { describe, expect, it } from "vitest";
import type { DroppableContainer } from "@dnd-kit/core";
import type { HomeWidgetItem, HomeWorkbenchSection } from "@shared/home-workbench";
import { moveHomeWidget } from "@/hooks/home-widget-move";
import { workbenchCollision } from "./HomeWidgetDrag";
import { widgetDropLayout } from "./widget-drop-layout";

const metric: HomeWidgetItem = {
  id: "power", type: "deep_analytics", metricKey: "bestPower5m", sportType: "RUN", span: 2,
};
const source = { id: "run", title: "Run", widgets: [metric] };
const target = {
  id: "all", title: "All", widgets: [
    { ...metric, id: "pmc", metricKey: "pmcCombined" },
    { ...metric, id: "hr", metricKey: "heartRate" },
  ],
};

function collision(
  point: { x: number; y: number } | null,
  section: HomeWorkbenchSection = target,
  dragSection = false,
  sectionNode: HTMLElement | null = null,
) {
  const box = (top: number) => ({ left: 0, top, height: 60, right: 300, width: 300, bottom: top + 60 });
  const container = (id: string, data: object): DroppableContainer => ({
    id, key: id, data: { current: data }, disabled: false, node: { current: null }, rect: { current: null },
  });
  const from = container(source.id, { section: source });
  const widget = container(metric.id, { widget: metric });
  const active = dragSection ? from : widget;
  const to = container(section.id, { section, collapsed: true });
  to.node.current = sectionNode;
  return workbenchCollision({
    active: { ...active, rect: { current: { initial: box(72), translated: box(0) } } },
    droppableContainers: [to, from, widget],
    droppableRects: new Map([[section.id, box(0)], [source.id, box(72)], [metric.id, box(72)]]),
    // A tall keyboard-dragged card overlaps the source even after ArrowUp.
    collisionRect: { ...box(0), left: -2, right: 302, width: 304, height: 210, bottom: 210 },
    pointerCoordinates: point,
  });
}

describe("collapsed dashboard sections", () => {
  it("previews and appends at the same spot for pointer and keyboard without card rects", () => {
    for (const point of [{ x: 20, y: 4 }, { x: 280, y: 54 }, null]) {
      const [hit] = collision(point);
      expect(hit.id).toBe("all");
      const drop = hit.data?.drop;
      expect(drop).toEqual({ sectionId: "all", edge: "after", anchor: "hr" });
      const moved = moveHomeWidget([source, target], "power", drop);
      expect(moved[1].widgets).toEqual([...target.widgets, metric]);
      expect(moved[0].widgets).toEqual([]);
    }
  });

  it("accepts an empty collapsed target but excludes duplicates and fixed sections", () => {
    const point = { x: 178, y: 30 };
    const empty = { ...target, widgets: [] };
    const [hit] = collision(point, empty);
    expect(moveHomeWidget([source, empty], metric.id, hit.data?.drop)[1].widgets).toEqual([metric]);
    expect(collision(point, { ...target, widgets: [{ ...metric, id: "duplicate" }] })).toEqual([]);
    expect(collision(point, { ...target, lockedPreset: "weekly_load" })).toEqual([]);
  });

  it("rejects gutter and out-of-column drops even when the dragged rect is over the header", () => {
    for (const point of [{ x: 302, y: 25 }, { x: 10, y: 66 }, { x: 10, y: -1 }]) {
      expect(collision(point)).toEqual([]);
      expect(collision(point, target, true)).toEqual([]);
    }
    expect(collision({ x: 20, y: 25 }, target, true)[0].id).toBe("all");
  });

  it("does not drop through an overlapping toolbar while the column scrolls", () => {
    const doc = document.implementation.createHTMLDocument();
    const toolbar = doc.createElement("header");
    const node = doc.createElement("section");
    doc.createElement("div").append(node);
    doc.elementFromPoint = () => toolbar;
    const point = { x: 100, y: 10 };
    expect(collision(point, target, true, node)).toEqual([]);
    expect(collision(point, target, false, node)).toEqual([]);
    doc.elementFromPoint = () => node;
    expect(collision(point, target, true, node)[0].id).toBe("all");
  });
});

describe("dashboard drag preview", () => {
  const a = { ...metric, id: "a" };
  const b = { ...metric, id: "b" };
  const c = { ...metric, id: "c" };
  const box = (top: number, height: number, left = 20, width = 280) => ({ top, height, left, width });
  const rects = new Map([["a", box(50, 120)], ["b", box(182, 140)], ["c", box(334, 150)]]);
  const after = { sectionId: "status", anchor: "b", edge: "after" } as const;

  it("reserves the dragged height and moves only intervening cards before release", () => {
    const result = widgetDropLayout([a, b, c], a, after, rects, false, 12)!;
    expect(result.slot).toEqual(box(152, 120, 0));
    expect(result.offsets.get("b")).toEqual({ x: 0, y: -132 });
    expect(result.offsets.get("c")).toEqual({ x: 0, y: 0 });
    expect(result.extra).toBe(0);
    expect(result.offsets.has("a")).toBe(false);
  });

  it("shifts downward when dragging upwards and ignores stale anchors", () => {
    const before = { ...after, anchor: "a", edge: "before" } as const;
    const up = widgetDropLayout([a, b, c], c, before, rects, false, 12)!;
    expect(up.slot).toEqual(box(0, 150, 0));
    expect(up.offsets.get("a")?.y).toBe(162);
    expect(widgetDropLayout([a, c], a, after, rects, false, 12)).toBeNull();
  });

  it("reserves extra space for a new item from another section", () => {
    const result = widgetDropLayout([a, b], c, after, rects, false, 12)!;
    expect(result.slot).toEqual(box(284, 150, 0));
    expect(result.extra).toBe(162);
  });

  it("packs half-width cards without filling gaps ahead of a full-width row", () => {
    const half = { ...a, span: 1 as const };
    const other = { ...b, span: 1 as const };
    const grid = new Map([["a", box(50, 120)], ["b", box(50, 120, 312)], ["c", box(182, 150, 20, 572)]]);
    const swapped = widgetDropLayout([half, other, c], half, after, grid, true, 12)!;
    expect(swapped.slot).toEqual(box(0, 120, 292));
    expect(swapped.offsets.get("b")).toEqual({ x: -292, y: 0 });
    const full = widgetDropLayout([half, other, c], c, { ...after, edge: "before" }, grid, true, 12)!;
    expect(full.slot).toEqual(box(132, 150, 0, 572));
    expect(full.offsets.get("b")).toEqual({ x: -292, y: 294 });
    expect(full.extra).toBe(132);
  });
});
