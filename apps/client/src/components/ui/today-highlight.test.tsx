import React from "react";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  TodayAccentBar,
  TodayDot,
  todayCardContainerClassName,
  todayColumnBgClassName,
  todayCompactSlotClassName,
  todayDateLabelClassName,
} from "./today-highlight";

describe("TodayHighlight primitives", () => {
  it("exposes a full-height bg-brand-soft column backdrop and green today dot", () => {
    const { container } = render(
      <div className={todayCardContainerClassName}>
        <div data-testid="col" className={todayColumnBgClassName}>
          <span className={todayDateLabelClassName}>今天</span>
          <TodayDot />
        </div>
        <TodayAccentBar />
      </div>,
    );

    expect(
      container.querySelector('[data-calendar-marker="today"]'),
    ).toHaveClass("bg-brand", "rounded-full");
    expect(container.querySelector('[data-testid="col"]')).toHaveClass(
      "bg-brand-soft",
      "rounded-control",
    );
    expect(todayCompactSlotClassName).toBe(todayColumnBgClassName);
    expect(
      container.querySelector('[data-today-accent="bar"]'),
    ).toHaveClass("bg-brand");
  });
});
