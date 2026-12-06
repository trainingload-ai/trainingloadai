import { cleanup, render } from "@testing-library/react";
import dayjs from "dayjs";
import { afterEach, describe, expect, it } from "vitest";
import { CalendarPlanRangeBands } from "./calendar-plan-range-bands";

afterEach(cleanup);
const days = Array.from({ length: 14 }, (_, index) => dayjs("2026-11-30").add(index, "day"));
const range = { startOfWeek: dayjs("2026-12-02"), end: dayjs("2026-12-10") };
const positions = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLElement>("[data-calendar-plan-band]"))
  .map(node => [node.style.gridRow, node.style.gridColumn]);

describe("calendar plan date bands", () => {
  it("connects consecutive dates and stops at week and plan boundaries", () => {
    const { container } = render(<CalendarPlanRangeBands days={days} range={range} />);
    expect(positions(container)).toEqual([["1", "3 / 8"], ["2", "1 / 5"]]);
  });

  it("leaves ungenerated dates outside the band", () => {
    const { container } = render(<CalendarPlanRangeBands days={days.slice(0, 7)} range={range}
      isDateIncluded={date => date.format("YYYY-MM-DD") !== "2026-12-04"} />);
    expect(positions(container)).toEqual([["1", "3 / 5"], ["1", "6 / 8"]]);
  });

  it("renders no dates outside an active plan", () => {
    const { container } = render(<CalendarPlanRangeBands days={days} />);
    expect(positions(container)).toEqual([]);
  });
});
