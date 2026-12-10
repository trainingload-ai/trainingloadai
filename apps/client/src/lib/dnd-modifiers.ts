import type { Modifier } from "@dnd-kit/core";

/**
 * Lock dragging movement to the vertical axis so single-column lists cannot
 * drift horizontally or stretch the page canvas.
 */
export const restrictToVerticalAxis: Modifier = ({ transform }) => ({
  ...transform,
  x: 0,
});

/**
 * Clamp dragging translation within the immediate parent container bounds so
 * sortable cards stay inside their grid or column.
 */
export const restrictToParentElement: Modifier = ({
  containerNodeRect,
  draggingNodeRect,
  transform,
}) => {
  if (!draggingNodeRect || !containerNodeRect) {
    return transform;
  }

  const minY = containerNodeRect.top - draggingNodeRect.top;
  const maxY =
    containerNodeRect.top + containerNodeRect.height - draggingNodeRect.bottom;
  const minX = containerNodeRect.left - draggingNodeRect.left;
  const maxX =
    containerNodeRect.left + containerNodeRect.width - draggingNodeRect.right;

  return {
    ...transform,
    x: Math.min(Math.max(transform.x, minX), Math.max(minX, maxX)),
    y: Math.min(Math.max(transform.y, minY), Math.max(minY, maxY)),
  };
};
