import React from "react";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  TodayAccentBar,
  TodayDot,
  todayCardContainerClassName,
  todayCompactSlotClassName,
  todayDateLabelClassName,
} from "./today-highlight";

describe("TodayHighlight primitives", () => {
  it("renders the top brand accent bar and green today marker dot", () => {
    const { container } = render(
      <div className={todayCardContainerClassName}>
        <TodayAccentBar />
        <span className={todayDateLabelClassName}>今天</span>
        <TodayDot />
      </div>,
    );

    expect(
      container.querySelector('[data-today-accent="bar"]'),
    ).toHaveClass("bg-brand");
    expect(
      container.querySelector('[data-calendar-marker="today"]'),
    ).toHaveClass("bg-brand", "rounded-full");
    expect(todayCompactSlotClassName).toContain("bg-brand-soft/35");
  });
});
