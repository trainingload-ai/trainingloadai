import { describe, expect, it } from "vitest";
import type { ClientRect, Modifier } from "@dnd-kit/core";
import {
  restrictToParentElement,
  restrictToVerticalAxis,
} from "./dnd-modifiers";

type ModifierArgs = Parameters<Modifier>[0];

function makeRect(
  left: number,
  top: number,
  width: number,
  height: number,
): ClientRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  };
}

function makeArgs(
  transform: { x: number; y: number; scaleX?: number; scaleY?: number },
  draggingNodeRect: ClientRect | null = null,
  containerNodeRect: ClientRect | null = null,
): ModifierArgs {
  return {
    activatorEvent: null,
    active: null,
    activeNodeRect: draggingNodeRect,
    draggingNodeRect,
    containerNodeRect,
    over: null,
    overlayNodeRect: null,
    scrollableAncestors: [],
    scrollableAncestorRects: [],
    windowRect: null,
    transform: {
      x: transform.x,
      y: transform.y,
      scaleX: transform.scaleX ?? 1,
      scaleY: transform.scaleY ?? 1,
    },
  };
}

describe("dnd-modifiers", () => {
  it("restrictToVerticalAxis locks x to 0 while preserving y and scale", () => {
    const next = restrictToVerticalAxis(
      makeArgs({ x: 185, y: -42, scaleX: 1.02, scaleY: 1 }),
    );
    expect(next).toEqual({ x: 0, y: -42, scaleX: 1.02, scaleY: 1 });
  });

  it("restrictToParentElement clamps movement within container edges", () => {
    const parent = makeRect(100, 200, 320, 600);
    const card = makeRect(100, 260, 320, 120);

    // Pushing far right and below parent bottom
    const clampedDownRight = restrictToParentElement(
      makeArgs({ x: 240, y: 500 }, card, parent),
    );
    expect(clampedDownRight.x).toBe(0);
    expect(clampedDownRight.y).toBe(420); // 200 + 600 - 380

    // Pushing far left and above parent top
    const clampedUpLeft = restrictToParentElement(
      makeArgs({ x: -90, y: -150 }, card, parent),
    );
    expect(clampedUpLeft.x).toBe(0);
    expect(clampedUpLeft.y).toBe(-60); // 200 - 260
  });

  it("restrictToParentElement allows free horizontal movement within wider two-column parent", () => {
    const parent = makeRect(0, 0, 700, 500);
    const card = makeRect(20, 20, 300, 100);

    expect(
      restrictToParentElement(makeArgs({ x: 150, y: 80 }, card, parent)),
    ).toMatchObject({ x: 150, y: 80 });

    // Clamps when exceeding right edge (700 - 320 = 380)
    expect(
      restrictToParentElement(makeArgs({ x: 520, y: 80 }, card, parent)),
    ).toMatchObject({ x: 380, y: 80 });
  });

  it("restrictToParentElement returns original transform when rects are missing", () => {
    const original = { x: 45, y: 30, scaleX: 1, scaleY: 1 };
    expect(restrictToParentElement(makeArgs(original, null, null))).toEqual(
      original,
    );
  });
});
